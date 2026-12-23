import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import OrderPage from '../features/orders/OrderPage.jsx';
import { availableActions } from '../features/orders/orderActions.js';
import { acceptOrder, dispatchOrder, fetchOrder } from '../services/orders.js';
import { renderWithApp } from './render.js';

vi.mock('../services/orders.js');
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AAAA') } }));

const order = (overrides = {}) => ({
  id: 'o1',
  code: 'ORD-2026-ABC234',
  myRole: 'seller',
  status: 'pending',
  product: 'p1',
  productSnapshot: { title: 'Olives de Sfax', unit: 'kg' },
  quantity: 5,
  unitPriceMillimes: 4500,
  totalMillimes: 22500,
  delivery: { method: 'pickup' },
  statusHistory: [{ status: 'pending', at: '2026-12-01T10:00:00.000Z', by: 'buyer' }],
  counterpart: { id: '2', username: 'other.user', governorate: 'sfax' },
  createdAt: '2026-12-01T10:00:00.000Z',
  ...overrides,
});

const renderOrder = (route = '/orders/o1') =>
  renderWithApp(
    <Routes>
      <Route path="/orders/:id" element={<OrderPage />} />
    </Routes>,
    { route }
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('availableActions mirrors the server rules', () => {
  const actionsFor = (myRole, status) => availableActions({ myRole, status });

  it('seller and buyer see different actions on a new order', () => {
    expect(actionsFor('seller', 'pending')).toEqual(['accept', 'reject', 'counterOffer']);
    expect(actionsFor('buyer', 'pending')).toEqual(['cancel']);
  });

  it('only the buyer answers a counter-offer', () => {
    expect(actionsFor('buyer', 'counter_offered')).toEqual(['accept', 'cancel']);
    expect(actionsFor('seller', 'counter_offered')).toEqual([]);
  });

  it('after acceptance both can cancel, but only the seller prepares and dispatches', () => {
    expect(actionsFor('seller', 'accepted')).toEqual(['prepare', 'cancel']);
    expect(actionsFor('buyer', 'accepted')).toEqual(['cancel']);
    expect(actionsFor('seller', 'preparing')).toEqual(['dispatch', 'cancel']);
    expect(actionsFor('buyer', 'preparing')).toEqual([]);
  });

  it('after dispatch nobody can cancel; only the buyer confirms delivery', () => {
    expect(actionsFor('seller', 'dispatched')).toEqual(['newCode']);
    expect(actionsFor('buyer', 'dispatched')).toEqual(['confirmDelivery']);
  });

  it('final orders have no actions', () => {
    for (const status of ['delivered', 'rejected', 'cancelled']) {
      expect(actionsFor('seller', status)).toEqual([]);
      expect(actionsFor('buyer', status)).toEqual([]);
    }
  });
});

describe('order page', () => {
  it('a seller sees accept, reject and counter-offer on a new order, and can accept', async () => {
    const user = userEvent.setup();
    fetchOrder.mockResolvedValue(order());
    acceptOrder.mockResolvedValue(order({ status: 'accepted' }));
    renderOrder();

    await screen.findByRole('heading', { name: /ORD-2026-ABC234/ });
    expect(screen.getByRole('button', { name: 'Refuser' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Contre-proposition' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Annuler la commande' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Accepter' }));
    expect(acceptOrder).toHaveBeenCalledWith('o1');
    expect(await screen.findByText('Acceptée')).toBeInTheDocument();
  });

  it('a buyer can only cancel a new order, never accept it', async () => {
    fetchOrder.mockResolvedValue(order({ myRole: 'buyer' }));
    renderOrder();

    expect(await screen.findByRole('button', { name: 'Annuler la commande' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
  });

  it('the phone number appears only when the API provides it', async () => {
    fetchOrder.mockResolvedValue(order({ status: 'accepted', counterpart: { id: '2', username: 'x', phone: '+21620000009' } }));
    const { unmount } = renderOrder();
    expect(await screen.findByRole('link', { name: '+21620000009' })).toHaveAttribute('href', 'tel:+21620000009');
    unmount();

    fetchOrder.mockResolvedValue(order());
    renderOrder();
    await screen.findByRole('heading', { name: /ORD-2026-ABC234/ });
    expect(screen.queryByText(/\+216/)).not.toBeInTheDocument();
    expect(screen.getByText(/partagé après l’acceptation/)).toBeInTheDocument();
  });

  it('dispatching shows the delivery code to the seller', async () => {
    const user = userEvent.setup();
    const token = 'T'.repeat(43);
    fetchOrder.mockResolvedValue(order({ status: 'preparing' }));
    dispatchOrder.mockResolvedValue({
      order: order({ status: 'dispatched' }),
      deliveryToken: token,
      deliveryTokenExpiresAt: '2026-12-20T00:00:00.000Z',
    });
    renderOrder();

    await user.click(await screen.findByRole('button', { name: 'Marquer comme expédiée' }));

    expect(await screen.findByText(token)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Code de livraison' })).toBeInTheDocument();
  });

  it('a code from the QR link (#code=...) is copied into the buyer’s field', async () => {
    fetchOrder.mockResolvedValue(order({ myRole: 'buyer', status: 'dispatched' }));
    renderOrder({ pathname: '/orders/o1', hash: '#code=SCANNED-CODE' });

    expect(await screen.findByLabelText('Code de livraison')).toHaveValue('SCANNED-CODE');
  });
});