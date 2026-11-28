// ---- Password hashing (bcrypt) ----
// Cost 12 is the starting point. It can be tuned from a measurement on the target machine.
export const BCRYPT_COST = 12;

// bcrypt only uses the first 72 bytes of a password, so longer passwords are rejected
// at validation time instead of being silently truncated.
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_BYTES = 72;

// ---- One-time codes (SMS) ----
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

// ---- Login protection ----
export const LOGIN_MAX_FAILED_ATTEMPTS = 5;
export const LOGIN_LOCK_MINUTES = 15;

// ---- Refresh-token cookie ----
export const REFRESH_COOKIE_NAME = 'wassila_rt';
// The cookie is only sent to the auth endpoints, never to the rest of the API.
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

// Cookie-authenticated endpoints must carry this custom header (CSRF defence, with SameSite).
export const CSRF_HEADER_NAME = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'wassila-web';