import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import FormField from '../../components/forms/FormField.jsx';
import {
  acceptContribution,
  closeDemand,
  contribute,
  fetchDemand,
  rejectContribution,
  withdrawContribution,
} from '../../services/demands.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate, formatMoney, millimesToTnd, tndToMillimes } from '../../utils/format.js';

// An offer that is still "offered" can be edited, so its values fill the form.
function offerFormFrom(demand) {
  const mine = demand.myContribution;
  if (mine?.status === 'offered') {
    return { quantity: String(mine.quantity), price: millimesToTnd(mine.unitPriceMillimes), note: mine.note ?? '' };
  }
  return { quantity: '', price: '', note: '' };
}

export default function DemandPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  const [state, setState] = useState({ loading: true, demand: null, error: null });
  const [offerForm, setOfferForm] = useState({ quantity: '', price: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    let active = true;
    fetchDemand(id)
      .then((demand) => {
        if (!active) return;
        setState({ loading: false, demand, error: null });
        setOfferForm(offerFormFrom(demand));
      })
      .catch((error) => {
        if (active) setState({ loading: false, demand: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { demand } = state;
  const unit = t(`units.${demand.quantityNeeded.unit}`);
  const mine = demand.myContribution;
  const isOpen = demand.status === 'open';
  const canOffer = !demand.isMine && isOpen && (!mine || ['offered', 'withdrawn'].includes(mine.status));
  const offerLine = (entry) =>
    t('groupSales.detail.offer', {
      quantity: entry.quantity,
      unit,
      price: formatMoney(entry.unitPriceMillimes, lang),
    });
  const phoneLink = (phone) => (
    <a href={`tel:${phone}`} dir="ltr">
      {phone}
    </a>
  );

  // Every action returns the refreshed need.
  async function run(work) {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await work();
      setState({ loading: false, demand: updated, error: null });
      setOfferForm(offerFormFrom(updated));
    } catch (error) {
      setActionError(errorCode(error));
    } finally {
      setBusy(false);
    }
  }

  function submitOffer(event) {
    event.preventDefault();
    const quantity = Number(offerForm.quantity.replace(',', '.'));
    const unitPriceMillimes = tndToMillimes(offerForm.price);
    if (!(quantity > 0)) {
      setActionError('INVALID_QUANTITY');
      return;
    }
    if (!Number.isInteger(unitPriceMillimes) || unitPriceMillimes < 0) {
      setActionError('INVALID_PRICE');
      return;
    }
    run(() => contribute(id, { quantity, unitPriceMillimes, note: offerForm.note.trim() || undefined }));
  }

  const changeOffer = (event) => setOfferForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  return (
    <section className="stack">
      <div className="row">
        <h1>{demand.title}</h1>
        <StatusBadge kind="demand" status={demand.status} />
      </div>

      {demand.description && <p>{demand.description}</p>}

      <dl className="details">
        <dt>{t('groupSales.form.productName')}</dt>
        <dd>{demand.productName}</dd>
        <dt>{t('market.category')}</dt>
        <dd>{t(`categories.${demand.category}`)}</dd>
        <dt>{t('market.governorate')}</dt>
        <dd>{t(`governorates.${demand.governorate}`)}</dd>
        <dt>{t('groupSales.form.neededBy')}</dt>
        <dd>{formatDate(demand.neededBy, lang)}</dd>
        <dt>{t('order.buyer')}</dt>
        <dd>
          {demand.buyer?.displayName ?? demand.buyer?.username}
          {demand.buyer?.phone && <> · {phoneLink(demand.buyer.phone)}</>}
        </dd>
      </dl>

      <progress
        max={demand.quantityNeeded.amount}
        value={demand.quantityCommitted}
        aria-label={t('groupSales.progress', {
          committed: demand.quantityCommitted,
          needed: demand.quantityNeeded.amount,
          unit,
        })}
      />
      <p className="hint">
        {t('groupSales.progress', {
          committed: demand.quantityCommitted,
          needed: demand.quantityNeeded.amount,
          unit,
        })}
      </p>
      {demand.maxUnitPriceMillimes != null && (
        <p className="hint">{t('groupSales.maxPrice', { price: formatMoney(demand.maxUnitPriceMillimes, lang), unit })}</p>
      )}

      {actionError && <Alert type="error">{t(`errors.${actionError}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {/* ---------------- the buyer ---------------- */}
      {demand.isMine && (
        <>
          {isOpen && (
            <p>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => closeDemand(id))}>
                {t('groupSales.detail.close')}
              </button>
            </p>
          )}

          <h2>{t('groupSales.detail.offers')}</h2>
          {demand.contributions.length === 0 && <p className="muted">{t('groupSales.detail.noOffers')}</p>}
          <ul className="list">
            {demand.contributions.map((entry) => (
              <li key={entry.id} className="card">
                <div className="row">
                  <strong>{entry.producer?.displayName ?? entry.producer?.username}</strong>
                  <StatusBadge kind="contribution" status={entry.status} />
                </div>
                <p>{offerLine(entry)}</p>
                {entry.note && <p className="hint">{entry.note}</p>}
                {entry.producer?.phone && (
                  <p>
                    {t('groupSales.detail.contact')} : {phoneLink(entry.producer.phone)}
                  </p>
                )}
                {entry.status === 'offered' && isOpen && (
                  <div className="actions">
                    <button type="button" className="btn" disabled={busy} onClick={() => run(() => acceptContribution(id, entry.id))}>
                      {t('groupSales.detail.accept')}
                    </button>
                    <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => rejectContribution(id, entry.id))}>
                      {t('groupSales.detail.reject')}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {/* ---------------- a producer ---------------- */}
      {!demand.isMine && mine && (
        <div className="card">
          <div className="row">
            <strong>{t('groupSales.detail.yourOffer')}</strong>
            <StatusBadge kind="contribution" status={mine.status} />
          </div>
          <p>{offerLine(mine)}</p>
          {mine.note && <p className="hint">{mine.note}</p>}
          {['accepted', 'rejected'].includes(mine.status) && <p className="hint">{t('groupSales.detail.decided')}</p>}
          {mine.status === 'offered' && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => withdrawContribution(id, mine.id))}>
              {t('groupSales.detail.withdraw')}
            </button>
          )}
        </div>
      )}

      {canOffer && (
        <form onSubmit={submitOffer} noValidate className="card">
          <FormField
            id="quantity"
            label={t('groupSales.detail.quantity', { unit })}
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={offerForm.quantity}
            onChange={changeOffer}
          />
          <FormField
            id="price"
            label={t('groupSales.detail.price')}
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={offerForm.price}
            onChange={changeOffer}
          />
          <FormField id="note" label={t('groupSales.detail.note')} type="text" value={offerForm.note} onChange={changeOffer} />
          <button type="submit" className="btn" disabled={busy}>
            {busy ? t('groupSales.detail.sending') : t(mine?.status === 'offered' ? 'groupSales.detail.updateOffer' : 'groupSales.detail.makeOffer')}
          </button>
        </form>
      )}
    </section>
  );
}