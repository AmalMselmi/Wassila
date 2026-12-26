import multer from 'multer';
import { MAX_RESOURCE_FILE_BYTES } from '../config/community.constants.js';
import { MAX_VERIFICATION_FILE_BYTES } from '../config/constants.js';
import { AppError } from '../utils/AppError.js';

function handle(parser, tooLargeMessage) {
  return (req, res, next) =>
    parser(req, res, (error) => {
      if (!error) {
        req.body = { ...req.body }; // multer gives an object without a prototype
        return next();
      }
      if (error.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'FILE_TOO_LARGE', tooLargeMessage));
      return next(new AppError(400, 'INVALID_UPLOAD', 'The upload could not be processed'));
    });
}

const memory = multer.memoryStorage();

// One document, with its text fields (title, description, category, language).
export const uploadDocument = handle(
  multer({
    storage: memory,
    limits: { fileSize: MAX_RESOURCE_FILE_BYTES, files: 1, fields: 6, fieldSize: 4000, parts: 8 },
  }).single('file'),
  'The document is too large (10 MB maximum)'
);

// Up to three identity images or documents, plus the "method" field.
export const uploadVerification = handle(
  multer({
    storage: memory,
    limits: { fileSize: MAX_VERIFICATION_FILE_BYTES, files: 3, fields: 1, fieldSize: 100, parts: 5 },
  }).fields([
    { name: 'selfie', maxCount: 1 },
    { name: 'idFront', maxCount: 1 },
    { name: 'idBack', maxCount: 1 },
    { name: 'license', maxCount: 1 },
    { name: 'vehicleDocument', maxCount: 1 },
  ]),
  'A file is too large (5 MB maximum)'
);