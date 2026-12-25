import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { fetchTripRequests } from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import { requestSummary, routeLabel } from './labels.js';

export default function RequestsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const { user } = useAuth();
  const [query, setQuery] = useState({ as: 'requester', page: 1 });
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchTripRequests({ ...query, limit: 10 })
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

  function update(next) {
    setState((current) => ({ ...current, loading: true }));
    setQuery(next);
  }

  const items = state.data?.items ?? [];

  return (
    <section>
      <h1>{t('requests.title')}</h1>

      {user.role === 'transporter' && (
        <div className="tabs" role="group">
          {[
            ['requester', 'requests.asRequester'],
            ['transporter', 'requests.asTransporter'],
          ].map(([as, label]) => (
            <button
              key={as}
              type="button"
              className={query.as === as ? 'btn' : 'btn btn-secondary'}
              aria-pressed={query.as === as}
              onClick={() => update({ as, page: 1 })}
            >
              {t(label)}
            </button>
          ))}
        </div>
      )}

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('requests.empty')}</p>}

      <ul className="list">
        {items.map((request) => (
          <li key={request.id}>
            <Link to={`/trip-requests/${request.id}`} className="card row" style={{ display: 'flex', textDecoration: 'none', color: 'inherit' }}>
              <span>
                <strong>{request.trip ? routeLabel(t, request.trip) : ''}</strong>
                <br />
                {requestSummary(t, request)}
                {request.trip && ` · ${formatDate(request.trip.departureAt, lang, { dateStyle: 'medium', timeStyle: 'short' })}`}
                <br />
                <span className="hint">
                  {t('requests.with', { name: request.counterpart?.displayName ?? request.counterpart?.username })}
                </span>
              </span>
              <StatusBadge kind="request" status={request.status} />
            </Link>
          </li>
        ))}
      </ul>

      {state.data && items.length > 0 && (
        <Pagination
          page={state.data.pagination.page}
          pages={state.data.pagination.pages}
          total={state.data.pagination.total}
          onChange={(page) => update({ ...query, page })}
        />
      )}
    </section>
  );
}