import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppRoutes from '../routes/AppRoutes.jsx';
import { registerAccount } from '../services/auth.js';
import { apiError, renderWithApp } from './render.js';

vi.mock('../services/auth.js', async (importOriginal) => ({
  ...(await importOriginal()),
  registerAccount: vi.fn(),
}));

const submitButton = () => screen.getByRole('button', { name: 'Créer mon compte' });

async function fillValidForm(user) {
  await user.type(screen.getByLabelText(/Nom d.utilisateur/), 'amal.test');
  await user.type(screen.getByLabelText(/Numéro de téléphone/), '29123456');
  await user.type(screen.getByLabelText('Mot de passe'), 'Correct-Horse-Battery-9');
  await user.selectOptions(screen.getByLabelText('Gouvernorat'), 'sfax');
  await user.click(screen.getByLabelText(/conditions/));
}

beforeEach(() => {
  vi.clearAllMocks();
  registerAccount.mockResolvedValue({ verification: { otpSent: true } });
});

describe('registration form', () => {
  it('blocks an empty form with messages and sends nothing to the server', async () => {
    const user = userEvent.setup();
    const { container } = renderWithApp(<AppRoutes />, { route: '/register' });

    await user.click(submitButton());

    expect(container.querySelectorAll('.field-error')).toHaveLength(5);
    expect(registerAccount).not.toHaveBeenCalled();
  });

  it('blocks a password that is too short', async () => {
    const user = userEvent.setup();
    renderWithApp(<AppRoutes />, { route: '/register' });

    await fillValidForm(user);
    const password = screen.getByLabelText('Mot de passe');
    await user.clear(password);
    await user.type(password, 'short1');
    await user.click(submitButton());

    expect(screen.getByText(/au moins 10 caractères/, { selector: '.field-error' })).toBeInTheDocument();
    expect(registerAccount).not.toHaveBeenCalled();
  });

  it('only offers the member and transporter roles (never administrator)', () => {
    renderWithApp(<AppRoutes />, { route: '/register' });
    const options = within(screen.getByLabelText(/inscris comme/)).getAllByRole('option');

    expect(options.map((option) => option.textContent)).toEqual(['Membre', 'Transporteur']);
  });

  it('sends the expected data and moves to phone verification', async () => {
    const user = userEvent.setup();
    renderWithApp(<AppRoutes />, { route: '/register' });

    await fillValidForm(user);
    await user.click(submitButton());

    expect(registerAccount).toHaveBeenCalledWith({
      username: 'amal.test',
      phone: '29123456',
      password: 'Correct-Horse-Battery-9',
      governorate: 'sfax',
      role: 'member',
      language: 'fr',
      acceptTerms: true,
    });
    expect(await screen.findByRole('heading', { name: 'Vérifier le téléphone' })).toBeInTheDocument();
  });

  it('shows "username taken" next to the username field', async () => {
    registerAccount.mockRejectedValue(apiError('USERNAME_TAKEN'));
    const user = userEvent.setup();
    renderWithApp(<AppRoutes />, { route: '/register' });

    await fillValidForm(user);
    await user.click(submitButton());

    expect(await screen.findByText(/déjà pris/)).toHaveClass('field-error');
  });

  it('shows a generic message for server-rejected fields, not the server text', async () => {
    registerAccount.mockRejectedValue({
      response: {
        data: {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid request data',
            details: [{ field: 'body.password', message: 'This password is too common' }],
          },
        },
      },
    });
    const user = userEvent.setup();
    const { container } = renderWithApp(<AppRoutes />, { route: '/register' });

    await fillValidForm(user);
    await user.click(submitButton());

    expect(await screen.findByText('Valeur non valide.')).toBeInTheDocument();
    expect(container).not.toHaveTextContent('too common');
  });
});