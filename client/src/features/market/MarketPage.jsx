import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import ProductImage from '../../components/common/ProductImage.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { fetchProducts } from '../../services/products.js';
import { CATEGORIES } from '../../utils/catalog.js';
import { errorCode } from '../../utils/errors.js';
import { formatMoney } from '../../utils/format.js';
import { GOVERNORATES } from '../../utils/governorates.js';

export default function MarketPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [filters, setFilters] = useState({ q: '', category: '', governorate: '', sort: 'newest', page: 1 });
  const [draftQ, setDraftQ] = useState('');
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchProducts({ ...filters, limit: 12 })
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

  function handleSearch(event) {
    event.preventDefault();
    const text = draftQ.trim();
    update({ q: text.length >= 2 ? text : '' }); // the server needs at least 2 characters
  }

  function changePage(page) {
    setState((current) => ({ ...current, loading: true }));
    setFilters((current) => ({ ...current, page }));
  }

  const select = (event) => update({ [event.target.id]: event.target.value });
  const items = state.data?.items ?? [];

  return (
    <section>
      <h1>{t('market.title')}</h1>

      <form onSubmit={handleSearch} className="row" role="search">
        <FormField
          id="q"
          label={t('market.searchLabel')}
          type="search"
          value={draftQ}
          onChange={(event) => setDraftQ(event.target.value)}
        />
        <button type="submit" className="btn">
          {t('market.search')}
        </button>
      </form>

      <div className="filters">
        <FormField id="category" as="select" label={t('market.category')} value={filters.category} onChange={select}>
          <option value="">{t('market.allCategories')}</option>
          {CATEGORIES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`categories.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField
          id="governorate"
          as="select"
          label={t('market.governorate')}
          value={filters.governorate}
          onChange={select}
        >
          <option value="">{t('market.allGovernorates')}</option>
          {GOVERNORATES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`governorates.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="sort" as="select" label={t('market.sort')} value={filters.sort} onChange={select}>
          {['newest', 'price_asc', 'price_desc'].map((sort) => (
            <option key={sort} value={sort}>
              {t(`market.sorts.${sort}`)}
            </option>
          ))}
        </FormField>
      </div>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('market.empty')}</p>}

      {items.length > 0 && (
        <>
          <ul className="grid">
            {items.map((product) => (
              <li key={product.id}>
                <Link to={`/market/${product.id}`} className="product-card">
                  <ProductImage product={product} thumb />
                  <div className="body">
                    <h3>{product.title}</h3>
                    <p className="price">
                      {t('product.perUnit', {
                        price: formatMoney(product.priceMillimes, lang),
                        unit: t(`units.${product.unit}`),
                      })}
                    </p>
                    <p className="hint">
                      {product.seller?.username} · {t(`governorates.${product.governorate}`)}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            page={state.data.pagination.page}
            pages={state.data.pagination.pages}
            total={state.data.pagination.total}
            onChange={changePage}
          />
        </>
      )}
    </section>
  );
}