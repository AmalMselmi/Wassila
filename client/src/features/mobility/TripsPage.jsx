import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { fetchTrips } from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate, formatMoney } from '../../utils/format.js';
import { GOVERNORATES } from '../../utils/governorates.js';
import { routeLabel } from './labels.js';

export default function TripsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const { user } = useAuth();
  const isTransporter = user.role === 'transporter';

  const [query, setQuery] = useState({ scope: 'open', origin: '', destination: '', kind: '', page: 1 });
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchTrips({ ...query, limit: 10 })
      .then((data) => {
        if (active) setState({ loading: false, data, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, data: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [query]);

  function update(changes) {
    setState((current) => ({ ...current, loading: true }));
    setQuery((current) => ({ ...current, page: 1, ...changes }));
  }
  const select = (event) => update({ [event.target.id]: event.target.value });
  const items = state.data?.items ?? [];

  return (
    <section>
      <div className="row">
        <h1>{t('trips.title')}</h1>
        {isTransporter && (
          <Link to="/trips/new" className="btn">
            {t('trips.new')}
          </Link>
        )}
      </div>
      <p className="muted">{t('trips.intro')}</p>

      {isTransporter && (
        <div className="tabs" role="group">
          {['open', 'mine'].map((scope) => (
            <button
              key={scope}
              type="button"
              className={query.scope === scope ? 'btn' : 'btn btn-secondary'}
              aria-pressed={query.scope === scope}
              onClick={() => update({ scope })}
            >
              {t(`trips.${scope}`)}
            </button>
          ))}
        </div>
      )}

      <div className="filters">
        <FormField id="origin" as="select" label={t('trips.from')} value={query.origin} onChange={select}>
          <option value="">{t('trips.allKinds')}</option>
          {GOVERNORATES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`governorates.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="destination" as="select" label={t('trips.to')} value={query.destination} onChange={select}>
          <option value="">{t('trips.allKinds')}</option>
          {GOVERNORATES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`governorates.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="kind" as="select" label={t('trips.kind')} value={query.kind} onChange={select}>
          <option value="">{t('trips.allKinds')}</option>
          <option value="passenger">{t('trips.passenger')}</option>
          <option value="cargo">{t('trips.cargo')}</option>
        </FormField>
      </div>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('trips.empty')}</p>}

      <ul className="list">
        {items.map((trip) => (
          <li key={trip.id}>
            <Link to={`/trips/${trip.id}`} className="card" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
              <div className="row">
                <strong>{routeLabel(t, trip)}</strong>
                <StatusBadge kind="trip" status={trip.status} />
              </div>
              <p>
                {formatDate(trip.departureAt, lang, { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
                {trip.transporter.displayName ?? trip.transporter.username}
                {trip.womenOnly && <span className="badge badge-info">{t('trips.womenOnly')}</span>}
              </p>
              <p className="hint">
                {trip.seatsTotal > 0 && t('trips.seats', { seats: trip.seatsAvailable })}
                {trip.seatsTotal > 0 && trip.pricePerSeatMillimes != null && ` · ${t('trips.pricePerSeat', { price: formatMoney(trip.pricePerSeatMillimes, lang) })}`}
                {trip.cargoCapacityKg > 0 && ` · ${t('trips.cargoLeft', { kg: trip.cargoAvailableKg })}`}
              </p>
            </Link>
          </li>
        ))}
      </ul>

      {state.data && items.length > 0 && (
        <Pagination
          page={state.data.pagination.page}
          pages={state.data.pagination.pages}
          total={state.data.pagination.total}
          onChange={(page) => {
            setState((current) => ({ ...current, loading: true }));
            setQuery((current) => ({ ...current, page }));
          }}
        />
      )}
    </section>
  );
}