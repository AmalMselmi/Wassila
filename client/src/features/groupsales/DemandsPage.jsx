import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { fetchDemands } from '../../services/demands.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';

export default function DemandsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [query, setQuery] = useState({ scope: 'open', page: 1 });
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchDemands({ ...query, limit: 10 })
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
        <h1>{t('groupSales.title')}</h1>
        <Link to="/group-sales/new" className="btn">
          {t('groupSales.new')}
        </Link>
      </div>
      <p className="muted">{t('groupSales.intro')}</p>

      <div className="tabs" role="group">
        {['open', 'mine'].map((scope) => (
          <button
            key={scope}
            type="button"
            className={query.scope === scope ? 'btn' : 'btn btn-secondary'}
            aria-pressed={query.scope === scope}
            onClick={() => update({ scope, page: 1 })}
          >
            {t(`groupSales.${scope}`)}
          </button>
        ))}
      </div>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('groupSales.empty')}</p>}

      <ul className="list">
        {items.map((demand) => (
          <li key={demand.id}>
            <Link
              to={`/group-sales/${demand.id}`}
              className="card"
              style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}
            >
              <div className="row">
                <strong>{demand.title}</strong>
                <StatusBadge kind="demand" status={demand.status} />
              </div>
              <p>
                {demand.productName} · {t(`governorates.${demand.governorate}`)} ·{' '}
                {t('groupSales.neededBy', { date: formatDate(demand.neededBy, lang) })}
              </p>
              <progress max={demand.quantityNeeded.amount} value={demand.quantityCommitted} />
              <p className="hint">
                {t('groupSales.progress', {
                  committed: demand.quantityCommitted,
                  needed: demand.quantityNeeded.amount,
                  unit: t(`units.${demand.quantityNeeded.unit}`),
                })}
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