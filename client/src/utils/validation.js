const PASSWORD_MIN_LENGTH = 10;

export const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/i;

/** Returns a translation key when the password is obviously too short, otherwise null. */
export function passwordProblem(value) {
  return value.length < PASSWORD_MIN_LENGTH ? 'validation.passwordMin' : null;
}

export function isSixDigitCode(value) {
  return /^\d{6}$/.test(value.trim());
}