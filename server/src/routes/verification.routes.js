import { Router } from 'express';
import * as controller from '../controllers/verification.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/requireRole.js';
import { validate } from '../middleware/validate.js';
import { uploadVerification } from '../middleware/uploadFiles.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';
import { ROLES } from '../config/constants.js';
import { submitVerificationSchema } from '../validators/verification.validators.js';

const router = Router();

router.use(authenticate, requireRole(ROLES.MEMBER, ROLES.TRANSPORTER));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/me', controller.mine);
router.post('/', uploadLimiter, uploadVerification, validate({ body: submitVerificationSchema }), controller.submit);

export default router;