import { env } from '../config/env.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { setRefreshCookie, clearRefreshCookie } from '../utils/cookies.js';
import { serializeSelf, serializePublic } from '../utils/serializers.js';
import * as passwordResetService from '../services/passwordReset.service.js';
import * as accountService from '../services/account.service.js';
import { revokeAllUserSessions } from '../services/session.service.js';
import { recordAudit } from '../audit/audit.service.js';

const userAgentOf = (req) => (req.get('user-agent') ?? '').slice(0, 300);

export async function forgotPassword(req, res) {
  await passwordResetService.requestPasswordReset(req.validated.body);
  // The same answer whether or not the number has an account.
  return sendSuccess(res, { accepted: true }, 202);
}

export async function resetPassword(req, res) {
  const result = await passwordResetService.resetPassword(req.validated.body, { req });
  return sendSuccess(res, result);
}

export async function logoutAll(req, res) {
  await revokeAllUserSessions(req.user._id, 'logout_all');
  await recordAudit({
    req,
    action: 'auth.logout_all',
    targetType: 'User',
    targetId: req.user._id,
    outcome: 'success',
  });
  clearRefreshCookie(res);
  return res.status(204).end();
}

export async function publicProfile(req, res) {
  const user = await accountService.getPublicProfile(req.validated.params.id);
  return sendSuccess(res, { user: serializePublic(user) });
}

export async function updateProfile(req, res) {
  const user = await accountService.updateProfile(req.user, req.validated.body, { req });
  return sendSuccess(res, { user: serializeSelf(user) });
}

export async function changePassword(req, res) {
  const { user, accessToken, refreshToken, refreshExpiresAt } = await accountService.changePassword(
    req.user,
    req.validated.body,
    { req, userAgent: userAgentOf(req) }
  );
  setRefreshCookie(res, refreshToken, refreshExpiresAt);
  return sendSuccess(res, {
    accessToken,
    tokenType: 'Bearer',
    expiresIn: env.ACCESS_TOKEN_TTL_MINUTES * 60,
    user: serializeSelf(user),
  });
}

export async function deleteAccount(req, res) {
  await accountService.deleteAccount(req.user, req.validated.body, { req });
  clearRefreshCookie(res);
  return res.status(204).end();
}