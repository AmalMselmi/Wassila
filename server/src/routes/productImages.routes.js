import { Router } from 'express';
import * as controller from '../controllers/productImage.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { uploadImage } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';
import { ROLES } from '../config/constants.js';
import { idParamsSchema } from '../validators/common.validators.js';
import { imageParamsSchema } from '../validators/image.validators.js';

const router = Router();
const sellersOnly = [authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER)];

router.post('/:id/images', ...sellersOnly, uploadLimiter, validate({ params: idParamsSchema }), uploadImage, controller.upload);
router.delete('/:id/images/:imageId', ...sellersOnly, validate({ params: imageParamsSchema }), controller.remove);

export default router;