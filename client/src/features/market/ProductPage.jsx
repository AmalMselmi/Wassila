import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { createOrder } from '../../services/orders.js';
import { fetchProduct } from '../../services/products.js';
import { DELIVERY_METHODS } from '../../utils/catalog.js';
import { errorCode } from '../../utils/errors.js';
import { formatMoney } from '../../utils/format.js';
import { imageUrl } from '../../utils/images.js';

export default function ProductPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const { status, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const lang = i18n.resolvedLanguage;

  const [state, setState] = useState({ loading: true, product: null, error: null });
  const [form, setForm] = useState({ quantity: '', method: 'pickup', note: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetchProduct(id)
      .then((product) => {
        if (active) setState({ loading: false, product, error: null });
      })
      .catch((err) => {
        if (active) setState({ loading: false, product: null, error: errorCode(err) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { product } = state;
  const unit = t(`units.${product.unit}`);
  const isTrader = status === 'authenticated' && user.role !== 'admin';
  const isOwn = isTrader && product.seller?.id === user.id;
  const quantity = Number(form.quantity.replace(',', '.'));
  const estimate = quantity > 0 ? formatMoney(Math.round(quantity * product.priceMillimes), lang) : null;

  function handleChange(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    if (!(quantity > 0)) {
      setError('INVALID_QUANTITY');
      return;
    }
    setSubmitting(true);
    try {
      const order = await createOrder({
        productId: product.id,
        quantity,
        delivery: { method: form.method },
        buyerNote: form.note.trim() || undefined,
      });
      navigate(`/orders/${order.id}`);
    } catch (err) {
      setError(errorCode(err));
      setSubmitting(false);
    }
  }

  return (
    <section className="stack">
      <h1>{product.title}</h1>

      {product.images.length > 0 && (
        <div className="gallery">
          {product.images.map((imageId) => (
            <img key={imageId} src={imageUrl(imageId)} alt={product.title} loading="lazy" />
          ))}
        </div>
      )}

      <p className="price">
        {t('product.perUnit', { price: formatMoney(product.priceMillimes, lang), unit })}
      </p>
      {product.description && <p>{product.description}</p>}

      <dl className="details">
        <dt>{t('market.category')}</dt>
        <dd>{t(`categories.${product.category}`)}</dd>
        <dt>{t('market.governorate')}</dt>
        <dd>{t(`governorates.${product.governorate}`)}</dd>
        <dt>{t('product.seller')}</dt>
        <dd>
          {product.seller?.displayName ?? product.seller?.username}
          {product.seller?.identityVerified && <span className="badge badge-success">{t('market.verified')}</span>}
        </dd>
      </dl>

      <p>
        {product.quantityAvailable > 0
          ? t('product.available', { quantity: product.quantityAvailable, unit })
          : t('market.soldOut')}
      </p>
      <p className="hint">{t('product.minOrder', { quantity: product.minOrderQuantity, unit })}</p>
      {product.batchCode && <p className="hint">{t('product.batch', { code: product.batchCode })}</p>}

      {status === 'anonymous' && (
        <Link to="/login" state={{ from: location }} className="btn">
          {t('product.loginToOrder')}
        </Link>
      )}
      {isOwn && <p className="muted">{t('product.yourProduct')}</p>}

      {isTrader && !isOwn && product.quantityAvailable > 0 && (
        <form onSubmit={handleSubmit} noValidate className="card">
          <h2>{t('product.order.title')}</h2>
          <FormField
            id="quantity"
            label={t('product.order.quantity', { unit })}
            type="number"
            step="any"
            min="0"
            inputMode="decimal"
            dir="ltr"
            value={form.quantity}
            onChange={handleChange}
          />
          <FormField id="method" as="select" label={t('product.order.delivery')} value={form.method} onChange={handleChange}>
            {DELIVERY_METHODS.map((method) => (
              <option key={method} value={method}>
                {t(`deliveryMethods.${method}`)}
              </option>
            ))}
          </FormField>
          <FormField id="note" label={t('product.order.note')} type="text" value={form.note} onChange={handleChange} />

          {estimate && <p>{t('product.order.estimate', { total: estimate })}</p>}
          <p className="hint">{t('product.order.info')}</p>
          {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('product.order.submitting') : t('product.order.submit')}
          </button>
        </form>
      )}
    </section>
  );
}