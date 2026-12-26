import { AgriculturalResource } from '../models/index.js';
import { RESOURCE_STATUS } from '../config/community.constants.js';
import { AppError } from '../utils/AppError.js';
import { publicUser, same } from '../utils/people.js';
import { recordAudit } from '../audit/audit.service.js';
import { deleteDocument, documentPath, downloadName, sanitizeOriginalName, storeDocument } from './document.service.js';
import { notify } from './notification.service.js';

const AUTHOR_FIELDS = 'username displayName governorate verification';
const notFound = () => new AppError(404, 'NOT_FOUND', 'Resource not found');
const paginate = (page, limit, total) => ({ page, limit, total, pages: Math.ceil(total / limit) });

function serialize(resource, viewer) {
  const privileged = same(resource.author, viewer._id) || viewer.role === 'admin';
  return {
    id: String(resource._id),
    title: resource.title,
    description: resource.description,
    category: resource.category,
    language: resource.language,
    // Status and rejection reason are visible only to the author and to administrators.
    ...(privileged && {
      status: resource.status,
      rejectionReason: resource.rejectionReason,
      reviewedAt: resource.reviewedAt,
    }),
    file: resource.file
      ? {
          name: resource.file.originalName,
          mimeType: resource.file.mimeType,
          sizeBytes: resource.file.sizeBytes,
          scanned: resource.file.scanStatus === 'clean',
        }
      : undefined,
    downloadCount: resource.downloadCount,
    isMine: same(resource.author, viewer._id),
    author: publicUser(resource.author),
    createdAt: resource.createdAt,
  };
}

const populated = (query) => query.populate('author', AUTHOR_FIELDS).lean();

// ---------------------------------------------------------------- reading

export async function listApproved(user, { page, limit, category, language, q }) {
  const filter = { status: RESOURCE_STATUS.APPROVED };
  if (category) filter.category = category;
  if (language) filter.language = language;
  if (q) filter.$text = { $search: q };

  const [items, total] = await Promise.all([
    populated(AgriculturalResource.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)),
    AgriculturalResource.countDocuments(filter),
  ]);
  return { items: items.map((item) => serialize(item, user)), pagination: paginate(page, limit, total) };
}

export async function listMine(user, { page, limit, status }) {
  const filter = { author: user._id, status: status ?? { $ne: RESOURCE_STATUS.ARCHIVED } };
  const [items, total] = await Promise.all([
    populated(AgriculturalResource.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)),
    AgriculturalResource.countDocuments(filter),
  ]);
  return { items: items.map((item) => serialize(item, user)), pagination: paginate(page, limit, total) };
}

/** Approved resources are visible to everyone signed in. Others only to their author and administrators. */
async function loadVisible(user, id) {
  const resource = await populated(AgriculturalResource.findById(id));
  const visible =
    resource &&
    (resource.status === RESOURCE_STATUS.APPROVED ||
      (same(resource.author, user._id) && resource.status !== RESOURCE_STATUS.ARCHIVED) ||
      (user.role === 'admin' && resource.status !== RESOURCE_STATUS.ARCHIVED));
  if (!visible) throw notFound();
  return resource;
}

export async function getResource(user, id) {
  return serialize(await loadVisible(user, id), user);
}

export async function getDownload(user, id) {
  const resource = await loadVisible(user, id);
  if (!resource.file) throw new AppError(404, 'NOT_FOUND', 'This resource has no file');
  if (resource.file.scanStatus === 'infected') throw new AppError(410, 'FILE_BLOCKED', 'This file is blocked');

  if (resource.status === RESOURCE_STATUS.APPROVED) {
    await AgriculturalResource.updateOne({ _id: id }, { $inc: { downloadCount: 1 } });
  }
  return {
    filePath: documentPath(resource.file.storageKey),
    mimeType: resource.file.mimeType, // the type detected from the content, never the upload's
    filename: downloadName(resource.title, resource.file.mimeType),
  };
}

// ---------------------------------------------------------------- the author

export async function createResource(user, input, file) {
  const stored = file ? await storeDocument(file.buffer) : undefined;
  try {
    const resource = await AgriculturalResource.create({
      ...input,
      author: user._id, // from the login
      status: RESOURCE_STATUS.PENDING,
      ...(stored && { file: { ...stored, originalName: sanitizeOriginalName(file.originalname) } }),
    });
    return getResource(user, resource._id);
  } catch (error) {
    if (stored) await deleteDocument(stored.storageKey);
    throw error;
  }
}

/** The author withdraws a resource: it disappears and its file is deleted. */
export async function archiveResource(user, id) {
  const resource = await AgriculturalResource.findOneAndUpdate(
    { _id: id, author: user._id, status: { $ne: RESOURCE_STATUS.ARCHIVED } },
    { $set: { status: RESOURCE_STATUS.ARCHIVED }, $unset: { file: 1 } },
    { returnDocument: 'before' }
  );
  if (!resource) throw notFound();
  if (resource.file?.storageKey) await deleteDocument(resource.file.storageKey);
}

// ---------------------------------------------------------------- administrators

export async function listForReview(admin, { page, limit, status }) {
  const filter = { status };
  const [items, total] = await Promise.all([
    populated(AgriculturalResource.find(filter).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * limit).limit(limit)),
    AgriculturalResource.countDocuments(filter),
  ]);
  return { items: items.map((item) => serialize(item, admin)), pagination: paginate(page, limit, total) };
}

async function review(admin, id, status, { reason }, { req }) {
  const resource = await AgriculturalResource.findOneAndUpdate(
    { _id: id, status: RESOURCE_STATUS.PENDING },
    {
      $set: {
        status,
        reviewedBy: admin._id,
        reviewedAt: new Date(),
        ...(reason && { rejectionReason: reason }),
      },
    },
    { returnDocument: 'after' }
  );
  if (!resource) {
    const exists = await AgriculturalResource.exists({ _id: id });
    throw exists ? new AppError(409, 'INVALID_STATE', 'This resource has already been reviewed') : notFound();
  }

  const approved = status === RESOURCE_STATUS.APPROVED;
  await recordAudit({
    req,
    actor: admin,
    action: approved ? 'resource.approve' : 'resource.reject',
    targetType: 'AgriculturalResource',
    targetId: resource._id,
    outcome: 'success',
  });
  await notify(resource.author, approved ? 'resource_approved' : 'resource_rejected', {
    data: { title: resource.title },
    link: `/resources/${resource._id}`,
  });
  return getResource(admin, id);
}

export const approveResource = (admin, id, ctx) => review(admin, id, RESOURCE_STATUS.APPROVED, {}, ctx);
export const rejectResource = (admin, id, body, ctx) => review(admin, id, RESOURCE_STATUS.REJECTED, body, ctx);