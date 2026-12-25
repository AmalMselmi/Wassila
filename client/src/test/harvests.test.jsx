import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import HarvestFormPage from '../features/harvests/HarvestFormPage.jsx';
import HarvestPage from '../features/harvests/HarvestPage.jsx';
import {
  cancelHarvest,
  completeHarvest,
  createHarvest,
  fetchHarvest,
  joinHarvest,
  leaveHarvest,
} from '../services/harvests.js';
import { apiError, renderWithApp, userWithRole } from './render.js';

vi.mock('../services/harvests.js');

const member = { status: 'authenticated', user: userWithRole('member') };

const harvest = (overrides = {}) => ({
  id: 'h1',
  title: 'Récolte des olives',
  crop: 'olives',
  startsAt: '2099-01-10T07:00:00.000Z',
  governorate: 'sfax',
  helpersNeeded: 3,
  transportNeeded: true,
  status: 'open',
  isPast: false,
  participantCount: 1,
  spotsLeft: 2,
  isMine: false,
  joined: false,
  organizer: { id: '9', username: 'salma.sfax' },
  ...overrides,
});

const renderHarvest = () =>
  renderWithApp(
    <Routes>
      <Route path="/harvests/:id" element={<HarvestPage />} />
    </Routes>,
    { route: '/harvests/h1', auth: member }
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('harvest page for a helper', () => {
  it('can join when a place is free, and sees no participant names', async () => {
    const user = userEvent.setup();
    fetchHarvest.mockResolvedValue(harvest());
    joinHarvest.mockResolvedValue(harvest({ joined: true, participantCount: 2, spotsLeft: 1 }));
    renderHarvest();

    await user.click(await screen.findByRole('button', { name: 'Participer' }));

    expect(joinHarvest).toHaveBeenCalledWith('h1');
    expect(await screen.findByText(/Vous participez/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ne plus participer' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Participants' })).not.toBeInTheDocument();
  });

  it('can leave, and sees the server’s refusal translated', async () => {
    const user = userEvent.setup();
    fetchHarvest.mockResolvedValue(harvest({ joined: true }));
    leaveHarvest.mockRejectedValue(apiError('HARVEST_CLOSED'));
    renderHarvest();

    await user.click(await screen.findByRole('button', { name: 'Ne plus participer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/n’est plus ouverte/);
  });

  it('cannot join a full or already started harvest', async () => {
    fetchHarvest.mockResolvedValue(harvest({ spotsLeft: 0, participantCount: 3 }));
    const { unmount } = renderHarvest();
    expect(await screen.findByText('Il n’y a plus de place.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Participer' })).not.toBeInTheDocument();
    unmount();

    fetchHarvest.mockResolvedValue(harvest({ isPast: true }));
    renderHarvest();
    expect(await screen.findByText(/a déjà commencé/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Participer' })).not.toBeInTheDocument();
  });
});

describe('harvest page for the organizer', () => {
  const mine = (overrides = {}) =>
    harvest({
      isMine: true,
      participants: [{ id: '5', username: 'leila.tozeur', governorate: 'tozeur' }],
      ...overrides,
    });

  it('sees the participants, can edit and cancel, but cannot join or complete before the start', async () => {
    fetchHarvest.mockResolvedValue(mine());
    renderHarvest();

    expect(await screen.findByText(/leila.tozeur/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Modifier' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Annuler la récolte' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Participer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marquer comme terminée' })).not.toBeInTheDocument();
  });

  it('can complete a harvest that has started', async () => {
    const user = userEvent.setup();
    fetchHarvest.mockResolvedValue(mine({ isPast: true }));
    completeHarvest.mockResolvedValue(mine({ isPast: true, status: 'completed' }));
    renderHarvest();

    await user.click(await screen.findByRole('button', { name: 'Marquer comme terminée' }));
    expect(completeHarvest).toHaveBeenCalledWith('h1');
    expect(await screen.findByText('Terminée')).toBeInTheDocument();
  });

  it('asks for confirmation before cancelling', async () => {
    const user = userEvent.setup();
    fetchHarvest.mockResolvedValue(mine());
    cancelHarvest.mockResolvedValue(mine({ status: 'cancelled' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderHarvest();

    await user.click(await screen.findByRole('button', { name: 'Annuler la récolte' }));
    expect(cancelHarvest).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Annuler la récolte' }));
    expect(cancelHarvest).toHaveBeenCalledWith('h1');
    expect(await screen.findByText('Annulée')).toBeInTheDocument();
    confirm.mockRestore();
  });
});

describe('harvest form', () => {
  const renderForm = () =>
    renderWithApp(
      <Routes>
        <Route path="/harvests/new" element={<HarvestFormPage />} />
        <Route path="/harvests/:id" element={<p>HARVEST PAGE</p>} />
      </Routes>,
      { route: '/harvests/new', auth: member }
    );

  async function fillBasics(user, startDate) {
    await user.type(screen.getByLabelText('Titre'), 'Récolte des olives');
    await user.type(screen.getByLabelText('Culture récoltée'), 'olives');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: startDate } });
    await user.selectOptions(screen.getByLabelText('Gouvernorat'), 'sfax');
  }

  it('refuses a past date without calling the server', async () => {
    const user = userEvent.setup();
    renderForm();

    await fillBasics(user, '2020-01-01');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(screen.getByText(/date future/)).toBeInTheDocument();
    expect(createHarvest).not.toHaveBeenCalled();
  });

  it('sends the harvest in the expected shape and opens it', async () => {
    const user = userEvent.setup();
    createHarvest.mockResolvedValue({ id: 'h9' });
    renderForm();
    const startDate = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

    await fillBasics(user, startDate);
    await user.clear(screen.getByLabelText("Nombre d’aides recherchées"));
    await user.type(screen.getByLabelText("Nombre d’aides recherchées"), '4');
    await user.click(screen.getByLabelText('Un transport est nécessaire'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(createHarvest).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Récolte des olives',
        crop: 'olives',
        startDate,
        startTime: '08:00',
        governorate: 'sfax',
        helpersNeeded: 4,
        transportNeeded: true,
      })
    );
    expect(await screen.findByText('HARVEST PAGE')).toBeInTheDocument();
  });
});