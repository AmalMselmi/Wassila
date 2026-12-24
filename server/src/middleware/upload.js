import multer from 'multer';
import { MAX_IMAGE_BYTES } from '../config/storage.js';
import { AppError } from '../utils/AppError.js';

const parser = multer({
  storage: multer.memoryStorage(),
  // One file, no text fields, at most 3 MB.
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 2 },
}).single('image');

export function uploadImage(req, res, next) {
  parser(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(413, 'FILE_TOO_LARGE', 'The image is too large (3 MB maximum)'));
    }
    return next(new AppError(400, 'INVALID_UPLOAD', 'The upload could not be processed'));
  });
}