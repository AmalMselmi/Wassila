import User from '../models/User.js';
import OtpCode from '../models/OtpCode.js';
import { ACCOUNT_STATUS, ROLES } from '../config/constants.js';
import {
  LOGIN_MAX_FAILED_ATTEMPTS,
  LOGIN_LOCK_MINUTES,
  PASSWORD_MAX_BYTES,
  TERMS_VERSION,
} from '../config/security.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { hashPassword, verifyPasswordOrDummy } from './password.service.js';
import { createOtp, verifyOtp } from './otp.service.js';
import { createSession, rotateSession, revokeSessionByToken } from './session.service.js';
import { recordAudit } from '../audit/audit.service.js';

const PHONE_VERIFICATION = 'phone_verification';
const STALE_UNVERIFIED_MS = 24 * 60 * 60 * 1000;

/**
 * Removes accounts that never proved they own their phone number. Nobody can log in to
 * such an account, so nothing is lost, and it prevents squatting on someone else's number.
 */
async function removeUnverifiedAccounts(filter) {
  const stale = await User.find({
    ...filter,
    'verification.phoneVerified': false,
    role: { $ne: ROLES.ADMIN },
  })
    .select('_id')
    .lean();
  if (stale.length === 0) return;

  const ids = stale.map((entry) => entry._id);
  await OtpCode.deleteMany({ user: { $in: ids } });
  await User.deleteMany({ _id: { $in: ids } });
}

export async function registerUser(input, { req }) {
  const { username, password, phone, governorate, role, language, gender, displayName } = input;

  await removeUnverifiedAccounts({ createdAt: { $lt: new Date(Date.now() - STALE_UNVERIFIED_MS) } });
  // Whoever can receive the SMS wins: an unverified account on this number is replaced.
  await removeUnverifiedAccounts({ phone });

  const passwordHash = await hashPassword(password);

  let user;
  try {
    user = await User.create({
      username,
      phone,
      passwordHash,
      role,
      governorate,
      language,
      gender,
      displayName,
      consent: { acceptedAt: new Date(), termsVersion: TERMS_VERSION },
    });
  } catch (err) {
    if (err?.code === 11000) {
      if (err.keyPattern?.username) {
        throw new AppError(409, 'USERNAME_TAKEN', 'This username is already taken');
      }
      throw new AppError(409, 'REGISTRATION_FAILED', 'Could not create the account with these details');
    }
    throw err;
  }

  let verification = { required: true, otpSent: false };
  try {
    const { expiresAt } = await createOtp({
      userId: user._id,
      phone,
      purpose: PHONE_VERIFICATION,
      language,
    });
    verification = { required: true, otpSent: true, expiresAt };
  } catch (err) {
    // If the SMS could not be sent, the account still exists and the user can ask for a new code.
    if (!(err instanceof AppError && err.code === 'SMS_UNAVAILABLE')) throw err;
  }

  await recordAudit({
    req,
    actor: user,
    action: 'auth.register',
    targetType: 'User',
    targetId: user._id,
    outcome: 'success',
    details: { role },
  });

  return { user: { id: String(user._id), username: user.username, role: user.role }, verification };
}

export async function verifyPhone({ phone, code }, { req }) {
  const user = await User.findOne({
    phone,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    'verification.phoneVerified': false,
  }).select('_id role');

  if (!user) throw new AppError(400, 'OTP_INVALID', 'Invalid or expired code');

  try {
    await verifyOtp({ userId: user._id, purpose: PHONE_VERIFICATION, code });
  } catch (err) {
    await recordAudit({
      req,
      actor: user,
      action: 'auth.phone_verify',
      targetType: 'User',
      targetId: user._id,
      outcome: 'failure',
    });
    throw err;
  }

  await User.updateOne(
    { _id: user._id },
    { $set: { 'verification.phoneVerified': true, 'verification.phoneVerifiedAt': new Date() } }
  );
  await recordAudit({
    req,
    actor: user,
    action: 'auth.phone_verify',
    targetType: 'User',
    targetId: user._id,
    outcome: 'success',
  });

  return { verified: true };
}

/** Always behaves the same from the outside, so it cannot be used to discover phone numbers. */
export async function resendPhoneCode({ phone }) {
  const user = await User.findOne({
    phone,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    'verification.phoneVerified': false,
  }).select('_id language');
  if (!user) return;

  try {
    await createOtp({ userId: user._id, phone, purpose: PHONE_VERIFICATION, language: user.language });
  } catch (err) {
    // Cooldown or SMS problems are deliberately not revealed to the caller.
    if (!(err instanceof AppError)) throw err;
    logger.warn({ code: err.code }, 'Resend of phone code not performed');
  }
}

async function registerFailedLogin(user, req) {
  const updated = await User.findOneAndUpdate(
    { _id: user._id },
    { $inc: { failedLoginCount: 1 } },
    { returnDocument: 'after' }
  ).select('+failedLoginCount');

  if (updated && updated.failedLoginCount >= LOGIN_MAX_FAILED_ATTEMPTS) {
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          lockUntil: new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000),
          failedLoginCount: 0,
        },
      }
    );
    await recordAudit({
      req,
      actor: user,
      action: 'auth.account_lock',
      targetType: 'User',
      targetId: user._id,
      outcome: 'success',
    });
  }
}

export async function login({ username, password }, { req, userAgent }) {
  const user = await User.findOne({ username }).select('+passwordHash +failedLoginCount +lockUntil');
  const usable = user && user.accountStatus !== ACCOUNT_STATUS.DELETED ? user : null;

  // A comparison always runs (against a dummy hash for unknown users), so timing is the same.
  const tooLong = Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES;
  const comparison = await verifyPasswordOrDummy(
    tooLong ? password.slice(0, 32) : password,
    usable?.passwordHash
  );
  const passwordOk = comparison && !tooLong;

  if (usable?.lockUntil && usable.lockUntil > new Date()) {
    await recordAudit({
      req,
      actor: usable,
      action: 'auth.login',
      targetType: 'User',
      targetId: usable._id,
      outcome: 'denied',
      details: { reasonCode: 'account_locked' },
    });
    throw new AppError(429, 'ACCOUNT_LOCKED', 'Too many failed attempts. Try again later.');
  }

  if (!usable || !passwordOk) {
    if (usable) await registerFailedLogin(usable, req);
    await recordAudit({
      req,
      action: 'auth.login',
      targetType: usable ? 'User' : undefined,
      targetId: usable?._id,
      outcome: 'failure',
      details: { reasonCode: 'bad_credentials' },
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
  }

  if (usable.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
    await recordAudit({
      req,
      actor: usable,
      action: 'auth.login',
      targetType: 'User',
      targetId: usable._id,
      outcome: 'denied',
      details: { reasonCode: 'suspended' },
    });
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended');
  }

  if (!usable.verification?.phoneVerified) {
    throw new AppError(403, 'PHONE_NOT_VERIFIED', 'Phone number not verified');
  }

  await User.updateOne(
    { _id: usable._id },
    { $set: { failedLoginCount: 0, lastLoginAt: new Date() }, $unset: { lockUntil: 1 } }
  );

  const session = await createSession(usable, { userAgent });
  await recordAudit({
    req,
    actor: usable,
    action: 'auth.login',
    targetType: 'User',
    targetId: usable._id,
    outcome: 'success',
  });

  return { user: usable, ...session };
}

export async function refresh(rawToken, { req, userAgent }) {
  try {
    return await rotateSession(rawToken, { userAgent });
  } catch (err) {
    if (err instanceof AppError && err.code === 'REFRESH_REUSE') {
      await recordAudit({
        req,
        actor: { _id: err.userId },
        action: 'auth.refresh_reuse',
        targetType: 'User',
        targetId: err.userId,
        outcome: 'denied',
      });
    }
    throw err;
  }
}

export async function logout(rawToken, { req }) {
  const userId = await revokeSessionByToken(rawToken, 'logout');
  if (userId) {
    await recordAudit({
      req,
      actor: { _id: userId },
      action: 'auth.logout',
      targetType: 'User',
      targetId: userId,
      outcome: 'success',
    });
  }
}

export async function getSelf(userId) {
  const user = await User.findById(userId).select('+phone +gender');
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  return user;
}