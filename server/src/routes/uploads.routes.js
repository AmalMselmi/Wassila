import { Router } from 'express';
import { IMAGES_DIR, IMAGE_FILE_PATTERN } from '../config/storage.js';
import { AppError } from '../utils/AppError.js';

const router = Router();

router.get('/images/:file', (req, res, next) => {
  const { file } = req.params;
  const notFound = () => new AppError(404, 'NOT_FOUND', 'Image not found');
  if (!IMAGE_FILE_PATTERN.test(file)) return next(notFound());

  // File names are random and never change, so they can be cached for a year.
  return res.sendFile(
    file,
    {
      root: IMAGES_DIR,
      dotfiles: 'deny',
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    },
    (error) => {
      if (error) next(notFound());
    }
  );
});

export default router;