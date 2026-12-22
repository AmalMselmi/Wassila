import api, { CSRF_HEADERS } from './api.js';
import { setAccessToken, setSessionHint } from './tokenStore.js';

export async function login({ username, password }) {
  const { data } = await api.post('/auth/login', { username, password });
  setAccessToken(data.data.accessToken);
  setSessionHint(true);
  return data.data.user;
}

export async function logout() {
  try {
    await api.post('/auth/logout', null, { headers: CSRF_HEADERS });
  } catch {
    // Even if the server cannot be reached, the local session is cleared below.
  } finally {
    setAccessToken(null);
    setSessionHint(false);
  }
}

export async function fetchMe() {
  const { data } = await api.get('/auth/me');
  return data.data.user;
}

/** Creates the account. Returns { user, verification: { otpSent } }. No session is started. */
export async function registerAccount(payload) {
  const { data } = await api.post('/auth/register', payload);
  return data.data;
}

export async function verifyPhone({ phone, code }) {
  await api.post('/auth/phone/verify', { phone, code });
}

export async function resendPhoneCode({ phone }) {
  await api.post('/auth/phone/resend', { phone });
}

export async function forgotPassword({ phone }) {
  await api.post('/auth/password/forgot', { phone });
}

export async function resetPassword({ phone, code, newPassword }) {
  await api.post('/auth/password/reset', { phone, code, newPassword });
}