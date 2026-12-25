import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { RATE_LIMITS } from '../config/security.js';
import { AppError } from '../utils/AppError.js';

function createLimiter({ windowMs, limit }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // Only automated tests may turn limits off (the app refuses to do so in production).
    skip: () => !env.RATE_LIMITS_ENABLED,
    handler: (req, res, next) =>
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please try again later')),
  });
}

export const registerLimiter = createLimiter(RATE_LIMITS.register);
export const loginLimiter = createLimiter(RATE_LIMITS.login);
export const otpLimiter = createLimiter(RATE_LIMITS.otp);
export const refreshLimiter = createLimiter(RATE_LIMITS.refresh);
export const sensitiveLimiter = createLimiter(RATE_LIMITS.sensitive);
export const uploadLimiter = createLimiter(RATE_LIMITS.upload);
export const lookupLimiter = createLimiter(RATE_LIMITS.lookup);
export const locationLimiter = createLimiter(RATE_LIMITS.location);
export const contentLimiter = createLimiter(RATE_LIMITS.content);