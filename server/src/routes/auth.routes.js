import { Router } from 'express';
import * as controller from '../controllers/auth.controller.js';
import * as accountController from '../controllers/account.controller.js';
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
  forgotPasswordSchema,
  resetPasswordSchema,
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

// Password reset by SMS code
router.post('/password/forgot', otpLimiter, validate({ body: forgotPasswordSchema }), accountController.forgotPassword);
router.post('/password/reset', otpLimiter, validate({ body: resetPasswordSchema }), accountController.resetPassword);

// These two use the refresh cookie, so they require the CSRF header.
router.post('/refresh', refreshLimiter, requireCsrfHeader, controller.refresh);
router.post('/logout', requireCsrfHeader, controller.logout);

router.get('/me', authenticate, controller.me);
router.post('/logout-all', authenticate, accountController.logoutAll);

export default router;