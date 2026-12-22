import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { AuthContext } from '../context/authContext.js';

export const userWithRole = (role) => ({ id: '1', username: `${role}.test`, role });

// Mimics the shape of a failed API request (what axios throws).
export const apiError = (code) => ({ response: { data: { error: { code } } } });

/**
 * Renders `ui` inside a router and an authentication context.
 * `route` can be a path or { pathname, state }. `auth` overrides status, user, login, logout.
 */
export function renderWithApp(ui, { route = '/', auth = {} } = {}) {
  const value = { status: 'anonymous', user: null, login: vi.fn(), logout: vi.fn(), ...auth };
  const result = render(
    createElement(
      MemoryRouter,
      { initialEntries: [route] },
      createElement(AuthContext.Provider, { value }, ui)
    )
  );
  return { ...result, auth: value };
}