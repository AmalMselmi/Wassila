import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import {
  getAccessToken,
  hasSessionHint,
  setAccessToken,
  setSessionHint,
} from '../services/tokenStore.js';

const calls = [];
let handler = async () => ({ status: 200, data: {} });

// A fake network: records each request and answers with whatever `handler` returns.
async function fakeAdapter(config) {
  calls.push({
    method: config.method,
    url: config.url,
    authorization: config.headers.get('Authorization') ?? null,
    csrf: config.headers.get('X-Requested-With') ?? null,
  });
  const { status = 200, data = {} } = await handler(config);
  const response = { data, status, statusText: String(status), headers: {}, config, request: {} };
  if (status >= 200 && status < 300) return response;
  throw new axios.AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, response);
}

// Both clients in api.js copy axios' defaults when they are created, so the adapter is set first.
axios.defaults.adapter = fakeAdapter;
const { default: api, setAuthLostHandler } = await import('../services/api.js');

const apiError = (status, code) => ({ status, data: { success: false, error: { code } } });
const expired = apiError(401, 'TOKEN_EXPIRED');
const refreshOk = (token = 'new-token') => ({
  status: 200,
  data: { success: true, data: { accessToken: token, user: { id: '1' } } },
});
const callsTo = (url) => calls.filter((call) => call.url === url);

// A server that accepts only the NEW token and renews on request.
function serverWithExpiredToken({ refreshDelayMs = 0 } = {}) {
  handler = async (config) => {
    if (config.url === '/auth/refresh') {
      if (refreshDelayMs) await new Promise((resolve) => setTimeout(resolve, refreshDelayMs));
      return refreshOk();
    }
    return config.headers.get('Authorization') === 'Bearer new-token'
      ? { status: 200, data: { ok: true } }
      : expired;
  };
}

beforeEach(() => {
  calls.length = 0;
  handler = async () => ({ status: 200, data: {} });
  setAccessToken(null);
  setSessionHint(false);
  setAuthLostHandler(() => {});
});

describe('API client', () => {
  it('adds the access token to requests', async () => {
    setAccessToken('abc');
    await api.get('/ping');
    expect(calls[0].authorization).toBe('Bearer abc');
  });

  it('sends no Authorization header when there is no token', async () => {
    await api.get('/ping');
    expect(calls[0].authorization).toBeNull();
  });

  it('renews an expired token once, with the CSRF header, and retries the request', async () => {
    setAccessToken('old');
    serverWithExpiredToken();

    const response = await api.get('/protected');

    expect(response.data.ok).toBe(true);
    expect(getAccessToken()).toBe('new-token');
    expect(callsTo('/auth/refresh')).toHaveLength(1);
    expect(callsTo('/auth/refresh')[0].method).toBe('post');
    expect(callsTo('/auth/refresh')[0].csrf).toBe('wassila-web');
    expect(callsTo('/protected')).toHaveLength(2);
  });

  it('runs a single renewal when several requests expire at the same time', async () => {
    setAccessToken('old');
    serverWithExpiredToken({ refreshDelayMs: 20 });

    const responses = await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);

    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(callsTo('/auth/refresh')).toHaveLength(1);
  });

  it('gives up after one retry instead of looping forever', async () => {
    setAccessToken('old');
    handler = async (config) => (config.url === '/auth/refresh' ? refreshOk() : expired);

    await expect(api.get('/protected')).rejects.toBeTruthy();

    expect(callsTo('/auth/refresh')).toHaveLength(1);
    expect(callsTo('/protected')).toHaveLength(2);
  });

  it('signs the user out when the session cannot be renewed', async () => {
    setAccessToken('old');
    setSessionHint(true);
    const lost = vi.fn();
    setAuthLostHandler(lost);
    handler = async (config) =>
      config.url === '/auth/refresh' ? apiError(401, 'INVALID_REFRESH') : expired;

    await expect(api.get('/protected')).rejects.toBeTruthy();

    expect(lost).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
    expect(hasSessionHint()).toBe(false);
  });

  it('does not try to renew for other kinds of 401 errors', async () => {
    setAccessToken('bad');
    handler = async () => apiError(401, 'INVALID_TOKEN');

    await expect(api.get('/protected')).rejects.toBeTruthy();

    expect(callsTo('/auth/refresh')).toHaveLength(0);
  });
});

describe('token storage', () => {
  it('keeps the access token in memory only, never in browser storage', () => {
    setAccessToken('secret-token-value');

    expect(getAccessToken()).toBe('secret-token-value');
    expect(Object.values(localStorage)).not.toContain('secret-token-value');
    expect(Object.values(sessionStorage)).not.toContain('secret-token-value');
    expect(document.cookie).not.toContain('secret-token-value');
  });

  it('the session hint is a plain flag, not a credential', () => {
    setSessionHint(true);
    expect(localStorage.getItem('wassila.session')).toBe('1');
    expect(hasSessionHint()).toBe(true);

    setSessionHint(false);
    expect(localStorage.getItem('wassila.session')).toBeNull();
  });
});