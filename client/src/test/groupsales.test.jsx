import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import AppRoutes from '../routes/AppRoutes.jsx';
import DemandFormPage from '../features/groupsales/DemandFormPage.jsx';
import DemandPage from '../features/groupsales/DemandPage.jsx';
import {
  acceptContribution,
  contribute,
  createDemand,
  fetchDemand,
  withdrawContribution,
} from '../services/demands.js';
import { apiError, renderWithApp, userWithRole } from './render.js';

vi.mock('../services/demands.js');

const baseDemand = {
  id: 'd1',
  title: 'Olives pour conserverie',
  productName: 'Olives de table',
  category: 'olive-products',
  quantityNeeded: { amount: 100, unit: 'kg' },
  maxUnitPriceMillimes: 5000,
  governorate: 'sfax',
  neededBy: '2027-01-31T23:59:59.999Z',
  status: 'open',
  quantityCommitted: 0,
  remaining: 100,
  isMine: false,
  buyer: { id: '9', username: 'nour.acheteuse' },
  createdAt: '2026-12-01T10:00:00.000Z',
};

const offerOf = (overrides = {}) => ({
  id: 'c1',
  quantity: 40,
  unitPriceMillimes: 4500,
  status: 'offered',
  producer: { id: '5', username: 'leila.tozeur' },
  ...overrides,
});

const renderDemand = () =>
  renderWithApp(
    <Routes>
      <Route path="/group-sales/:id" element={<DemandPage />} />
    </Routes>,
    { route: '/group-sales/d1', auth: { status: 'authenticated', user: userWithRole('member') } }
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('a need, seen by its buyer', () => {
  const buyerView = () => ({
    ...baseDemand,
    isMine: true,
    contributions: [
      offerOf(),
      offerOf({ id: 'c2', quantity: 30, unitPriceMillimes: 4200, status: 'accepted', producer: { id: '6', username: 'salma.sfax', phone: '+21620000002' } }),
    ],
  });

  it('lists the offers and shows a phone number only for the accepted one', async () => {
    fetchDemand.mockResolvedValue(buyerView());
    renderDemand();

    expect(await screen.findByRole('heading', { name: 'Offres reçues' })).toBeInTheDocument();
    expect(screen.getByText('leila.tozeur')).toBeInTheDocument();
    expect(screen.getByText('salma.sfax')).toBeInTheDocument();
    expect(screen.getAllByText(/\+216/)).toHaveLength(1);
    expect(screen.getByRole('link', { name: '+21620000002' })).toHaveAttribute('href', 'tel:+21620000002');
  });

  it('can accept only offers that are still pending', async () => {
    const user = userEvent.setup();
    fetchDemand.mockResolvedValue(buyerView());
    acceptContribution.mockResolvedValue({
      ...buyerView(),
      quantityCommitted: 70,
      contributions: [offerOf({ status: 'accepted', producer: { id: '5', username: 'leila.tozeur', phone: '+21620000003' } }), buyerView().contributions[1]],
    });
    renderDemand();

    expect(await screen.findAllByRole('button', { name: 'Accepter' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Accepter' }));

    expect(acceptContribution).toHaveBeenCalledWith('d1', 'c1');
    expect(await screen.findAllByText('Acceptée')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
  });

  it('offers to close an open need, but not a closed one', async () => {
    fetchDemand.mockResolvedValue(buyerView());
    const { unmount } = renderDemand();
    expect(await screen.findByRole('button', { name: 'Fermer ce besoin' })).toBeInTheDocument();
    unmount();

    fetchDemand.mockResolvedValue({ ...buyerView(), status: 'closed' });
    renderDemand();
    await screen.findByRole('heading', { name: 'Offres reçues' });
    expect(screen.queryByRole('button', { name: 'Fermer ce besoin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
  });
});

describe('a need, seen by a producer', () => {
  it('sees no list of offers, and can send an offer', async () => {
    const user = userEvent.setup();
    fetchDemand.mockResolvedValue(baseDemand);
    contribute.mockResolvedValue({ ...baseDemand, myContribution: offerOf() });
    renderDemand();

    await screen.findByRole('heading', { name: 'Olives pour conserverie' });
    expect(screen.queryByRole('heading', { name: 'Offres reçues' })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Quantité proposée/), '40');
    await user.type(screen.getByLabelText(/Prix par unité/), '4,5');
    await user.click(screen.getByRole('button', { name: 'Faire une offre' }));

    expect(contribute).toHaveBeenCalledWith('d1', { quantity: 40, unitPriceMillimes: 4500, note: undefined });
    expect(await screen.findByText('Votre offre')).toBeInTheDocument();
  });

  it('checks the numbers before calling the server, and translates the server’s refusals', async () => {
    const user = userEvent.setup();
    fetchDemand.mockResolvedValue(baseDemand);
    renderDemand();

    await user.type(await screen.findByLabelText(/Quantité proposée/), '40');
    await user.type(screen.getByLabelText(/Prix par unité/), 'abc');
    await user.click(screen.getByRole('button', { name: 'Faire une offre' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/prix valide/);
    expect(contribute).not.toHaveBeenCalled();

    contribute.mockRejectedValue(apiError('EXCEEDS_REMAINING'));
    await user.clear(screen.getByLabelText(/Prix par unité/));
    await user.type(screen.getByLabelText(/Prix par unité/), '4');
    await user.click(screen.getByRole('button', { name: 'Faire une offre' }));
    expect(await screen.findByText(/dépasse ce qui est encore recherché/)).toBeInTheDocument();
  });

  it('can withdraw a pending offer, and the form is pre-filled for editing it', async () => {
    const user = userEvent.setup();
    fetchDemand.mockResolvedValue({ ...baseDemand, myContribution: offerOf() });
    withdrawContribution.mockResolvedValue({ ...baseDemand, myContribution: offerOf({ status: 'withdrawn' }) });
    renderDemand();

    expect(await screen.findByLabelText(/Quantité proposée/)).toHaveValue('40');
    expect(screen.getByRole('button', { name: 'Modifier mon offre' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retirer mon offre' }));
    expect(withdrawContribution).toHaveBeenCalledWith('d1', 'c1');
    expect(await screen.findByRole('button', { name: 'Faire une offre' })).toBeInTheDocument();
  });

  it('after acceptance sees the buyer’s phone and can no longer change the offer', async () => {
    fetchDemand.mockResolvedValue({
      ...baseDemand,
      buyer: { id: '9', username: 'nour.acheteuse', phone: '+21620000006' },
      myContribution: offerOf({ status: 'accepted' }),
    });
    renderDemand();

    expect(await screen.findByRole('link', { name: '+21620000006' })).toBeInTheDocument();
    expect(screen.getByText(/traitée par l’acheteur/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Faire une offre' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier mon offre' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retirer mon offre' })).not.toBeInTheDocument();
  });

  it('cannot make an offer on a closed need', async () => {
    fetchDemand.mockResolvedValue({ ...baseDemand, status: 'closed', myContribution: offerOf({ status: 'withdrawn' }) });
    renderDemand();

    await screen.findByRole('heading', { name: 'Olives pour conserverie' });
    expect(screen.queryByRole('button', { name: 'Faire une offre' })).not.toBeInTheDocument();
  });
});

describe('publishing a need', () => {
  const renderForm = () =>
    renderWithApp(
      <Routes>
        <Route path="/group-sales/new" element={<DemandFormPage />} />
        <Route path="/group-sales/:id" element={<p>DETAIL PAGE</p>} />
      </Routes>,
      { route: '/group-sales/new', auth: { status: 'authenticated', user: userWithRole('member') } }
    );

  it('blocks an empty form without calling the server', async () => {
    const user = userEvent.setup();
    const { container } = renderForm();

    await user.click(screen.getByRole('button', { name: 'Publier' }));

    expect(container.querySelectorAll('.field-error')).toHaveLength(5);
    expect(createDemand).not.toHaveBeenCalled();
  });

  it('sends the need with the price converted to millimes, then opens it', async () => {
    const user = userEvent.setup();
    createDemand.mockResolvedValue({ id: 'd9' });
    renderForm();
    const neededBy = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

    await user.type(screen.getByLabelText('Titre'), 'Olives pour conserverie');
    await user.type(screen.getByLabelText('Produit recherché'), 'Olives de table');
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'olive-products');
    await user.type(screen.getByLabelText('Quantité recherchée'), '100');
    await user.type(screen.getByLabelText(/Prix maximum/), '5');
    fireEvent.change(screen.getByLabelText('Date limite'), { target: { value: neededBy } });
    await user.click(screen.getByRole('button', { name: 'Publier' }));

    expect(createDemand).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Olives pour conserverie',
        productName: 'Olives de table',
        category: 'olive-products',
        quantityNeeded: { amount: 100, unit: 'kg' },
        maxUnitPriceMillimes: 5000,
        neededBy,
      })
    );
    expect(await screen.findByText('DETAIL PAGE')).toBeInTheDocument();
  });

  it('refuses a date in the past', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText('Titre'), 'Olives pour conserverie');
    await user.type(screen.getByLabelText('Produit recherché'), 'Olives de table');
    await user.selectOptions(screen.getByLabelText('Catégorie'), 'olive-products');
    await user.type(screen.getByLabelText('Quantité recherchée'), '100');
    fireEvent.change(screen.getByLabelText('Date limite'), { target: { value: '2020-01-01' } });
    await user.click(screen.getByRole('button', { name: 'Publier' }));

    expect(screen.getByText(/date future/)).toBeInTheDocument();
    expect(createDemand).not.toHaveBeenCalled();
  });
});

describe('navigation', () => {
  it('members see the group sales link, administrators and visitors do not', () => {
    const navLink = () => screen.queryByRole('link', { name: 'Ventes groupées' });

    const member = renderWithApp(<AppRoutes />, { auth: { status: 'authenticated', user: userWithRole('member') } });
    expect(navLink()).toBeInTheDocument();
    member.unmount();

    const admin = renderWithApp(<AppRoutes />, { auth: { status: 'authenticated', user: userWithRole('admin') } });
    expect(navLink()).not.toBeInTheDocument();
    admin.unmount();

    renderWithApp(<AppRoutes />);
    expect(navLink()).not.toBeInTheDocument();
  });
});