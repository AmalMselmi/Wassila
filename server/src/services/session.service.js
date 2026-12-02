import RefreshToken from '../models/RefreshToken.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { ACCOUNT_STATUS } from '../config/constants.js';
import { REFRESH_REUSE_GRACE_SECONDS } from '../config/security.js';
import { AppError } from '../utils/AppError.js';
import {
  signAccessToken,
  generateRefreshToken,
  generateFamilyId,
  hashToken,
} from './token.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const trimAgent = (userAgent) => (typeof userAgent === 'string' ? userAgent.slice(0, 300) : undefined);
const invalidRefresh = () => new AppError(401, 'INVALID_REFRESH', 'Session is no longer valid');

/** Starts a new session (a new token family) after a successful login. */
export async function createSession(user, { userAgent } = {}) {
  const now = new Date();
  const { token, tokenHash } = generateRefreshToken();

  const absoluteExpiresAt = new Date(now.getTime() + env.REFRESH_ABSOLUTE_DAYS * DAY_MS);
  const expiresAt = new Date(
    Math.min(now.getTime() + env.REFRESH_IDLE_DAYS * DAY_MS, absoluteExpiresAt.getTime())
  );

  await RefreshToken.create({
    user: user._id,
    tokenHash,
    family: generateFamilyId(),
    expiresAt,
    absoluteExpiresAt,
    userAgent: trimAgent(userAgent),
    lastUsedAt: now,
  });

  const accessToken = await signAccessToken(user);
  return { accessToken, refreshToken: token, refreshExpiresAt: expiresAt };
}

export async function revokeFamily(family, reason) {
  await RefreshToken.updateMany(
    { family, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } }
  );
}

export async function revokeAllUserSessions(userId, reason) {
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } }
  );
}

/** Ends the session that owns this refresh token. Returns the user id, or null if unknown. */
export async function revokeSessionByToken(rawToken, reason = 'logout') {
  const record = await RefreshToken.findOne({ tokenHash: hashToken(rawToken) });
  if (!record) return null;
  await revokeFamily(record.family, reason);
  return record.user;
}

/**
 * Rotation: the presented refresh token is retired and a new one is issued in the same family.
 * Reusing an already-rotated token (after a short grace window) revokes the whole family.
 */
export async function rotateSession(rawToken, { userAgent } = {}) {
  const record = await RefreshToken.findOne({ tokenHash: hashToken(rawToken) });
  if (!record) throw invalidRefresh();

  const now = new Date();

  if (record.revokedAt) {
    if (record.revokedReason === 'rotated') {
      const secondsSinceRotation = (now.getTime() - record.revokedAt.getTime()) / 1000;
      if (secondsSinceRotation > REFRESH_REUSE_GRACE_SECONDS) {
        // A retired token came back well after rotation: assume theft and end the whole session.
        await revokeFamily(record.family, 'reuse_detected');
        const reuse = new AppError(401, 'REFRESH_REUSE', 'Session is no longer valid');
        reuse.userId = record.user; // kept for the audit log, never sent to the client
        throw reuse;
      }
    }
    // Revoked for another reason, or a harmless race inside the grace window.
    throw invalidRefresh();
  }

  if (record.expiresAt <= now || record.absoluteExpiresAt <= now) {
    throw new AppError(401, 'SESSION_EXPIRED', 'Session expired, please log in again');
  }

  const user = await User.findById(record.user);
  if (
    !user ||
    user.accountStatus !== ACCOUNT_STATUS.ACTIVE ||
    !user.verification?.phoneVerified
  ) {
    await revokeFamily(record.family, 'account_suspended');
    throw invalidRefresh();
  }

  // Atomic claim: only one of several concurrent requests can rotate this token.
  const claimed = await RefreshToken.findOneAndUpdate(
    { _id: record._id, revokedAt: null },
    { $set: { revokedAt: now, revokedReason: 'rotated' } }
  );
  if (!claimed) throw invalidRefresh();

  const next = generateRefreshToken();
  const expiresAt = new Date(
    Math.min(now.getTime() + env.REFRESH_IDLE_DAYS * DAY_MS, record.absoluteExpiresAt.getTime())
  );
  const created = await RefreshToken.create({
    user: record.user,
    tokenHash: next.tokenHash,
    family: record.family,
    expiresAt,
    absoluteExpiresAt: record.absoluteExpiresAt,
    userAgent: trimAgent(userAgent),
    lastUsedAt: now,
  });
  await RefreshToken.updateOne({ _id: record._id }, { $set: { replacedBy: created._id } });

  const accessToken = await signAccessToken(user);
  return { user, accessToken, refreshToken: next.token, refreshExpiresAt: expiresAt };
}