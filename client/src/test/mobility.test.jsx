import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import QRCode from 'qrcode';
import { Route, Routes } from 'react-router-dom';
import LocationViewPage from '../features/mobility/LocationViewPage.jsx';
import RequestPage from '../features/mobility/RequestPage.jsx';
import SafetyPage from '../features/mobility/SafetyPage.jsx';
import TripFormPage from '../features/mobility/TripFormPage.jsx';
import TripPage from '../features/mobility/TripPage.jsx';
import {
  addContact,
  createTrip,
  createTripRequest,
  fetchContacts,
  fetchShares,
  fetchSos,
  fetchTrip,
  fetchTripRequest,
  fetchTripRequests,
  requestAction,
  sendSos,
  tripAction,
  viewShare,
} from '../services/mobility.js';
import { apiError, renderWithApp, userWithRole } from './render.js';

vi.mock('../services/mobility.js');
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AAAA') } }));

const member = { status: 'authenticated', user: userWithRole('member') };
const transporter = { status: 'authenticated', user: userWithRole('transporter') };
const FUTURE = '2099-01-10T07:00:00.000Z';

const trip = (overrides = {}) => ({
  id: 't1',
  origin: { governorate: 'sfax' },
  destination: { governorate: 'tunis' },
  departureAt: FUTURE,
  seatsTotal: 3,
  seatsAvailable: 2,
  pricePerSeatMillimes: 20000,
  cargoCapacityKg: 0,
  womenOnly: false,
  status: 'scheduled',
  isMine: false,
  transporter: { id: '9', username: 'karim.transport' },
  ...overrides,
});

const request = (overrides = {}) => ({
  id: 'r1',
  tripId: 't1',
  kind: 'passenger',
  seats: 1,
  status: 'pending',
  myRole: 'requester',
  trip: { id: 't1', origin: { governorate: 'sfax' }, destination: { governorate: 'tunis' }, departureAt: FUTURE, status: 'scheduled' },
  counterpart: { id: '9', username: 'karim.transport' },
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  fetchContacts.mockResolvedValue([]);
  fetchShares.mockResolvedValue([]);
  fetchSos.mockResolvedValue([]);
});

describe('trip page', () => {
  const renderTrip = (auth) =>
    renderWithApp(
      <Routes>
        <Route path="/trips/:id" element={<TripPage />} />
        <Route path="/trip-requests/:id" element={<p>REQUEST PAGE</p>} />
      </Routes>,
      { route: '/trips/t1', auth }
    );

  it('a member sends a seat request and is taken to it', async () => {
    const user = userEvent.setup();
    fetchTrip.mockResolvedValue(trip());
    createTripRequest.mockResolvedValue({ id: 'r9' });
    renderTrip(member);

    await user.clear(await screen.findByLabelText('Nombre de places souhaitées'));
    await user.type(screen.getByLabelText('Nombre de places souhaitées'), '2');
    await user.click(screen.getByRole('button', { name: 'Envoyer la demande' }));

    expect(createTripRequest).toHaveBeenCalledWith('t1', { kind: 'passenger', seats: 2 });
    expect(await screen.findByText('REQUEST PAGE')).toBeInTheDocument();
  });

  it('shows no request form on a closed trip or to the trip’s own transporter', async () => {
    fetchTrip.mockResolvedValue(trip({ status: 'cancelled' }));
    const { unmount } = renderTrip(member);
    expect(await screen.findByText(/n’est plus ouvert/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer la demande' })).not.toBeInTheDocument();
    unmount();

    fetchTrip.mockResolvedValue(trip({ isMine: true }));
    fetchTripRequests.mockResolvedValue({ items: [], pagination: { page: 1, limit: 50, total: 0, pages: 0 } });
    renderTrip(transporter);
    expect(await screen.findByRole('heading', { name: 'Demandes reçues' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer la demande' })).not.toBeInTheDocument();
  });

  it('the trip’s transporter can start it, and cancelling asks for confirmation first', async () => {
    const user = userEvent.setup();
    fetchTrip.mockResolvedValue(trip({ isMine: true }));
    fetchTripRequests.mockResolvedValue({ items: [], pagination: { page: 1, limit: 50, total: 0, pages: 0 } });
    tripAction.mockResolvedValue(trip({ isMine: true, status: 'in_progress' }));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderTrip(transporter);

    await user.click(await screen.findByRole('button', { name: 'Annuler le trajet' }));
    expect(tripAction).not.toHaveBeenCalled();
    confirm.mockRestore();

    await user.click(screen.getByRole('button', { name: 'Démarrer le trajet' }));
    expect(tripAction).toHaveBeenCalledWith('t1', 'start', undefined);
    expect(await screen.findByRole('button', { name: 'Terminer le trajet' })).toBeInTheDocument();
  });
});

describe('request page', () => {
  const renderRequest = (auth) =>
    renderWithApp(
      <Routes>
        <Route path="/trip-requests/:id" element={<RequestPage />} />
      </Routes>,
      { route: '/trip-requests/r1', auth }
    );

  it('the transporter can accept or refuse a pending request, the passenger only cancel it', async () => {
    const user = userEvent.setup();
    fetchTripRequest.mockResolvedValue(request({ myRole: 'transporter' }));
    requestAction.mockResolvedValue(request({ myRole: 'transporter', status: 'accepted' }));
    const { unmount } = renderRequest(transporter);

    expect(await screen.findByRole('button', { name: 'Refuser' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Accepter' }));
    expect(requestAction).toHaveBeenCalledWith('r1', 'accept');
    unmount();

    fetchTripRequest.mockResolvedValue(request());
    renderRequest(member);
    expect(await screen.findByRole('button', { name: 'Annuler la demande' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
    expect(screen.queryByText(/\+216/)).not.toBeInTheDocument();
  });

  it('after acceptance: phone, plate and QR appear, and the person confirms for themselves', async () => {
    const user = userEvent.setup();
    const accepted = request({
      status: 'accepted',
      counterpart: { id: '9', username: 'karim.transport', phone: '+21620000007' },
      vehicle: { type: 'truck', model: 'Camion 3,5 t', plateNumber: '123 TUN 4567' },
      confirmation: { mine: false, other: true, confirmed: false },
    });
    fetchTripRequest.mockResolvedValue(accepted);
    requestAction.mockResolvedValue({ ...accepted, confirmation: { mine: true, other: true, confirmed: true } });
    renderRequest(member);

    expect(await screen.findByRole('link', { name: '+21620000007' })).toBeInTheDocument();
    expect(screen.getByText('123 TUN 4567')).toBeInTheDocument();
    expect(QRCode.toDataURL).toHaveBeenCalledWith(expect.stringContaining('/trip-requests/r1'), expect.anything());
    expect(screen.getByText(/ne prouve rien tout seul/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirmer la prise en charge' }));
    expect(requestAction).toHaveBeenCalledWith('r1', 'confirm');
    expect(await screen.findByText(/confirmée par les deux/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmer la prise en charge' })).not.toBeInTheDocument();
  });

  it('translates the server’s refusal of an early confirmation', async () => {
    const user = userEvent.setup();
    fetchTripRequest.mockResolvedValue(
      request({ status: 'accepted', confirmation: { mine: false, other: false, confirmed: false } })
    );
    requestAction.mockRejectedValue(apiError('TOO_EARLY'));
    renderRequest(member);

    await user.click(await screen.findByRole('button', { name: 'Confirmer la prise en charge' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/3 heures avant le départ/);
  });

  it('offers a rating only when the API says it is allowed', async () => {
    fetchTripRequest.mockResolvedValue(request({ status: 'accepted', canRate: true, trip: { ...request().trip, status: 'completed' } }));
    renderRequest(member);
    expect(await screen.findByRole('heading', { name: 'Noter cette personne' })).toBeInTheDocument();
  });
});

describe('safety page', () => {
  const renderSafety = () =>
    renderWithApp(
      <Routes>
        <Route path="/safety" element={<SafetyPage />} />
      </Routes>,
      { route: '/safety', auth: member }
    );

  const setGeolocation = (value) =>
    Object.defineProperty(navigator, 'geolocation', { value, configurable: true });

  const alertWith = (contacts) => ({ id: 'a1', status: 'active', createdAt: '2026-12-01T10:00:00.000Z', locationShared: false, contacts });

  it('states what the SOS does not do, and does nothing until the user confirms', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderSafety();

    expect(await screen.findByText(/ne prévient pas les secours/)).toBeInTheDocument();
    expect(screen.getByText(/197/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Envoyer une alerte SOS' }));
    expect(sendSos).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('reports honestly when no SMS could be sent', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    sendSos.mockResolvedValue(alertWith({ total: 2, sent: 0, queued: 0, failed: 0, notConfigured: 2 }));
    renderSafety();

    await user.click(await screen.findByRole('button', { name: 'Envoyer une alerte SOS' }));

    expect(sendSos).toHaveBeenCalledWith({});
    expect(await screen.findByText(/non envoyés \(SMS non configuré\) : 2/)).toBeInTheDocument();
    expect(screen.getByText(/aucun SMS n’a été envoyé/)).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('tells the user when nobody was notified because there are no contacts', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    sendSos.mockResolvedValue(alertWith({ total: 0, sent: 0, queued: 0, failed: 0, notConfigured: 0 }));
    renderSafety();

    await user.click(await screen.findByRole('button', { name: 'Envoyer une alerte SOS' }));
    expect(await screen.findByText(/personne n’a été prévenu/)).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('attaches the position only when the box is ticked, and says so if it cannot be obtained', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    sendSos.mockResolvedValue(alertWith({ total: 1, sent: 1, queued: 0, failed: 0, notConfigured: 0 }));
    setGeolocation({
      getCurrentPosition: (ok) => ok({ coords: { latitude: 35.8, longitude: 10.6, accuracy: 30.4 } }),
    });
    const { unmount } = renderSafety();

    await user.click(await screen.findByLabelText('Joindre ma position à cette alerte'));
    await user.click(screen.getByRole('button', { name: 'Envoyer une alerte SOS' }));
    expect(sendSos).toHaveBeenCalledWith({ location: { lat: 35.8, lng: 10.6, accuracyM: 30 } });
    unmount();

    sendSos.mockClear();
    setGeolocation({ getCurrentPosition: (ok, fail) => fail(new Error('denied')) });
    renderSafety();
    await user.click(await screen.findByLabelText('Joindre ma position à cette alerte'));
    await user.click(screen.getByRole('button', { name: 'Envoyer une alerte SOS' }));
    expect(sendSos).toHaveBeenCalledWith({});
    expect(await screen.findByText(/sans position/)).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('adds a trusted contact, and hides the form once there are three', async () => {
    const user = userEvent.setup();
    addContact.mockResolvedValue({ id: 'c1', name: 'Maman', phone: '+21620111222', relationship: 'family' });
    renderSafety();

    await user.type(await screen.findByLabelText('Nom'), 'Maman');
    await user.type(screen.getByLabelText('Téléphone'), '20111222');
    await user.click(screen.getByRole('button', { name: 'Ajouter le contact' }));

    expect(addContact).toHaveBeenCalledWith({ name: 'Maman', phone: '20111222' });
    expect(await screen.findByText('+21620111222')).toBeInTheDocument();
  });

  it('shows no form when there are already three contacts', async () => {
    fetchContacts.mockResolvedValue([1, 2, 3].map((n) => ({ id: `c${n}`, name: `Proche ${n}`, phone: `+2162000000${n}` })));
    renderSafety();
    await screen.findByText('Proche 1');
    expect(screen.queryByRole('button', { name: 'Ajouter le contact' })).not.toBeInTheDocument();
  });
});

describe('location link page (public)', () => {
  const renderLink = () =>
    renderWithApp(
      <Routes>
        <Route path="/location/:token" element={<LocationViewPage />} />
      </Routes>,
      { route: `/location/${'A'.repeat(43)}` }
    );

  const share = (location) => ({
    sharedBy: 'salma.sfax',
    trip: { origin: 'sfax', destination: 'tunis', departureAt: FUTURE },
    expiresAt: FUTURE,
    location,
  });

  it('shows who shared, and a map link only when a position was received', async () => {
    viewShare.mockResolvedValue(share({ lat: 36.8, lng: 10.18, accuracyM: 25, recordedAt: '2026-12-01T10:00:00.000Z' }));
    const { unmount } = renderLink();
    expect(await screen.findByText(/salma.sfax/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir sur la carte' })).toHaveAttribute('href', expect.stringContaining('mlat=36.8'));
    unmount();

    viewShare.mockResolvedValue(share(null));
    renderLink();
    expect(await screen.findByText(/Aucune position reçue/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Voir sur la carte' })).not.toBeInTheDocument();
  });

  it('shows a clear message when the link no longer works', async () => {
    viewShare.mockRejectedValue(apiError('NOT_FOUND'));
    renderLink();
    expect(await screen.findByRole('alert')).toHaveTextContent(/n’existe pas ou n’est plus valable/);
  });
});

describe('trip form', () => {
  const renderForm = () =>
    renderWithApp(
      <Routes>
        <Route path="/trips/new" element={<TripFormPage />} />
        <Route path="/trips/:id" element={<p>TRIP PAGE</p>} />
      </Routes>,
      { route: '/trips/new', auth: transporter }
    );

  async function fillRoute(user, date) {
    await user.selectOptions(screen.getByLabelText('Gouvernorat de départ'), 'sfax');
    await user.selectOptions(screen.getByLabelText(/Gouvernorat d.arrivée/), 'tunis');
    fireEvent.change(screen.getByLabelText('Date de départ'), { target: { value: date } });
  }

  it('refuses a trip without seats or cargo, without calling the server', async () => {
    const user = userEvent.setup();
    renderForm();
    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

    await fillRoute(user, date);
    await user.click(screen.getByRole('button', { name: 'Publier' }));

    expect(screen.getByText('Indiquez des places ou une charge.')).toBeInTheDocument();
    expect(createTrip).not.toHaveBeenCalled();
  });

  it('publishes a trip with the expected shape', async () => {
    const user = userEvent.setup();
    createTrip.mockResolvedValue({ id: 't9' });
    renderForm();
    const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

    await fillRoute(user, date);
    await user.clear(screen.getByLabelText('Nombre de places'));
    await user.type(screen.getByLabelText('Nombre de places'), '3');
    await user.type(screen.getByLabelText(/Prix par place/), '20');
    await user.click(screen.getByRole('button', { name: 'Publier' }));

    expect(createTrip).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: { governorate: 'sfax', locality: '' },
        destination: { governorate: 'tunis', locality: '' },
        departureDate: date,
        departureTime: '08:00',
        seatsTotal: 3,
        pricePerSeatMillimes: 20000,
        womenOnly: false,
      })
    );
    expect(await screen.findByText('TRIP PAGE')).toBeInTheDocument();
  });
});