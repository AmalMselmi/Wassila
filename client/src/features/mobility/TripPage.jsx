import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { createTripRequest, fetchTrip, fetchTripRequests, tripAction } from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate, formatMoney } from '../../utils/format.js';
import LocationSharePanel from './LocationSharePanel.jsx';
import { requestSummary, routeLabel } from './labels.js';

export default function TripPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const navigate = useNavigate();

  const [state, setState] = useState({ loading: true, trip: null, requests: [], error: null });
  const [form, setForm] = useState({ kind: '', seats: '1', cargoKg: '', cargoDescription: '', pickupLocality: '', message: '' });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const trip = await fetchTrip(id);
        const requests = trip.isMine ? (await fetchTripRequests({ as: 'transporter', trip: id, limit: 50 })).items : [];
        if (active) setState({ loading: false, trip, requests, error: null });
      } catch (error) {
        if (active) setState({ loading: false, trip: null, requests: [], error: errorCode(error) });
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { trip, requests } = state;
  const open = trip.status === 'scheduled';
  const hasSeats = trip.seatsTotal > 0;
  const hasCargo = trip.cargoCapacityKg > 0;
  const kind = form.kind || (hasSeats ? 'passenger' : 'cargo');
  const rating = trip.transporter.rating;

  const change = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

    async function runTripAction(action, body) {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await tripAction(id, action, body);
      setState((current) => ({ ...current, trip: updated }));
    } catch (error) {
      setActionError(errorCode(error));
    } finally {
      setBusy(false);
    }
  }

  function handleCancel() {
    if (window.confirm(t('trips.detail.confirmCancel'))) runTripAction('cancel', reason.trim() ? { reason: reason.trim() } : undefined);
  }

  async function submitRequest(event) {
    event.preventDefault();
    setActionError(null);
    const base = {
      kind,
      ...(form.pickupLocality.trim() && { pickupLocality: form.pickupLocality.trim() }),
      ...(form.message.trim() && { message: form.message.trim() }),
    };
    let body;
    if (kind === 'passenger') {
      const seats = Number(form.seats);
      if (!Number.isInteger(seats) || seats < 1) return setActionError('INVALID_QUANTITY');
      body = { ...base, seats };
    } else {
      const cargoKg = Number(form.cargoKg.replace(',', '.'));
      if (!(cargoKg > 0)) return setActionError('INVALID_QUANTITY');
      body = { ...base, cargoKg, ...(form.cargoDescription.trim() && { cargoDescription: form.cargoDescription.trim() }) };
    }

    setBusy(true);
    try {
      const request = await createTripRequest(id, body);
      navigate(`/trip-requests/${request.id}`);
    } catch (error) {
      setActionError(errorCode(error));
      setBusy(false);
    }
    return undefined;
  }

  return (
    <section className="stack">
      <div className="row">
        <h1>{routeLabel(t, trip)}</h1>
        <StatusBadge kind="trip" status={trip.status} />
      </div>
      {trip.womenOnly && <span className="badge badge-info">{t('trips.womenOnly')}</span>}

      <dl className="details">
        <dt>{t('trips.detail.departure')}</dt>
        <dd>{formatDate(trip.departureAt, lang, { dateStyle: 'full', timeStyle: 'short' })}</dd>
        <dt>{t('trips.detail.transporter')}</dt>
        <dd>
          {trip.transporter.displayName ?? trip.transporter.username}
          {trip.transporter.identityVerified && <span className="badge badge-success">{t('market.verified')}</span>}
          <br />
          <span className="hint">
            {rating?.count ? t('trips.detail.rating', { average: rating.average, total: rating.count }) : t('trips.detail.noRating')}
          </span>
        </dd>
        {trip.vehicleType && (
          <>
            <dt>{t('trips.detail.vehicle')}</dt>
            <dd>
              {t(`vehicleTypes.${trip.vehicleType}`)}
              {trip.vehicleModel && ` · ${trip.vehicleModel}`}
            </dd>
          </>
        )}
        {hasSeats && (
          <>
            <dt>{t('trips.seats', { seats: trip.seatsAvailable })}</dt>
            <dd>{trip.pricePerSeatMillimes != null && t('trips.pricePerSeat', { price: formatMoney(trip.pricePerSeatMillimes, lang) })}</dd>
          </>
        )}
        {hasCargo && (
          <>
            <dt>{t('trips.cargoLeft', { kg: trip.cargoAvailableKg })}</dt>
            <dd>{trip.cargoPricePerKgMillimes != null && t('trips.pricePerKg', { price: formatMoney(trip.cargoPricePerKgMillimes, lang) })}</dd>
          </>
        )}
        {trip.notes && (
          <>
            <dt>{t('trips.detail.notes')}</dt>
            <dd>{trip.notes}</dd>
          </>
        )}
      </dl>

      {actionError && <Alert type="error">{t(`errors.${actionError}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {/* ---------------- a member asking for a seat or cargo space ---------------- */}
      {!trip.isMine && open && (
        <form onSubmit={submitRequest} noValidate className="card">
          <h2>{t('trips.detail.requestTitle')}</h2>
          {hasSeats && hasCargo && (
            <FormField id="kind" as="select" label={t('trips.detail.requestKind')} value={kind} onChange={change}>
              <option value="passenger">{t('trips.passenger')}</option>
              <option value="cargo">{t('trips.cargo')}</option>
            </FormField>
          )}
          {kind === 'passenger' ? (
            <FormField id="seats" label={t('trips.detail.seatsWanted')} type="number" min="1" max="8" dir="ltr" value={form.seats} onChange={change} />
          ) : (
            <>
              <FormField id="cargoKg" label={t('trips.detail.cargoKg')} type="text" inputMode="decimal" dir="ltr" value={form.cargoKg} onChange={change} />
              <FormField id="cargoDescription" label={t('trips.detail.cargoDescription')} type="text" value={form.cargoDescription} onChange={change} />
            </>
          )}
          <FormField id="pickupLocality" label={t('trips.detail.pickup')} type="text" value={form.pickupLocality} onChange={change} />
          <FormField id="message" label={t('trips.detail.message')} type="text" value={form.message} onChange={change} />
          <p className="hint">{t('trips.detail.info')}</p>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? t('trips.detail.sending') : t('trips.detail.send')}
          </button>
        </form>
      )}
      {!trip.isMine && !open && <p className="muted">{t('trips.detail.closed')}</p>}

      {/* ---------------- the trip's transporter ---------------- */}
      {trip.isMine && (
        <div className="stack">
          <p className="hint">{t('trips.detail.yours')}</p>

          {['scheduled', 'in_progress'].includes(trip.status) && (
            <>
              <FormField id="cancelReason" label={t('trips.detail.cancelReason')} type="text" value={reason} onChange={(event) => setReason(event.target.value)} />
              <div className="actions">
                {trip.status === 'scheduled' && (
                  <button type="button" className="btn" disabled={busy} onClick={() => runTripAction('start')}>
                    {t('trips.detail.start')}
                  </button>
                )}
                {trip.status === 'in_progress' && (
                  <button type="button" className="btn" disabled={busy} onClick={() => runTripAction('complete')}>
                    {t('trips.detail.complete')}
                  </button>
                )}
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleCancel}>
                  {t('trips.detail.cancel')}
                </button>
              </div>
              <LocationSharePanel tripId={trip.id} />
            </>
          )}

          <h2>{t('trips.detail.requestsTitle')}</h2>
          {requests.length === 0 && <p className="muted">{t('trips.detail.noRequests')}</p>}
          <ul className="list">
            {requests.map((request) => (
              <li key={request.id}>
                <Link to={`/trip-requests/${request.id}`} className="card row" style={{ display: 'flex', textDecoration: 'none', color: 'inherit' }}>
                  <span>
                    {request.counterpart?.displayName ?? request.counterpart?.username}
                    <br />
                    <span className="hint">{requestSummary(t, request)}</span>
                  </span>
                  <StatusBadge kind="request" status={request.status} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}