import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { fetchMyProducts, removeProduct, updateProduct } from '../../services/products.js';
import { errorCode } from '../../utils/errors.js';
import { formatMoney } from '../../utils/format.js';

export default function MyProductsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    let active = true;
    fetchMyProducts({ page, limit: 20 })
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

  const setItems = (change) =>
    setState((current) => ({ ...current, data: { ...current.data, items: change(current.data.items) } }));

  async function toggle(product) {
    setActionError(null);
    try {
      const updated = await updateProduct(product.id, { status: product.status === 'active' ? 'paused' : 'active' });
      setItems((items) => items.map((item) => (item.id === updated.id ? updated : item)));
    } catch (error) {
      setActionError(errorCode(error));
    }
  }

  async function remove(product) {
    if (!window.confirm(t('myProducts.confirmRemove'))) return;
    setActionError(null);
    try {
      await removeProduct(product.id);
      setItems((items) => items.filter((item) => item.id !== product.id));
    } catch (error) {
      setActionError(errorCode(error));
    }
  }

  function changePage(next) {
    setState((current) => ({ ...current, loading: true }));
    setPage(next);
  }

  const items = state.data?.items ?? [];

  return (
    <section>
      <div className="row">
        <h1>{t('myProducts.title')}</h1>
        <Link to="/my-products/new" className="btn">
          {t('myProducts.new')}
        </Link>
      </div>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {actionError && <Alert type="error">{t(`errors.${actionError}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('myProducts.empty')}</p>}

      <ul className="list">
        {items.map((product) => (
          <li key={product.id} className="card">
            <div className="row">
              <strong>{product.title}</strong>
              <StatusBadge kind="product" status={product.status} />
            </div>
            <p>
              {formatMoney(product.priceMillimes, lang)} / {t(`units.${product.unit}`)} ·{' '}
              {t('myProducts.stock', { quantity: product.quantityAvailable, unit: t(`units.${product.unit}`) })}
            </p>
            <div className="actions">
              <Link to={`/my-products/${product.id}/edit`} className="btn btn-secondary">
                {t('myProducts.edit')}
              </Link>
              {(product.status === 'active' || product.status === 'paused') && (
                <button type="button" className="btn btn-secondary" onClick={() => toggle(product)}>
                  {product.status === 'active' ? t('myProducts.pause') : t('myProducts.activate')}
                </button>
              )}
              <button type="button" className="btn-link" onClick={() => remove(product)}>
                {t('myProducts.remove')}
              </button>
            </div>
          </li>
        ))}
      </ul>

      {state.data && items.length > 0 && (
        <Pagination
          page={state.data.pagination.page}
          pages={state.data.pagination.pages}
          total={state.data.pagination.total}
          onChange={changePage}
        />
      )}
    </section>
  );
}