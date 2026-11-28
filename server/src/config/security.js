// ---- Password hashing (bcrypt) ----
// Cost 12 is the starting point. It will be benchmarked on the target machine in Phase 3.
export const BCRYPT_COST = 12;

// bcrypt only uses the first 72 bytes of a password, so longer passwords are rejected
// at validation time instead of being silently truncated.
export const PASSWORD_MAX_BYTES = 72;