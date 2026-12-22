import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import AppRoutes from '../routes/AppRoutes.jsx';
import { fetchAuditLogs } from '../services/admin.js';
import { fetchMe } from '../services/auth.js';
import { renderWithApp, userWithRole } from './render.js';

vi.mock('../services/admin.js', () => ({ fetchAuditLogs: vi.fn() }));
vi.mock('../services/auth.js', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchMe: vi.fn(),
}));

const signedIn = (role) => ({ status: 'authenticated', user: userWithRole(role) });
const mainNav = () => within(screen.getByRole('navigation', { name: 'Navigation principale' }));

beforeEach(() => {
  vi.clearAllMocks();
  fetchAuditLogs.mockResolvedValue({
    items: [
      {
        id: 'a1',
        actor: null,
        actorRole: 'member',
        action: 'auth.login',
        targetType: 'User',
        outcome: 'success',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    pagination: { page: 1, limit: 20, total: 1, pages: 1 },
  });
  fetchMe.mockResolvedValue({
    username: 'member.test',
    role: 'member',
    governorate: 'sfax',
    phone: '+21620000001',
    verification: { phoneVerified: true, identityStatus: 'unverified' },
  });
});

describe('navigation by role', () => {
  it('an anonymous visitor sees login and register, and no account or admin link', () => {
    renderWithApp(<AppRoutes />);
    const nav = mainNav();

    expect(nav.getByRole('link', { name: 'Se connecter' })).toBeInTheDocument();
    expect(nav.getByRole('link', { name: 'Créer un compte' })).toBeInTheDocument();
    expect(nav.queryByRole('link', { name: 'Mon compte' })).not.toBeInTheDocument();
    expect(nav.queryByRole('link', { name: 'Administration' })).not.toBeInTheDocument();
  });

  it('a member sees the account link and logout, but no admin link', () => {
    renderWithApp(<AppRoutes />, { auth: signedIn('member') });
    const nav = mainNav();

    expect(nav.getByRole('link', { name: 'Mon compte' })).toBeInTheDocument();
    expect(nav.getByRole('button', { name: 'Se déconnecter' })).toBeInTheDocument();
    expect(nav.queryByRole('link', { name: 'Administration' })).not.toBeInTheDocument();
    expect(nav.queryByRole('link', { name: 'Se connecter' })).not.toBeInTheDocument();
  });

  it('a transporter does not see the admin link either', () => {
    renderWithApp(<AppRoutes />, { auth: signedIn('transporter') });
    expect(mainNav().queryByRole('link', { name: 'Administration' })).not.toBeInTheDocument();
  });

  it('an administrator sees the administration link', () => {
    renderWithApp(<AppRoutes />, { auth: signedIn('admin') });
    expect(mainNav().getByRole('link', { name: 'Administration' })).toBeInTheDocument();
  });
});

describe('route protection', () => {
  it('sends an anonymous visitor from a protected page to the login page', async () => {
    renderWithApp(<AppRoutes />, { route: '/account' });
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
  });

  it('shows a loading message while the session is being restored', () => {
    renderWithApp(<AppRoutes />, { route: '/account', auth: { status: 'loading' } });
    expect(screen.getByText(/Chargement/)).toBeInTheDocument();
  });

  it('sends an anonymous visitor from /admin to the login page', async () => {
    renderWithApp(<AppRoutes />, { route: '/admin' });
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument();
    expect(fetchAuditLogs).not.toHaveBeenCalled();
  });

  it('a member who opens /admin sees "access denied" and no admin data is requested', async () => {
    renderWithApp(<AppRoutes />, { route: '/admin', auth: signedIn('member') });
    expect(await screen.findByRole('heading', { name: 'Accès refusé' })).toBeInTheDocument();
    expect(fetchAuditLogs).not.toHaveBeenCalled();
  });

  it('an administrator sees the audit log table', async () => {
    renderWithApp(<AppRoutes />, { route: '/admin', auth: signedIn('admin') });
    const table = await screen.findByRole('table');

    expect(within(table).getByText('auth.login')).toBeInTheDocument();
    expect(within(table).getByText('Réussi')).toBeInTheDocument();
    expect(fetchAuditLogs).toHaveBeenCalledTimes(1);
  });

  it('keeps signed-in users away from the registration page', async () => {
    renderWithApp(<AppRoutes />, { route: '/register', auth: signedIn('member') });
    expect(await screen.findByRole('heading', { name: 'Mon compte' })).toBeInTheDocument();
  });
});