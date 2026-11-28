import crypto from 'node:crypto';
import OtpCode from '../models/OtpCode.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';
import { sendSms } from './sms/index.js';
import {
  OTP_LENGTH,
  OTP_TTL_MINUTES,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
} from '../config/security.js';

const MESSAGES = {
  fr: (code) =>
    `Wassila : votre code de vérification est ${code}. Il expire dans ${OTP_TTL_MINUTES} minutes. Ne le partagez avec personne.`,
  ar: (code) =>
    `وسيلة: رمز التحقق الخاص بك هو ${code}. صالح لمدة ${OTP_TTL_MINUTES} دقائق. لا تشاركه مع أحد.`,
};

function generateCode() {
  return crypto.randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, '0');
}

// HMAC keyed with a server secret and bound to the user and purpose. A plain hash of a
// 6-digit code could be brute-forced offline if the database leaked.
function hashCode(userId, purpose, code) {
  return crypto
    .createHmac('sha256', env.OTP_PEPPER)
    .update(`${userId}:${purpose}:${code}`)
    .digest('hex');
}

function invalidCode() {
  return new AppError(400, 'OTP_INVALID', 'Invalid or expired code');
}

/**
 * Creates a code and sends it by SMS. `send` can be replaced in tests.
 * A new code invalidates any previous unused code for the same user and purpose.
 */
export async function createOtp({ userId, phone, purpose, language = 'fr' }, { send = sendSms } = {}) {
  const cooldownStart = new Date(Date.now() - OTP_RESEND_COOLDOWN_SECONDS * 1000);
  const recent = await OtpCode.findOne({ user: userId, purpose, createdAt: { $gt: cooldownStart } }).select(
    '_id'
  );
  if (recent) {
    throw new AppError(429, 'OTP_COOLDOWN', 'Please wait before requesting a new code');
  }

  await OtpCode.deleteMany({ user: userId, purpose, consumedAt: null });

  const code = generateCode();
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);
  const record = await OtpCode.create({
    user: userId,
    purpose,
    codeHash: hashCode(userId, purpose, code),
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAt,
  });

  try {
    const message = (MESSAGES[language] ?? MESSAGES.fr)(code);
    await send({ to: phone, text: message });
  } catch (err) {
    await OtpCode.deleteOne({ _id: record._id });
    logger.error({ err }, 'Failed to send verification SMS');
    throw new AppError(503, 'SMS_UNAVAILABLE', 'Could not send the verification code');
  }

  return { expiresAt };
}

/**
 * Verifies a code. Every failure returns the same generic error.
 * Each attempt is counted atomically, a code works once, and it locks after too many attempts.
 */
export async function verifyOtp({ userId, purpose, code }) {
  const now = new Date();

  const record = await OtpCode.findOneAndUpdate(
    {
      user: userId,
      purpose,
      consumedAt: null,
      expiresAt: { $gt: now },
      $expr: { $lt: ['$attempts', '$maxAttempts'] },
    },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: 'after' }
  );
  if (!record) throw invalidCode();

  const expected = Buffer.from(hashCode(userId, purpose, String(code)), 'hex');
  const actual = Buffer.from(record.codeHash, 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw invalidCode();
  }

  // Single use: only one concurrent request can consume the code.
  const consumed = await OtpCode.updateOne(
    { _id: record._id, consumedAt: null },
    { $set: { consumedAt: now } }
  );
  if (consumed.modifiedCount !== 1) throw invalidCode();

  return true;
}