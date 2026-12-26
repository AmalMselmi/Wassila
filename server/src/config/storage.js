import path from 'node:path';

export const STORAGE_ROOT = path.resolve(process.env.STORAGE_DIR || 'storage');
export const IMAGES_DIR = path.join(STORAGE_ROOT, 'images');

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB
export const MAX_IMAGES_PER_PRODUCT = 5;
export const MAX_INPUT_PIXELS = 20_000_000; // refuses decompression bombs

export const IMAGE_ID_PATTERN = /^[a-f0-9]{32}$/;
export const IMAGE_FILE_PATTERN = /^[a-f0-9]{32}(\.thumb)?\.webp$/;


export const DOCUMENTS_DIR = path.join(STORAGE_ROOT, 'documents');
export const VERIFICATION_DIR = path.join(STORAGE_ROOT, 'verification');
export const FILE_ID_PATTERN = /^[a-f0-9]{32}$/;