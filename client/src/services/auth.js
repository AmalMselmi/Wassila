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