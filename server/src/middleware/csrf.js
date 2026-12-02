import { env } from '../config/env.js';
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from '../config/security.js';
import { AppError } from '../utils/AppError.js';

/**
 * A cross-site page cannot add this header without being allowed by CORS,
 * and the cookie is SameSite=Strict. Together they block cross-site request forgery.
 */
export function requireCsrfHeader(req, res, next) {
  if (req.get(CSRF_HEADER_NAME) !== CSRF_HEADER_VALUE) {
    throw new AppError(403, 'CSRF_REJECTED', 'Missing or invalid request header');
  }
  const origin = req.get('origin');
  if (origin && !env.CORS_ORIGINS.includes(origin)) {
    throw new AppError(403, 'CSRF_REJECTED', 'Origin not allowed');
  }
  next();
}