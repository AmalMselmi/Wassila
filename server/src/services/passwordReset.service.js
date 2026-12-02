import User from '../models/User.js';
import { ACCOUNT_STATUS } from '../config/constants.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { hashPassword } from './password.service.js';
import { createOtp, verifyOtp } from './otp.service.js';
import { revokeAllUserSessions } from './session.service.js';
import { recordAudit } from '../audit/audit.service.js';

const PURPOSE = 'password_reset';

// Only accounts with a verified phone can reset by SMS.
const resettable = (phone) => ({
  phone,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  'verification.phoneVerified': true,
});

/** Always behaves the same from the outside, so it cannot be used to discover phone numbers. */
export async function requestPasswordReset({ phone }) {
  const user = await User.findOne(resettable(phone)).select('_id language');
  if (!user) return;

  try {
    await createOtp({ userId: user._id, phone, purpose: PURPOSE, language: user.language });
  } catch (err) {
    // Cooldown or SMS problems are deliberately not revealed to the caller.
    if (!(err instanceof AppError)) throw err;
    logger.warn({ code: err.code }, 'Password reset code not sent');
  }
}

export async function resetPassword({ phone, code, newPassword }, { req }) {
  const user = await User.findOne(resettable(phone)).select('_id role');
  if (!user) throw new AppError(400, 'OTP_INVALID', 'Invalid or expired code');

  try {
    await verifyOtp({ userId: user._id, purpose: PURPOSE, code });
  } catch (err) {
    await recordAudit({
      req,
      actor: user,
      action: 'auth.password_reset',
      targetType: 'User',
      targetId: user._id,
      outcome: 'failure',
    });
    throw err;
  }

  const passwordHash = await hashPassword(newPassword);
  await User.updateOne(
    { _id: user._id },
    {
      $set: { passwordHash, passwordChangedAt: new Date(), failedLoginCount: 0 },
      $unset: { lockUntil: 1 },
    }
  );

  // Anyone holding an old session (including an attacker) is logged out everywhere.
  await revokeAllUserSessions(user._id, 'password_change');

  await recordAudit({
    req,
    actor: user,
    action: 'auth.password_reset',
    targetType: 'User',
    targetId: user._id,
    outcome: 'success',
  });
  return { reset: true };
}