import { Router } from 'express';
import * as controller from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireCsrfHeader } from '../middleware/csrf.js';
import {
  registerLimiter,
  loginLimiter,
  otpLimiter,
  refreshLimiter,
} from '../middleware/rateLimiters.js';
import {
  registerSchema,
  verifyPhoneSchema,
  resendPhoneSchema,
  loginSchema,
} from '../validators/auth.validators.js';

const router = Router();

// Authentication responses must never be cached.
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post('/register', registerLimiter, validate({ body: registerSchema }), controller.register);
router.post('/phone/verify', otpLimiter, validate({ body: verifyPhoneSchema }), controller.verifyPhone);
router.post('/phone/resend', otpLimiter, validate({ body: resendPhoneSchema }), controller.resendPhoneCode);
router.post('/login', loginLimiter, validate({ body: loginSchema }), controller.login);

// These two use the refresh cookie, so they require the CSRF header.
router.post('/refresh', refreshLimiter, requireCsrfHeader, controller.refresh);
router.post('/logout', requireCsrfHeader, controller.logout);

router.get('/me', authenticate, controller.me);

export default router;