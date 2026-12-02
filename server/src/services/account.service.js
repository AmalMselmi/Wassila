import {
  User,
  Order,
  Trip,
  Product,
  ForumPost,
  Comment,
  Harvest,
  Notification,
  TrustedContact,
  LocationShare,
  OtpCode,
  VerificationRequest,
  AIConversation,
  AIMessage,
  AIListingDraft,
  AIUsage,
  RefreshToken,
} from '../models/index.js';
import { ACCOUNT_STATUS, ROLES } from '../config/constants.js';
import { ORDER_STATUS, PRODUCT_STATUS, HARVEST_STATUS } from '../config/market.constants.js';
import { TRIP_STATUS } from '../config/mobility.constants.js';
import { CONTENT_STATUS } from '../config/community.constants.js';
import { PASSWORD_MAX_BYTES } from '../config/security.js';
import { AppError } from '../utils/AppError.js';
import { hashPassword, verifyPassword } from './password.service.js';
import { createSession, revokeAllUserSessions } from './session.service.js';
import { recordAudit } from '../audit/audit.service.js';

const ACTIVE_ORDER_STATUSES = [
  ORDER_STATUS.PENDING,
  ORDER_STATUS.COUNTER_OFFERED,
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.DISPATCHED,
];
const ACTIVE_TRIP_STATUSES = [TRIP_STATUS.SCHEDULED, TRIP_STATUS.IN_PROGRESS];

const wrongPassword = () => new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect password');

async function passwordMatches(plain, hash) {
  if (Buffer.byteLength(plain, 'utf8') > PASSWORD_MAX_BYTES) return false;
  return verifyPassword(plain, hash);
}

// ---------------------------------------------------------------- public profile

export async function getPublicProfile(id) {
  const user = await User.findById(id);
  // Suspended, deleted and unverified accounts look like they do not exist.
  if (
    !user ||
    user.accountStatus !== ACCOUNT_STATUS.ACTIVE ||
    !user.verification?.phoneVerified
  ) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }
  return user;
}

// ---------------------------------------------------------------- profile

/** `updates` is already validated: it can only contain the editable profile fields. */
export async function updateProfile(user, updates, { req }) {
  if (updates.transporterProfile && user.role !== ROLES.TRANSPORTER) {
    throw new AppError(403, 'FORBIDDEN', 'Only transporters have a transporter profile');
  }

  const updated = await User.findByIdAndUpdate(
    user._id,
    { $set: updates },
    { returnDocument: 'after', runValidators: true }
  ).select('+phone +gender');

  await recordAudit({
    req,
    action: 'user.profile_update',
    targetType: 'User',
    targetId: user._id,
    outcome: 'success',
    details: { fields: Object.keys(updates).length },
  });
  return updated;
}

// ---------------------------------------------------------------- password change

export async function changePassword(user, { currentPassword, newPassword }, { req, userAgent }) {
  const full = await User.findById(user._id).select('+passwordHash');

  if (!(await passwordMatches(currentPassword, full.passwordHash))) {
    await recordAudit({
      req,
      actor: user,
      action: 'user.password_change',
      targetType: 'User',
      targetId: user._id,
      outcome: 'failure',
    });
    throw wrongPassword();
  }
  if (await verifyPassword(newPassword, full.passwordHash)) {
    throw new AppError(400, 'PASSWORD_UNCHANGED', 'The new password must be different');
  }

  await User.updateOne(
    { _id: user._id },
    {
      $set: { passwordHash: await hashPassword(newPassword), passwordChangedAt: new Date() },
      $unset: { lockUntil: 1 },
    }
  );

  // End every session, then start a fresh one so the current device stays signed in.
  await revokeAllUserSessions(user._id, 'password_change');
  const session = await createSession(full, { userAgent });

  await recordAudit({
    req,
    actor: user,
    action: 'user.password_change',
    targetType: 'User',
    targetId: user._id,
    outcome: 'success',
  });
  return { user: full, ...session };
}

// ---------------------------------------------------------------- account deletion

/**
 * Anonymises the account: personal data and private records are deleted, public content is
 * hidden, and orders, ratings and audit records stay as history (they only reference the
 * anonymised account). Identity-verification image files will also be removed from storage
 * when the upload module exists (Phase 5).
 */
export async function deleteAccount(user, { password }, { req }) {
  if (user.role === ROLES.ADMIN) {
    throw new AppError(403, 'FORBIDDEN', 'Administrator accounts cannot be deleted this way');
  }

  const full = await User.findById(user._id).select('+passwordHash');
  if (!(await passwordMatches(password, full.passwordHash))) {
    await recordAudit({
      req,
      actor: user,
      action: 'account.delete',
      targetType: 'User',
      targetId: user._id,
      outcome: 'failure',
    });
    throw wrongPassword();
  }

  const id = user._id;
  const [activeOrders, activeTrips] = await Promise.all([
    Order.countDocuments({
      $or: [{ buyer: id }, { seller: id }],
      status: { $in: ACTIVE_ORDER_STATUSES },
    }),
    Trip.countDocuments({ transporter: id, status: { $in: ACTIVE_TRIP_STATUSES } }),
  ]);
  if (activeOrders + activeTrips > 0) {
    throw new AppError(
      409,
      'ACCOUNT_HAS_ACTIVE_ACTIVITY',
      'Finish or cancel your active orders and trips before deleting your account',
      { activeOrders, activeTrips }
    );
  }

  const now = new Date();
  await Promise.all([
    // Public content is hidden.
    Product.updateMany({ seller: id }, { $set: { status: PRODUCT_STATUS.REMOVED } }),
    ForumPost.updateMany({ author: id }, { $set: { status: CONTENT_STATUS.DELETED, deletedAt: now } }),
    Comment.updateMany({ author: id }, { $set: { status: CONTENT_STATUS.DELETED, deletedAt: now } }),
    Harvest.updateMany(
      { organizer: id, status: HARVEST_STATUS.OPEN },
      { $set: { status: HARVEST_STATUS.CANCELLED } }
    ),
    // Private data is deleted.
    Notification.deleteMany({ user: id }),
    TrustedContact.deleteMany({ owner: id }),
    LocationShare.deleteMany({ user: id }),
    OtpCode.deleteMany({ user: id }),
    VerificationRequest.deleteMany({ user: id }),
    AIConversation.deleteMany({ user: id }),
    AIMessage.deleteMany({ user: id }),
    AIListingDraft.deleteMany({ user: id }),
    AIUsage.deleteMany({ user: id }),
    RefreshToken.deleteMany({ user: id }),
  ]);

  await User.updateOne(
    { _id: id },
    {
      $set: {
        username: `del-${id}`,
        accountStatus: ACCOUNT_STATUS.DELETED,
        deletedAt: now,
        passwordChangedAt: now,
        'verification.phoneVerified': false,
        'verification.identityStatus': 'unverified',
      },
      $unset: {
        phone: 1,
        passwordHash: 1,
        gender: 1,
        displayName: 1,
        bio: 1,
        avatarFile: 1,
        expertProfile: 1,
        transporterProfile: 1,
        suspension: 1,
        lockUntil: 1,
        failedLoginCount: 1,
        'verification.phoneVerifiedAt': 1,
        'verification.identityMethod': 1,
        'verification.identityVerifiedAt': 1,
        'verification.identityVerifiedBy': 1,
      },
    }
  );

  await recordAudit({
    req,
    actor: user,
    action: 'account.delete',
    targetType: 'User',
    targetId: id,
    outcome: 'success',
  });
}