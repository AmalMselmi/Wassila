// ---- Password hashing (bcrypt) ----
// Cost 12 is the starting point. It can be tuned from a measurement on the target machine.
export const BCRYPT_COST = 12;

// bcrypt only uses the first 72 bytes of a password, so longer passwords are rejected
// at validation time instead of being silently truncated.
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_BYTES = 72;

// Version of the terms users accept at registration (stored with their consent).
export const TERMS_VERSION = '2026-11';

// ---- One-time codes (SMS) ----
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

// ---- Login protection ----
export const LOGIN_MAX_FAILED_ATTEMPTS = 5;
export const LOGIN_LOCK_MINUTES = 15;

// ---- Refresh tokens ----
// A rotated token used again within this window is treated as a harmless race (two tabs
// refreshing at once). After the window, reuse means theft and the whole family is revoked.
export const REFRESH_REUSE_GRACE_SECONDS = 10;

// ---- Refresh-token cookie ----
export const REFRESH_COOKIE_NAME = 'wassila_rt';
// The cookie is only sent to the auth endpoints, never to the rest of the API.
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

// Cookie-authenticated endpoints must carry this custom header (CSRF defence, with SameSite).
export const CSRF_HEADER_NAME = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'wassila-web';

// ---- Rate limits (per IP address) ----
const MINUTE = 60 * 1000;
export const RATE_LIMITS = Object.freeze({
  register: { windowMs: 60 * MINUTE, limit: 10 },
  login: { windowMs: 15 * MINUTE, limit: 20 },
  otp: { windowMs: 15 * MINUTE, limit: 15 },
  refresh: { windowMs: 15 * MINUTE, limit: 100 },
  // Actions that re-check the password of a logged-in user (change password, delete account).
  sensitive: { windowMs: 15 * MINUTE, limit: 10 },
  upload: { windowMs: 15 * MINUTE, limit: 30 },
  lookup: { windowMs: 15 * MINUTE, limit: 60 },
  location: { windowMs: 15 * MINUTE, limit: 300 },
  content: { windowMs: 15 * MINUTE, limit: 40 },
});