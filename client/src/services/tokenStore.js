// The access token lives ONLY in this variable. It is never written to localStorage,
// sessionStorage or a cookie, so page scripts cannot find a stored credential.
let accessToken = null;

export function getAccessToken() {
  return accessToken;
}

export function setAccessToken(token) {
  accessToken = token;
}

// A non-secret hint (just "1") telling the app whether to try silent renewal at startup.
// It is not a credential: without the HttpOnly refresh cookie it is useless.
const HINT_KEY = 'wassila.session';

export function hasSessionHint() {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSessionHint(value) {
  try {
    if (value) localStorage.setItem(HINT_KEY, '1');
    else localStorage.removeItem(HINT_KEY);
  } catch {
    // Storage unavailable: the user will just have to log in again after a reload.
  }
}