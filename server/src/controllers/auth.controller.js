import { env } from '../config/env.js';
import { REFRESH_COOKIE_NAME } from '../config/security.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { setRefreshCookie, clearRefreshCookie } from '../utils/cookies.js';
import { serializeSelf } from '../utils/serializers.js';
import * as authService from '../services/auth.service.js';

const userAgentOf = (req) => (req.get('user-agent') ?? '').slice(0, 300);

function readRefreshCookie(req) {
  const value = req.cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null;
}

function sessionResponse(res, { user, accessToken, refreshToken, refreshExpiresAt }) {
  setRefreshCookie(res, refreshToken, refreshExpiresAt);
  return sendSuccess(res, {
    accessToken,
    tokenType: 'Bearer',
    expiresIn: env.ACCESS_TOKEN_TTL_MINUTES * 60,
    user: serializeSelf(user),
  });
}

export async function register(req, res) {
  const result = await authService.registerUser(req.validated.body, { req });
  return sendSuccess(res, result, 201);
}

export async function verifyPhone(req, res) {
  const result = await authService.verifyPhone(req.validated.body, { req });
  return sendSuccess(res, result);
}

export async function resendPhoneCode(req, res) {
  await authService.resendPhoneCode(req.validated.body);
  return sendSuccess(res, { accepted: true }, 202);
}

export async function login(req, res) {
  const result = await authService.login(req.validated.body, { req, userAgent: userAgentOf(req) });
  return sessionResponse(res, result);
}

export async function refresh(req, res) {
  const rawToken = readRefreshCookie(req);
  if (!rawToken) {
    throw new AppError(401, 'INVALID_REFRESH', 'Session is no longer valid');
  }
  try {
    const result = await authService.refresh(rawToken, { req, userAgent: userAgentOf(req) });
    return sessionResponse(res, result);
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
}

export async function logout(req, res) {
  const rawToken = readRefreshCookie(req);
  if (rawToken) {
    await authService.logout(rawToken, { req });
  }
  clearRefreshCookie(res);
  return res.status(204).end();
}

export async function me(req, res) {
  const user = await authService.getSelf(req.user._id);
  return sendSuccess(res, { user: serializeSelf(user) });
}