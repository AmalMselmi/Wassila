import axios from 'axios';
import { getAccessToken, setAccessToken, setSessionHint } from './tokenStore.js';

// Required by the server on endpoints that use the refresh cookie (CSRF defence).
export const CSRF_HEADERS = { 'X-Requested-With': 'wassila-web' };

const base = { baseURL: '/api/v1', timeout: 15000, withCredentials: true };

const api = axios.create(base);
// A separate client for renewal, so renewal itself never triggers renewal.
const renewalClient = axios.create({ ...base, headers: CSRF_HEADERS });

let authLostHandler = () => {};

/** Called when the session can no longer be renewed (the user must log in again). */
export function setAuthLostHandler(handler) {
  authLostHandler = handler;
}

let refreshPromise = null;

/**
 * Gets a new access token using the refresh cookie. Only ONE renewal runs at a time:
 * concurrent callers share it. Refresh tokens rotate, so two parallel renewals could
 * make the server reject one of them.
 */
export function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = renewalClient
      .post('/auth/refresh')
      .then(({ data }) => {
        setAccessToken(data.data.accessToken);
        setSessionHint(true);
        return data.data.user;
      })
      .catch((error) => {
        setAccessToken(null);
        setSessionHint(false);
        throw error;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const code = error.response?.data?.error?.code;

    // Only an EXPIRED token is renewed (and each request is retried at most once).
    if (error.response?.status === 401 && code === 'TOKEN_EXPIRED' && original && !original.retried) {
      original.retried = true;
      try {
        await refreshSession();
      } catch {
        authLostHandler();
        throw error;
      }
      return api(original);
    }
    throw error;
  }
);

export default api;