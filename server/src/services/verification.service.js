import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { User, VerificationRequest } from '../models/index.js';
import { IDENTITY_STATUS, VERIFICATION_REQUEST_STATUS } from '../config/constants.js';
import { FILE_ID_PATTERN, MAX_INPUT_PIXELS, VERIFICATION_DIR } from '../config/storage.js';
import { AppError } from '../utils/AppError.js';
import { decryptBuffer, encryptBuffer } from '../utils/fileCrypto.js';
import { publicUser } from '../utils/people.js';
import { recordAudit } from '../audit/audit.service.js';
import { detectDocumentType } from './document.service.js';
import { detectImageType } from './image.service.js';
import { notify } from './notification.service.js';

const PENDING = VERIFICATION_REQUEST_STATUS.PENDING;
const METHODS = {
  selfie_id: { required: ['selfie', 'idFront'], optional: ['idBack'] },
  driver_documents: { required: ['license', 'vehicleDocument'], optional: [] },
};
const KIND = {
  selfie: 'selfie',
  idFront: 'id_front',
  idBack: 'id_back',
  license: 'driver_license',
  vehicleDocument: 'vehicle_document',
};
const PDF_ALLOWED = new Set(['license', 'vehicleDocument']);

const notFound = () => new AppError(404, 'NOT_FOUND', 'Request not found');
const invalidFile = () => new AppError(400, 'INVALID_FILE', 'A file is not a valid image or PDF for this field');
const keyPath = (storageKey) => path.join(VERIFICATION_DIR, `${storageKey}.enc`);
const removeFile = (storageKey) => (FILE_ID_PATTERN.test(storageKey) ? fs.rm(keyPath(storageKey), { force: true }) : undefined);
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

/** Images are re-encoded to JPEG without metadata. PDFs are accepted only for driving documents. */
async function prepareFile(field, file) {
  if (detectDocumentType(file.buffer) === 'pdf') {
    if (!PDF_ALLOWED.has(field)) throw invalidFile();
    return { buffer: file.buffer, mimeType: 'application/pdf' };
  }
  if (!detectImageType(file.buffer)) throw invalidFile();
  try {
    const buffer = await sharp(file.buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { buffer, mimeType: 'image/jpeg' };
  } catch {
    throw invalidFile();
  }
}

// ---------------------------------------------------------------- the user

const serializeMine = (request) => ({
  id: String(request._id),
  method: request.method,
  status: request.status,
  rejectionReason: request.rejectionReason,
  createdAt: request.createdAt,
  reviewedAt: request.reviewedAt,
});

/** What the user sees: their status only. The files are never returned. */
export async function myStatus(user) {
  const latest = await VerificationRequest.findOne({ user: user._id }).sort({ createdAt: -1 }).lean();
  return {
    identityStatus: user.verification?.identityStatus ?? IDENTITY_STATUS.UNVERIFIED,
    request: latest ? serializeMine(latest) : null,
  };
}

export async function submitVerification(user, { method }, files, { req }) {
  if (user.verification?.identityStatus === IDENTITY_STATUS.VERIFIED) {
    throw new AppError(409, 'ALREADY_VERIFIED', 'Your identity is already verified');
  }
  if (method === 'driver_documents' && user.role !== 'transporter') {
    throw new AppError(403, 'FORBIDDEN', 'Driving documents are for transporters');
  }

  const spec = METHODS[method];
  const allowed = [...spec.required, ...spec.optional];
  for (const field of Object.keys(files ?? {})) {
    if (!allowed.includes(field)) throw new AppError(400, 'INVALID_FILES', 'Unexpected file for this method');
  }
  for (const field of spec.required) {
    if (!files?.[field]?.[0]) throw new AppError(400, 'MISSING_FILE', `The file "${field}" is required`);
  }
  if (await VerificationRequest.exists({ user: user._id, status: PENDING })) {
    throw new AppError(409, 'REQUEST_PENDING', 'You already have a request being reviewed');
  }

  const stored = [];
  try {
    await fs.mkdir(VERIFICATION_DIR, { recursive: true, mode: 0o700 });
    for (const field of allowed) {
      const file = files?.[field]?.[0];
      if (!file) continue;
      const { buffer, mimeType } = await prepareFile(field, file);
      const { data, iv, authTag } = encryptBuffer(buffer);
      const storageKey = crypto.randomBytes(16).toString('hex');
      await fs.writeFile(keyPath(storageKey), data, { flag: 'wx', mode: 0o600 });
      stored.push({ kind: KIND[field], storageKey, mimeType, sizeBytes: buffer.length, iv, authTag });
    }

    const request = await VerificationRequest.create({ user: user._id, method, files: stored });
    await User.updateOne({ _id: user._id }, { $set: { 'verification.identityStatus': IDENTITY_STATUS.PENDING } });
    await recordAudit({ req, actor: user, action: 'verification.submit', targetType: 'VerificationRequest', targetId: request._id, outcome: 'success' });
    return serializeMine(request);
  } catch (error) {
    await Promise.all(stored.map((entry) => removeFile(entry.storageKey)));
    if (error?.code === 11000) throw new AppError(409, 'REQUEST_PENDING', 'You already have a request being reviewed');
    throw error;
  }
}

// ---------------------------------------------------------------- administrators

export async function listForReview(admin, { page, limit, status }) {
  const filter = { status };
  const [items, total] = await Promise.all([
    VerificationRequest.find(filter)
      .sort({ createdAt: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('user', 'username displayName governorate role')
      .lean(),
    VerificationRequest.countDocuments(filter),
  ]);
  return {
    items: items.map((item) => ({
      ...serializeMine(item),
      user: { ...publicUser(item.user), role: item.user?.role },
      files: item.files.map((file, index) => ({ index, kind: file.kind, mimeType: file.mimeType })),
    })),
    pagination: paginate(page, limit, total),
  };
}

/** Decrypts one file for an administrator. Every view is recorded in the audit log. */
export async function readFile(admin, id, index, { req }) {
  const request = await VerificationRequest.findOne({ _id: id, status: PENDING }).lean();
  const entry = request?.files?.[index];
  if (!entry) throw notFound();

  let buffer;
  try {
    buffer = decryptBuffer(await fs.readFile(keyPath(entry.storageKey)), entry.iv, entry.authTag);
  } catch {
    throw new AppError(500, 'FILE_UNREADABLE', 'The file cannot be read');
  }
  await recordAudit({
    req,
    actor: admin,
    action: 'verification.view_file',
    targetType: 'VerificationRequest',
    targetId: request._id,
    outcome: 'success',
    details: { kind: entry.kind },
  });
  return { buffer, mimeType: entry.mimeType };
}

/** A decision updates the account, then deletes the files for good. */
async function decide(admin, id, status, { reason }, { req }) {
  const now = new Date();
  const request = await VerificationRequest.findOneAndUpdate(
    { _id: id, status: PENDING },
    { $set: { status, reviewedBy: admin._id, reviewedAt: now, ...(reason && { rejectionReason: reason }) } },
    { returnDocument: 'before' }
  );
  if (!request) {
    const exists = await VerificationRequest.exists({ _id: id });
    throw exists ? new AppError(409, 'INVALID_STATE', 'This request has already been decided') : notFound();
  }

  const approved = status === VERIFICATION_REQUEST_STATUS.APPROVED;
  await User.updateOne(
    { _id: request.user },
    {
      $set: approved
        ? {
            'verification.identityStatus': IDENTITY_STATUS.VERIFIED,
            'verification.identityMethod': request.method,
            'verification.identityVerifiedAt': now,
            'verification.identityVerifiedBy': admin._id,
          }
        : { 'verification.identityStatus': IDENTITY_STATUS.REJECTED },
    }
  );

  await Promise.all(request.files.map((file) => removeFile(file.storageKey)));
  await VerificationRequest.updateOne({ _id: id }, { $set: { files: [], filesPurgedAt: new Date() } });

  await recordAudit({
    req,
    actor: admin,
    action: approved ? 'verification.approve' : 'verification.reject',
    targetType: 'VerificationRequest',
    targetId: request._id,
    outcome: 'success',
  });
  await notify(request.user, approved ? 'identity_approved' : 'identity_rejected', { link: '/verification' });
  return { id: String(id), status };
}

export const approveVerification = (admin, id, ctx) => decide(admin, id, VERIFICATION_REQUEST_STATUS.APPROVED, {}, ctx);
export const rejectVerification = (admin, id, body, ctx) => decide(admin, id, VERIFICATION_REQUEST_STATUS.REJECTED, body, ctx);