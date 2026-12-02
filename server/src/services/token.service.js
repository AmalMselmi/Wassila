import crypto from 'node:crypto';
import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const OBJECT_ID_REGEX = /^[a-f0-9]{24}$/;

/**
 * Access token: short-lived, carries only the user id and a unique id.
 * It deliberately has NO role claim. The middleware loads the user from the database
 * on every request, so role and account status are never taken from the token.
 */
export function signAccessToken(user) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(user._id))
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_MINUTES}m`)
    .setJti(crypto.randomUUID())
    .sign(accessKey);
}

/**
 * Verifies signature, algorithm, issuer, audience, expiry and required claims.
 * Returns { userId, issuedAt, jti }. Throws AppError 401 otherwise.
 * TOKEN_EXPIRED tells the client to use its refresh cookie; INVALID_TOKEN does not.
 */
export async function verifyAccessToken(token) {
  let payload;
  try {
    ({ payload } = await jwtVerify(token, accessKey, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      requiredClaims: ['sub', 'exp', 'iat', 'jti'],
    }));
  } catch (err) {
    if (err instanceof joseErrors.JWTExpired) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token expired');
    }
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid access token');
  }

  if (typeof payload.sub !== 'string' || !OBJECT_ID_REGEX.test(payload.sub)) {
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid access token');
  }
  return { userId: payload.sub, issuedAt: payload.iat, jti: payload.jti };
}

// ---- Refresh tokens: random opaque values, stored only as SHA-256 hashes ----

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateRefreshToken() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

// All tokens issued from one login share a family id (used for reuse detection).
export function generateFamilyId() {
  return crypto.randomUUID();
}