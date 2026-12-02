import { env } from '../config/env.js';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from '../config/security.js';

const baseOptions = {
  httpOnly: true, // not readable by JavaScript (protects against XSS theft)
  secure: env.COOKIE_SECURE,
  sameSite: 'strict', // not sent on cross-site requests (CSRF defence)
  path: REFRESH_COOKIE_PATH, // only sent to the auth endpoints
};

export function setRefreshCookie(res, token, expiresAt) {
  res.cookie(REFRESH_COOKIE_NAME, token, { ...baseOptions, expires: expiresAt });
}

export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, baseOptions);
}