import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { fetchBatches } from '../../services/batches.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';

export default function BatchesPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchBatches({ page, limit: 10 })
      .then((data) => {
        if (active) setState({ loading: false, data, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, data: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [page]);

  const items = state.data?.items ?? [];

  return (
    <section>
      <div className="row">
        <h1>{t('batches.title')}</h1>
        <Link to="/batches/new" className="btn">
          {t('batches.new')}
        </Link>
      </div>
      <p className="muted">{t('batches.intro')}</p>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('batches.empty')}</p>}

      <ul className="list">
        {items.map((batch) => (
          <li key={batch.id}>
            <Link to={`/batches/${batch.id}`} className="card" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
              <div className="row">
                <strong>{batch.productName}</strong>
                <StatusBadge kind="batch" status={batch.status} />
              </div>
              <p className="hint">
                <span dir="ltr">{t('batches.code', { code: batch.code })}</span> ·{' '}
                {t('batches.harvestedOn', { date: formatDate(batch.harvestDate, lang) })}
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
          onChange={(next) => {
            setState((current) => ({ ...current, loading: true }));
            setPage(next);
          }}
        />
      )}
    </section>
  );
}