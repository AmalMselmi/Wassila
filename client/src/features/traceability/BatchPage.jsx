import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import QrImage from '../../components/common/QrImage.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { addBatchEvent, fetchBatch, updateBatch } from '../../services/batches.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import EventTimeline from './EventTimeline.jsx';

const EVENT_TYPES = [
  'storage',
  'processing',
  'packaging',
  'self_declared_check',
  'transport_handover',
  'listed_for_sale',
  'note',
];
const today = () => new Date().toISOString().slice(0, 10);

export default function BatchPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  const [state, setState] = useState({ loading: true, batch: null, error: null });
  const [eventForm, setEventForm] = useState({ type: 'storage', description: '', date: '' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    let active = true;
    fetchBatch(id)
      .then((batch) => {
        if (active) setState({ loading: false, batch, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, batch: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { batch } = state;
  const isArchived = batch.status === 'archived';
  const publicUrl = `${window.location.origin}/trace/${batch.code}`;

  async function run(work) {
    setBusy(true);
    setActionError(null);
    try {
      setState({ loading: false, batch: await work(), error: null });
    } catch (error) {
      setActionError(errorCode(error));
    } finally {
      setBusy(false);
    }
  }

  function submitEvent(event) {
    event.preventDefault();
    const description = eventForm.description.trim();
    if (!description) {
      setActionError('FIELD_INVALID');
      return;
    }
    const body = { type: eventForm.type, description, ...(eventForm.date ? { occurredAt: eventForm.date } : {}) };
    run(async () => {
      const updated = await addBatchEvent(id, body);
      setEventForm((current) => ({ ...current, description: '', date: '' }));
      return updated;
    });
  }

  const changeEvent = (event) => setEventForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  return (
    <section className="stack">
      <div className="row">
        <h1>{batch.productName}</h1>
        <StatusBadge kind="batch" status={batch.status} />
      </div>
      <p className="hint" dir="ltr">
        {t('batches.code', { code: batch.code })}
      </p>

      <dl className="details">
        <dt>{t('batches.detail.origin')}</dt>
        <dd>
          {t(`governorates.${batch.origin.governorate}`)}
          {batch.origin.locality && ` · ${batch.origin.locality}`}
        </dd>
        <dt>{t('batches.detail.harvest')}</dt>
        <dd>{formatDate(batch.harvestDate, lang)}</dd>
        <dt>{t('batches.detail.quantity')}</dt>
        <dd>
          {batch.quantity.amount} {t(`units.${batch.quantity.unit}`)}
        </dd>
        <dt>{t('batches.detail.production')}</dt>
        <dd>
          {t(`productionMethods.${batch.production.method}`)}
          {batch.production.practices && ` · ${batch.production.practices}`}
        </dd>
      </dl>

      {actionError && <Alert type="error">{t(`errors.${actionError}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      <div className="actions">
        {!isArchived && (
          <Link to={`/batches/${id}/edit`} className="btn btn-secondary">
            {t('batches.detail.edit')}
          </Link>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => run(() => updateBatch(id, { status: isArchived ? 'active' : 'archived' }))}
        >
          {isArchived ? t('batches.detail.reactivate') : t('batches.detail.archive')}
        </button>
      </div>
      {isArchived && <p className="hint">{t('batches.detail.archivedInfo')}</p>}

      <div className="card stack">
        <h2>{t('batches.detail.qrTitle')}</h2>
        <QrImage value={publicUrl} alt={t('batches.detail.qrAlt')} />
        <p className="hint">{t('batches.detail.qrHelp')}</p>
        <a href={`/trace/${batch.code}`} target="_blank" rel="noreferrer">
          {t('batches.detail.publicPage')}
        </a>
      </div>

      <h2>{t('batches.detail.history')}</h2>
      <EventTimeline events={batch.events} />

      {!isArchived && (
        <form onSubmit={submitEvent} noValidate className="card">
          <h2>{t('batches.detail.addEvent')}</h2>
          <FormField id="type" as="select" label={t('batches.detail.eventType')} value={eventForm.type} onChange={changeEvent}>
            {EVENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`eventTypes.${type}`)}
              </option>
            ))}
          </FormField>
          <FormField id="description" as="textarea" rows="2" label={t('batches.detail.description')} value={eventForm.description} onChange={changeEvent} />
          <FormField id="date" label={t('batches.detail.date')} type="date" dir="ltr" max={today()} value={eventForm.date} onChange={changeEvent} />
          <button type="submit" className="btn" disabled={busy}>
            {busy ? t('batches.detail.submitting') : t('batches.detail.submit')}
          </button>
        </form>
      )}
    </section>
  );
}