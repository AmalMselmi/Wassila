import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import { fetchAuditLogs } from '../../services/admin.js';
import { errorCode } from '../../utils/errors.js';

const OUTCOMES = ['success', 'failure', 'denied'];

export default function AdminPage() {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState({ page: 1, outcome: '' });
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchAuditLogs({ page: query.page, outcome: query.outcome || undefined })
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

  function updateQuery(next) {
    setState((current) => ({ ...current, loading: true }));
    setQuery(next);
  }

  const formatDate = new Intl.DateTimeFormat(`${i18n.resolvedLanguage}-TN`, {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  const pagination = state.data?.pagination;
  const pages = Math.max(pagination?.pages ?? 1, 1);

  return (
    <section>
      <h1>{t('admin.title')}</h1>
      <p className="muted">{t('admin.intro')}</p>

      <h2>{t('admin.auditTitle')}</h2>

      <div className="toolbar">
        <label htmlFor="outcome">{t('admin.outcomeFilter')}</label>
        <select
          id="outcome"
          value={query.outcome}
          onChange={(event) => updateQuery({ page: 1, outcome: event.target.value })}
        >
          <option value="">{t('admin.outcomeAll')}</option>
          {OUTCOMES.map((outcome) => (
            <option key={outcome} value={outcome}>
              {t(`outcomes.${outcome}`)}
            </option>
          ))}
        </select>
      </div>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}

      {state.data && state.data.items.length === 0 && <p className="muted">{t('admin.empty')}</p>}

      {state.data && state.data.items.length > 0 && (
        <>
          <div className={state.loading ? 'table-wrap is-loading' : 'table-wrap'}>
            <table className="table">
              <caption>{t('admin.auditTitle')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('admin.columns.date')}</th>
                  <th scope="col">{t('admin.columns.action')}</th>
                  <th scope="col">{t('admin.columns.outcome')}</th>
                  <th scope="col">{t('admin.columns.role')}</th>
                  <th scope="col">{t('admin.columns.target')}</th>
                </tr>
              </thead>
              <tbody>
                {state.data.items.map((entry) => (
                  <tr key={entry.id}>
                    <td>{formatDate.format(new Date(entry.createdAt))}</td>
                    <td dir="ltr">{entry.action}</td>
                    <td>
                      <span className={`badge badge-${entry.outcome}`}>{t(`outcomes.${entry.outcome}`)}</span>
                    </td>
                    <td>{entry.actorRole ? t(`roles.${entry.actorRole}`) : '—'}</td>
                    <td dir="ltr">{entry.targetType ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={query.page <= 1}
              onClick={() => updateQuery({ ...query, page: query.page - 1 })}
            >
              {t('admin.previous')}
            </button>
            <span>
              {t('admin.page', { page: pagination.page, pages })} · {t('admin.total', { total: pagination.total })}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={query.page >= pages}
              onClick={() => updateQuery({ ...query, page: query.page + 1 })}
            >
              {t('admin.next')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}