import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import AppRoutes from '../routes/AppRoutes.jsx';
import NotificationBell from '../features/notifications/NotificationBell.jsx';
import NotificationsPage from '../features/notifications/NotificationsPage.jsx';
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notifications.js';
import { renderWithApp, userWithRole } from './render.js';

vi.mock('../services/notifications.js');

const member = { status: 'authenticated', user: userWithRole('member') };

const notification = (overrides = {}) => ({
  id: 'n1',
  type: 'order_updated',
  data: { code: 'ORD-2026-ABC234', status: 'accepted' },
  link: '/orders/o1',
  read: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  ...overrides,
});

const page = (items) => ({ items, pagination: { page: 1, limit: 20, total: items.length, pages: items.length ? 1 : 0 } });

beforeEach(() => {
  vi.clearAllMocks();
  fetchUnreadCount.mockResolvedValue(0);
});

describe('notification bell', () => {
  it('shows the unread count, with an accessible name, and nothing when there are none', async () => {
    fetchUnreadCount.mockResolvedValue(3);
    const { unmount } = renderWithApp(<NotificationBell />, { auth: member });
    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notifications (3 non lues)' })).toHaveAttribute('href', '/notifications');
    unmount();

    fetchUnreadCount.mockResolvedValue(0);
    renderWithApp(<NotificationBell />, { auth: member });
    expect(await screen.findByRole('link', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('is shown in the header to signed-in users only', async () => {
    const { unmount } = renderWithApp(<AppRoutes />, { auth: member });
    expect(await screen.findByRole('link', { name: 'Notifications' })).toBeInTheDocument();
    unmount();

    renderWithApp(<AppRoutes />);
    expect(screen.queryByRole('link', { name: 'Notifications' })).not.toBeInTheDocument();
  });
});

describe('notifications page', () => {
  const renderPage = () =>
    renderWithApp(
      <Routes>
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/orders/:id" element={<p>ORDER PAGE</p>} />
      </Routes>,
      { route: '/notifications', auth: member }
    );

  it('builds each message in the current language from the type and values', async () => {
    fetchNotifications.mockResolvedValue(
      page([
        notification(),
        notification({ id: 'n2', type: 'demand_contribution', data: { title: 'Olives', event: 'accepted' }, link: undefined, read: true }),
        notification({ id: 'n3', type: 'resource_approved', data: { title: 'Guide irrigation' }, link: undefined }),
        notification({ id: 'n4', type: 'something_new', data: {}, link: undefined }),
      ])
    );
    renderPage();

    expect(await screen.findByText('Commande ORD-2026-ABC234 : Acceptée.')).toBeInTheDocument();
    expect(screen.getByText('Vente groupée « Olives » : offre acceptée.')).toBeInTheDocument();
    expect(screen.getByText('Votre ressource « Guide irrigation » a été publiée.')).toBeInTheDocument();
    expect(screen.getByText('Nouvelle notification.')).toBeInTheDocument();
  });

  it('opening a notification marks it as read and goes to its page', async () => {
    const user = userEvent.setup();
    fetchNotifications.mockResolvedValue(page([notification()]));
    markNotificationRead.mockResolvedValue();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Ouvrir' }));
    expect(markNotificationRead).toHaveBeenCalledWith('n1');
    expect(await screen.findByText('ORDER PAGE')).toBeInTheDocument();
  });

  it('marks everything as read at once', async () => {
    const user = userEvent.setup();
    fetchNotifications.mockResolvedValue(page([notification(), notification({ id: 'n2' })]));
    markAllNotificationsRead.mockResolvedValue();
    renderPage();

    await screen.findAllByText(/Non lue/);
    await user.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }));
    expect(markAllNotificationsRead).toHaveBeenCalled();
    expect(screen.queryByText(/Non lue(?!s)/)).not.toBeInTheDocument();    expect(screen.getByRole('button', { name: 'Tout marquer comme lu' })).toBeDisabled();
  });

  it('the unread filter sends the right query, and an empty list shows a message', async () => {
    const user = userEvent.setup();
    fetchNotifications.mockResolvedValue(page([]));
    renderPage();

    expect(await screen.findByText('Aucune notification.')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Non lues seulement'));
    expect(fetchNotifications).toHaveBeenLastCalledWith(expect.objectContaining({ unread: 'true', page: 1 }));
  });
});