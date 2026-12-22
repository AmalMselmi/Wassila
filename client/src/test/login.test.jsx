import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoginPage from '../features/auth/LoginPage.jsx';
import { apiError, renderWithApp } from './render.js';

const usernameInput = () => screen.getByLabelText(/Nom d.utilisateur/);
const passwordInput = () => screen.getByLabelText('Mot de passe');
const submitButton = () => screen.getByRole('button', { name: 'Se connecter' });

describe('login form', () => {
  it('keeps the button disabled until both fields are filled, and hides the password', async () => {
    const user = userEvent.setup();
    renderWithApp(<LoginPage />);

    expect(submitButton()).toBeDisabled();
    expect(passwordInput()).toHaveAttribute('type', 'password');

    await user.type(usernameInput(), 'salma.sfax');
    expect(submitButton()).toBeDisabled();
    await user.type(passwordInput(), 'secret-pass-123');
    expect(submitButton()).toBeEnabled();
  });

  it('sends the trimmed username and the password', async () => {
    const user = userEvent.setup();
    const { auth } = renderWithApp(<LoginPage />, { auth: { login: vi.fn().mockResolvedValue({}) } });

    await user.type(usernameInput(), '  salma.sfax  ');
    await user.type(passwordInput(), 'secret-pass-123');
    await user.click(submitButton());

    expect(auth.login).toHaveBeenCalledWith({ username: 'salma.sfax', password: 'secret-pass-123' });
  });

  it('shows a translated message for a known error code', async () => {
    const user = userEvent.setup();
    renderWithApp(<LoginPage />, {
      auth: { login: vi.fn().mockRejectedValue(apiError('INVALID_CREDENTIALS')) },
    });

    await user.type(usernameInput(), 'salma.sfax');
    await user.type(passwordInput(), 'wrong-password');
    await user.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect/);
  });

  it('shows a generic message for an unknown error code, never the raw code', async () => {
    const user = userEvent.setup();
    renderWithApp(<LoginPage />, {
      auth: { login: vi.fn().mockRejectedValue(apiError('SOMETHING_NEW')) },
    });

    await user.type(usernameInput(), 'salma.sfax');
    await user.type(passwordInput(), 'whatever-123');
    await user.click(submitButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/inattendue/);
    expect(alert).not.toHaveTextContent('SOMETHING_NEW');
  });

  it('shows the success notice after phone verification', () => {
    renderWithApp(<LoginPage />, {
      route: { pathname: '/login', state: { notice: 'phoneVerified' } },
    });
    expect(screen.getByRole('status')).toHaveTextContent(/Téléphone vérifié/);
  });
});