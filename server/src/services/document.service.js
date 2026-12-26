import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DOCUMENTS_DIR, FILE_ID_PATTERN } from '../config/storage.js';
import { AppError } from '../utils/AppError.js';
import { scanDocument } from './scanner.service.js';

const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/** The real type, from the file's content only. Names and declared types are ignored. */
export function detectDocumentType(buffer) {
  if (buffer.length < 16) return null;
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-' && buffer.subarray(-2048).includes('%%EOF')) return 'pdf';
  if (
    buffer.subarray(0, 4).equals(ZIP_SIGNATURE) &&
    buffer.includes('[Content_Types].xml') &&
    buffer.includes('word/') &&
    !buffer.includes('vbaProject.bin') // documents with macros are refused
  ) {
    return 'docx';
  }
  return null;
}

const keyPath = (storageKey) => path.join(DOCUMENTS_DIR, `${storageKey}.bin`);

export function documentPath(storageKey) {
  if (!FILE_ID_PATTERN.test(storageKey)) throw new AppError(404, 'NOT_FOUND', 'File not found');
  return keyPath(storageKey);
}

/** Validates and stores a document under a random name. Returns what the database keeps. */
export async function storeDocument(buffer) {
  const type = detectDocumentType(buffer);
  if (!type) throw new AppError(400, 'INVALID_DOCUMENT', 'Only PDF and Word (.docx) documents without macros are accepted');

  const scan = await scanDocument(buffer);
  if (scan.status === 'infected') throw new AppError(400, 'INVALID_DOCUMENT', 'The file was refused by the scanner');

  const storageKey = crypto.randomBytes(16).toString('hex');
  await fs.mkdir(DOCUMENTS_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(keyPath(storageKey), buffer, { flag: 'wx', mode: 0o600 });

  return {
    storageKey,
    mimeType: MIME[type],
    sizeBytes: buffer.length,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    scanStatus: scan.status,
    ...(scan.status !== 'not_scanned' && { scannedAt: new Date() }),
  };
}

export async function deleteDocument(storageKey) {
  if (FILE_ID_PATTERN.test(storageKey)) await fs.rm(keyPath(storageKey), { force: true });
}

/** A safe display name for the file: letters, digits, dots and dashes only. */
export function sanitizeOriginalName(name) {
  return path.basename(String(name ?? '')).replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 100) || undefined;
}

/** The download name never comes from the upload: it is built from the title and the real type. */
export function downloadName(title, mimeType) {
  const extension = mimeType === MIME.pdf ? 'pdf' : 'docx';
  const slug = String(title).normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${slug || 'document'}.${extension}`;
}