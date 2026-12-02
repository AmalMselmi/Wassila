import User from '../models/User.js';
import { ACCOUNT_STATUS } from '../config/constants.js';
import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../services/token.service.js';

const BEARER = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/;

export async function authenticate(req, res, next) {
  const match = BEARER.exec(req.get('authorization') ?? '');
  if (!match) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }

  const { userId, issuedAt, jti } = await verifyAccessToken(match[1]);

  const user = await User.findById(userId);
  if (!user || user.accountStatus === ACCOUNT_STATUS.DELETED) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  if (user.accountStatus === ACCOUNT_STATUS.SUSPENDED) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended');
  }
  if (!user.verification?.phoneVerified) {
    throw new AppError(403, 'PHONE_NOT_VERIFIED', 'Phone number not verified');
  }
  // Tokens issued before the last password change are no longer valid.
  if (user.passwordChangedAt && issuedAt < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
    throw new AppError(401, 'INVALID_TOKEN', 'Session ended, please log in again');
  }

  req.user = user;
  req.auth = { userId, jti };
  next();
}