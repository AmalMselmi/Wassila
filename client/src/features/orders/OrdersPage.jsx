import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { fetchOrders } from '../../services/orders.js';
import { errorCode } from '../../utils/errors.js';
import { formatMoney } from '../../utils/format.js';

export default function OrdersPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [query, setQuery] = useState({ as: 'buyer', page: 1 });
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchOrders({ ...query, limit: 10 })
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
      <h1>{t('orders.title')}</h1>

      <div className="tabs" role="group">
        {['buyer', 'seller'].map((role) => (
          <button
            key={role}
            type="button"
            className={query.as === role ? 'btn' : 'btn btn-secondary'}
            aria-pressed={query.as === role}
            onClick={() => update({ as: role, page: 1 })}
          >
            {t(role === 'buyer' ? 'orders.asBuyer' : 'orders.asSeller')}
          </button>
        ))}
      </div>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('orders.empty')}</p>}

      <ul className="list">
        {items.map((order) => (
          <li key={order.id}>
            <Link to={`/orders/${order.id}`} className="card row" style={{ display: 'flex', textDecoration: 'none', color: 'inherit' }}>
              <span>
                <strong dir="ltr">{order.code}</strong>
                <br />
                {order.productSnapshot.title} · {order.quantity} {t(`units.${order.productSnapshot.unit}`)} ·{' '}
                {formatMoney(order.totalMillimes, lang)}
                <br />
                <span className="hint">
                  {t('orders.with', { name: order.counterpart?.displayName ?? order.counterpart?.username })}
                </span>
              </span>
              <StatusBadge kind="order" status={order.status} />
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