import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { IMAGES_DIR, MAX_INPUT_PIXELS } from '../config/storage.js';
import { AppError } from '../utils/AppError.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Detects the real type from the first bytes. The client's filename and content type are ignored. */
export function detectImageType(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'webp';
  }
  return null;
}

const invalid = (message) => new AppError(400, 'INVALID_IMAGE', message);

/**
 * Validates, decodes and re-encodes an uploaded image as WebP (large + thumbnail).
 * Re-encoding removes metadata (such as GPS coordinates) and any hidden content.
 * Returns the random id under which the two files were stored.
 */
export async function storeImage(buffer) {
  if (!detectImageType(buffer)) throw invalid('The file is not a JPEG, PNG or WebP image');

  let large;
  let thumb;
  try {
    // .rotate() applies the camera orientation; the output carries no metadata.
    const source = () => sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).rotate();
    [large, thumb] = await Promise.all([
      source().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(),
      source().resize({ width: 360, height: 360, fit: 'inside', withoutEnlargement: true }).webp({ quality: 70 }).toBuffer(),
    ]);
  } catch {
    throw invalid('The image could not be read');
  }

  const id = crypto.randomBytes(16).toString('hex');
  await fs.mkdir(IMAGES_DIR, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(IMAGES_DIR, `${id}.webp`), large, { flag: 'wx' }),
    fs.writeFile(path.join(IMAGES_DIR, `${id}.thumb.webp`), thumb, { flag: 'wx' }),
  ]);
  return id;
}

export async function deleteImageFiles(id) {
  await Promise.all(
    [`${id}.webp`, `${id}.thumb.webp`].map((name) => fs.rm(path.join(IMAGES_DIR, name), { force: true }))
  );
}