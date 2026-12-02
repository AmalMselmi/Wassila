import { Router } from 'express';
import * as controller from '../controllers/account.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { sensitiveLimiter } from '../middleware/rateLimiters.js';
import { idParamsSchema } from '../validators/common.validators.js';
import {
  updateProfileSchema,
  changePasswordSchema,
  deleteAccountSchema,
} from '../validators/user.validators.js';

const router = Router();

router.use(authenticate);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// "/me" routes come before "/:id" so that "me" is never treated as an id.
router.patch('/me', validate({ body: updateProfileSchema }), controller.updateProfile);
router.post('/me/password', sensitiveLimiter, validate({ body: changePasswordSchema }), controller.changePassword);
router.delete('/me', sensitiveLimiter, validate({ body: deleteAccountSchema }), controller.deleteAccount);

router.get('/:id', validate({ params: idParamsSchema }), controller.publicProfile);

export default router;