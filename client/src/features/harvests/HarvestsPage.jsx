import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { fetchHarvests } from '../../services/harvests.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';

export default function HarvestsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [query, setQuery] = useState({ scope: 'open', transport: false, page: 1 });
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchHarvests({ scope: query.scope, transport: query.transport ? 'true' : '', page: query.page, limit: 10 })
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
      <div className="row">
        <h1>{t('harvests.title')}</h1>
        <Link to="/harvests/new" className="btn">
          {t('harvests.new')}
        </Link>
      </div>
      <p className="muted">{t('harvests.intro')}</p>

      <div className="tabs" role="group">
        {['open', 'mine', 'joined'].map((scope) => (
          <button
            key={scope}
            type="button"
            className={query.scope === scope ? 'btn' : 'btn btn-secondary'}
            aria-pressed={query.scope === scope}
            onClick={() => update({ ...query, scope, page: 1 })}
          >
            {t(`harvests.${scope}`)}
          </button>
        ))}
      </div>

      <label className="checkbox">
        <input
          type="checkbox"
          checked={query.transport}
          onChange={(event) => update({ ...query, transport: event.target.checked, page: 1 })}
        />
        <span>{t('harvests.transportOnly')}</span>
      </label>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('harvests.empty')}</p>}

      <ul className="list">
        {items.map((harvest) => (
          <li key={harvest.id}>
            <Link to={`/harvests/${harvest.id}`} className="card" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
              <div className="row">
                <strong>{harvest.title}</strong>
                <StatusBadge kind="harvest" status={harvest.status} />
              </div>
              <p>
                {harvest.crop} · {t(`governorates.${harvest.governorate}`)} ·{' '}
                {formatDate(harvest.startsAt, lang, { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
              <p className="hint">
                {t('harvests.spots', { spots: harvest.spotsLeft })}
                {harvest.transportNeeded && ` · ${t('harvests.transportNeeded')}`}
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
          onChange={(page) => update({ ...query, page })}
        />
      )}
    </section>
  );
}