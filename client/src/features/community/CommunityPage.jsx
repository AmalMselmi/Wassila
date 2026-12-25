import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { fetchPosts } from '../../services/community.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';

const CATEGORIES = ['general', 'olive', 'dates', 'fruit-trees', 'vegetables', 'irrigation-soil', 'pests-diseases', 'marketing', 'handicrafts', 'transport', 'questions'];

export default function CommunityPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [filters, setFilters] = useState({ q: '', category: '', sort: 'newest', page: 1 });
  const [draftQ, setDraftQ] = useState('');
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchPosts({ ...filters, limit: 10 })
      .then((data) => {
        if (active) setState({ loading: false, data, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, data: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [filters]);

  function update(changes) {
    setState((current) => ({ ...current, loading: true }));
    setFilters((current) => ({ ...current, page: 1, ...changes }));
  }
  const select = (event) => update({ [event.target.id]: event.target.value });
  const items = state.data?.items ?? [];

  return (
    <section>
      <div className="row">
        <h1>{t('community.title')}</h1>
        <Link to="/community/new" className="btn">
          {t('community.new')}
        </Link>
      </div>
      <p className="muted">{t('community.intro')}</p>

      <form
        className="row"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const text = draftQ.trim();
          update({ q: text.length >= 2 ? text : '' });
        }}
      >
        <FormField id="q" label={t('community.searchLabel')} type="search" value={draftQ} onChange={(event) => setDraftQ(event.target.value)} />
        <button type="submit" className="btn">
          {t('community.search')}
        </button>
      </form>

      <div className="filters">
        <FormField id="category" as="select" label={t('community.category')} value={filters.category} onChange={select}>
          <option value="">{t('community.allCategories')}</option>
          {CATEGORIES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`forumCategories.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="sort" as="select" label={t('community.sort')} value={filters.sort} onChange={select}>
          {['newest', 'popular'].map((sort) => (
            <option key={sort} value={sort}>
              {t(`community.sorts.${sort}`)}
            </option>
          ))}
        </FormField>
      </div>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('community.empty')}</p>}

      <ul className="list">
        {items.map((post) => (
          <li key={post.id} className="card">
            <Link to={`/community/${post.id}`}>
              <strong>{post.title}</strong>
            </Link>
            <p className="hint">
              {post.author?.displayName ?? post.author?.username} · {t(`forumCategories.${post.category}`)} · {formatDate(post.createdAt, lang)}
            </p>
            {/* Plain text, displayed as text (React escapes it). */}
            <p className="preserve">
              {post.body}
              {post.truncated && '…'}
            </p>
            <p className="hint">
              {t('community.likes', { total: post.likeCount })} · {t('community.comments', { total: post.commentCount })}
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
            setFilters((current) => ({ ...current, page }));
          }}
        />
      )}
    </section>
  );
}