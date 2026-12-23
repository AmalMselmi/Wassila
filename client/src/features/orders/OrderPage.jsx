import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import FormField from '../../components/forms/FormField.jsx';
import {
  acceptOrder,
  cancelOrder,
  confirmDelivery,
  counterOffer,
  dispatchOrder,
  fetchOrder,
  prepareOrder,
  rejectOrder,
  reissueDeliveryToken,
} from '../../services/orders.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate, formatMoney, tndToMillimes } from '../../utils/format.js';
import DeliveryQr from './DeliveryQr.jsx';
import { availableActions } from './orderActions.js';

export default function OrderPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  const [state, setState] = useState({ loading: true, order: null, error: null });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [reason, setReason] = useState('');
  const [showCounter, setShowCounter] = useState(false);
  const [counter, setCounter] = useState({ quantity: '', price: '', message: '' });
  const [issued, setIssued] = useState(null); // the delivery code, shown to the seller once
  // A QR scan opens this page with #code=...: the code is copied here, then removed from the address bar.
  const [code, setCode] = useState(() => new URLSearchParams(location.hash.slice(1)).get('code') ?? '');

  useEffect(() => {
    if (location.hash) navigate(location.pathname, { replace: true });
  }, [location.hash, location.pathname, navigate]);

  useEffect(() => {
    let active = true;
    fetchOrder(id)
      .then((order) => {
        if (active) setState({ loading: false, order, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, order: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { order } = state;
  const actions = availableActions(order);
  const has = (name) => actions.includes(name);
  const unit = t(`units.${order.productSnapshot.unit}`);
  const apply = (updated) => setState({ loading: false, order: updated, error: null });

  async function run(work) {
    setBusy(true);
    setActionError(null);
    try {
      await work();
    } catch (error) {
      setActionError(errorCode(error));
    } finally {
      setBusy(false);
    }
  }

  const showIssued = (result) => {
    apply(result.order);
    setIssued({ token: result.deliveryToken, expiresAt: result.deliveryTokenExpiresAt });
  };

  function submitCounter(event) {
    event.preventDefault();
    const body = {};
    if (counter.quantity.trim()) body.quantity = Number(counter.quantity.replace(',', '.'));
    if (counter.price.trim()) body.unitPriceMillimes = tndToMillimes(counter.price);
    if (counter.message.trim()) body.message = counter.message.trim();

    const noProposal = body.quantity === undefined && body.unitPriceMillimes === undefined;
    const badNumber =
      (body.quantity !== undefined && !(body.quantity > 0)) ||
      (body.unitPriceMillimes !== undefined && !Number.isInteger(body.unitPriceMillimes));
    if (noProposal || badNumber) {
      setActionError('INVALID_QUANTITY');
      return;
    }
    run(async () => {
      apply(await counterOffer(id, body));
      setShowCounter(false);
    });
  }

  function submitCode(event) {
    event.preventDefault();
    run(async () => apply(await confirmDelivery(id, code.trim())));
  }

  const phone = order.counterpart?.phone;
  const cp = order.counterOffer;

  return (
    <section className="stack">
      <div className="row">
        <h1 dir="ltr">{t('order.title', { code: order.code })}</h1>
        <StatusBadge kind="order" status={order.status} />
      </div>

      <dl className="details">
        <dt>{t('order.product')}</dt>
        <dd>{order.productSnapshot.title}</dd>
        <dt>{t('order.quantity')}</dt>
        <dd>
          {order.quantity} {unit}
        </dd>
        <dt>{t('order.unitPrice')}</dt>
        <dd>{formatMoney(order.unitPriceMillimes, lang)}</dd>
        <dt>{t('order.total')}</dt>
        <dd>{formatMoney(order.totalMillimes, lang)}</dd>
        <dt>{t('order.delivery')}</dt>
        <dd>{t(`deliveryMethods.${order.delivery?.method ?? 'pickup'}`)}</dd>
        {order.buyerNote && (
          <>
            <dt>{t('order.buyerNote')}</dt>
            <dd>{order.buyerNote}</dd>
          </>
        )}
        <dt>{t(order.myRole === 'buyer' ? 'order.seller' : 'order.buyer')}</dt>
        <dd>{order.counterpart?.displayName ?? order.counterpart?.username}</dd>
      </dl>

      {phone ? (
        <p>
          {t('order.contact')} :{' '}
          <a href={`tel:${phone}`} dir="ltr">
            {phone}
          </a>
        </p>
      ) : (
        ['pending', 'counter_offered'].includes(order.status) && <p className="hint">{t('order.phoneAfterAccept')}</p>
      )}

      {order.status === 'counter_offered' && cp && (
        <Alert type="info">
          {t('order.counterOffer', {
            quantity: cp.quantity ?? order.quantity,
            unit,
            price: formatMoney(cp.unitPriceMillimes ?? order.unitPriceMillimes, lang),
          })}
          {cp.message && ` ${t('order.counterOfferMessage', { message: cp.message })}`}
        </Alert>
      )}

      {actionError && <Alert type="error">{t(`errors.${actionError}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {(has('reject') || has('cancel')) && (
        <FormField
          id="reason"
          label={t('order.reason')}
          type="text"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      )}

      <div className="actions">
        {has('accept') && (
          <button type="button" className="btn" disabled={busy} onClick={() => run(async () => apply(await acceptOrder(id)))}>
            {t('order.actions.accept')}
          </button>
        )}
        {has('reject') && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => apply(await rejectOrder(id, reason.trim())))}>
            {t('order.actions.reject')}
          </button>
        )}
        {has('counterOffer') && (
          <button type="button" className="btn btn-secondary" onClick={() => setShowCounter((open) => !open)}>
            {t('order.actions.counterOffer')}
          </button>
        )}
        {has('prepare') && (
          <button type="button" className="btn" disabled={busy} onClick={() => run(async () => apply(await prepareOrder(id)))}>
            {t('order.actions.prepare')}
          </button>
        )}
        {has('dispatch') && (
          <button type="button" className="btn" disabled={busy} onClick={() => run(async () => showIssued(await dispatchOrder(id)))}>
            {t('order.actions.dispatch')}
          </button>
        )}
        {has('newCode') && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => showIssued(await reissueDeliveryToken(id)))}>
            {t('order.actions.newCode')}
          </button>
        )}
        {has('cancel') && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => apply(await cancelOrder(id, reason.trim())))}>
            {t('order.actions.cancel')}
          </button>
        )}
      </div>

      {showCounter && has('counterOffer') && (
        <form onSubmit={submitCounter} noValidate className="card">
          <FormField id="counterQuantity" label={t('order.counter.quantity')} type="text" inputMode="decimal" dir="ltr" value={counter.quantity} onChange={(event) => setCounter((c) => ({ ...c, quantity: event.target.value }))} />
          <FormField id="counterPrice" label={t('order.counter.price')} type="text" inputMode="decimal" dir="ltr" value={counter.price} onChange={(event) => setCounter((c) => ({ ...c, price: event.target.value }))} />
          <FormField id="counterMessage" label={t('order.counter.message')} type="text" value={counter.message} onChange={(event) => setCounter((c) => ({ ...c, message: event.target.value }))} />
          <button type="submit" className="btn" disabled={busy}>
            {t('order.counter.send')}
          </button>
        </form>
      )}

      {order.myRole === 'seller' && order.status === 'dispatched' && issued && (
        <div className="card stack">
          <h2>{t('order.deliveryCode.title')}</h2>
          <p>{t('order.deliveryCode.intro')}</p>
          <DeliveryQr value={`${window.location.origin}/orders/${order.id}#code=${issued.token}`} />
          <p className="code-box" dir="ltr">
            {issued.token}
          </p>
          <p className="hint">{t('order.deliveryCode.expires', { date: formatDate(issued.expiresAt, lang) })}</p>
        </div>
      )}

      {has('confirmDelivery') && (
        <form onSubmit={submitCode} noValidate className="card">
          <FormField
            id="deliveryCode"
            label={t('order.deliveryCode.buyerLabel')}
            hint={t('order.deliveryCode.buyerHelp')}
            type="text"
            dir="ltr"
            autoComplete="off"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <button type="submit" className="btn" disabled={busy || !code.trim()}>
            {t('order.actions.confirmDelivery')}
          </button>
        </form>
      )}

      <h2>{t('order.history')}</h2>
      <ol className="list">
        {order.statusHistory.map((entry, index) => (
          <li key={`${entry.status}-${index}`}>
            <StatusBadge kind="order" status={entry.status} /> {formatDate(entry.at, lang, { dateStyle: 'short', timeStyle: 'short' })} · {t(`order.by.${entry.by}`)}
          </li>
        ))}
      </ol>
    </section>
  );
}