import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './authContext.js';
import { refreshSession, setAuthLostHandler } from '../services/api.js';
import { hasSessionHint } from '../services/tokenStore.js';
import * as authService from '../services/auth.js';

const ANONYMOUS = { status: 'anonymous', user: null };

export default function AuthProvider({ children }) {
  // "loading" only if there may be a session to restore.
  const [state, setState] = useState(() =>
    hasSessionHint() ? { status: 'loading', user: null } : ANONYMOUS
  );

  useEffect(() => {
    // If a later renewal fails, the user is signed out everywhere in the UI.
    setAuthLostHandler(() => setState(ANONYMOUS));

    if (!hasSessionHint()) return undefined;

    let active = true;
    refreshSession()
      .then((user) => {
        if (active) setState({ status: 'authenticated', user });
      })
      .catch(() => {
        if (active) setState(ANONYMOUS);
      });
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const user = await authService.login(credentials);
    setState({ status: 'authenticated', user });
    return user;
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    setState(ANONYMOUS);
  }, []);

  const value = useMemo(() => ({ ...state, login, logout }), [state, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}