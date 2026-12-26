import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { fetchMyResources, fetchResources } from '../../services/resources.js';
import { errorCode } from '../../utils/errors.js';
import { RESOURCE_CATEGORIES } from './categories.js';

export default function ResourcesPage() {
  const { t } = useTranslation();
  const [query, setQuery] = useState({ tab: 'library', q: '', category: '', language: '', page: 1 });
  const [draftQ, setDraftQ] = useState('');
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    const { tab, ...params } = query;
    (tab === 'mine' ? fetchMyResources({ page: params.page, limit: 10 }) : fetchResources({ ...params, limit: 10 }))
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
        <h1>{t('resources.title')}</h1>
        <Link to="/resources/new" className="btn">
          {t('resources.new')}
        </Link>
      </div>
      <p className="muted">{t('resources.intro')}</p>

      <div className="tabs" role="group">
        {['library', 'mine'].map((tab) => (
          <button key={tab} type="button" className={query.tab === tab ? 'btn' : 'btn btn-secondary'} aria-pressed={query.tab === tab} onClick={() => update({ tab })}>
            {t(`resources.${tab}`)}
          </button>
        ))}
      </div>

      {query.tab === 'library' && (
        <>
          <form
            className="row"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              const text = draftQ.trim();
              update({ q: text.length >= 2 ? text : '' });
            }}
          >
            <FormField id="q" label={t('resources.searchLabel')} type="search" value={draftQ} onChange={(event) => setDraftQ(event.target.value)} />
            <button type="submit" className="btn">
              {t('resources.searchLabel')}
            </button>
          </form>
          <div className="filters">
            <FormField id="category" as="select" label={t('resources.category')} value={query.category} onChange={select}>
              <option value="">{t('resources.all')}</option>
              {RESOURCE_CATEGORIES.map((slug) => (
                <option key={slug} value={slug}>
                  {t(`resourceCategories.${slug}`)}
                </option>
              ))}
            </FormField>
            <FormField id="language" as="select" label={t('resources.language')} value={query.language} onChange={select}>
              <option value="">{t('resources.all')}</option>
              {['fr', 'ar', 'en'].map((code) => (
                <option key={code} value={code}>
                  {t(`languages.${code}`)}
                </option>
              ))}
            </FormField>
          </div>
        </>
      )}

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('resources.empty')}</p>}

      <ul className="list">
        {items.map((resource) => (
          <li key={resource.id} className="card">
            <div className="row">
              <Link to={`/resources/${resource.id}`}>
                <strong>{resource.title}</strong>
              </Link>
              {resource.status && <StatusBadge kind="resource" status={resource.status} />}
            </div>
            <p className="hint">
              {t(`resourceCategories.${resource.category}`)} · {t(`languages.${resource.language}`)}
            </p>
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