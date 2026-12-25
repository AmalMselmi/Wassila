import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { createHarvest, fetchHarvest, updateHarvest } from '../../services/harvests.js';
import { UNITS } from '../../utils/catalog.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { GOVERNORATES } from '../../utils/governorates.js';

const DAY_MS = 86_400_000;
const isoDay = (offset) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);

// Tunisia is UTC+1 all year, so the form shows the stored UTC time shifted by one hour.
function tunisiaParts(iso) {
  const shifted = new Date(new Date(iso).getTime() + 3_600_000).toISOString();
  return { startDate: shifted.slice(0, 10), startTime: shifted.slice(11, 16) };
}

const EMPTY = {
  title: '',
  description: '',
  crop: '',
  startDate: '',
  startTime: '08:00',
  governorate: '',
  locality: '',
  amount: '',
  unit: 'kg',
  helpersNeeded: '0',
  transportNeeded: false,
};

const fromHarvest = (harvest) => ({
  title: harvest.title,
  description: harvest.description ?? '',
  crop: harvest.crop,
  ...tunisiaParts(harvest.startsAt),
  governorate: harvest.governorate,
  locality: harvest.locality ?? '',
  amount: harvest.expectedQuantity ? String(harvest.expectedQuantity.amount) : '',
  unit: harvest.expectedQuantity?.unit ?? 'kg',
  helpersNeeded: String(harvest.helpersNeeded),
  transportNeeded: harvest.transportNeeded,
});

export default function HarvestFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [state, setState] = useState({ loading: isEdit, error: null });
  const [form, setForm] = useState({ ...EMPTY, governorate: user?.governorate ?? '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    fetchHarvest(id)
      .then((harvest) => {
        if (!active) return;
        // Only the organizer can edit.
        if (!harvest.isMine) setState({ loading: false, error: 'FORBIDDEN' });
        else {
          setForm(fromHarvest(harvest));
          setState({ loading: false, error: null });
        }
      })
      .catch((err) => {
        if (active) setState({ loading: false, error: errorCode(err) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  function handleChange(event) {
    const { name, type, value, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const helpers = Number(form.helpersNeeded);
    const amount = form.amount.trim() ? Number(form.amount.replace(',', '.')) : undefined;
    const problems = {};
    if (form.title.trim().length < 3) problems.title = t('validation.required');
    if (form.crop.trim().length < 2) problems.crop = t('validation.required');
    if (!form.startDate) problems.startDate = t('validation.required');
    else if (form.startDate < isoDay(0) || form.startDate > isoDay(365)) problems.startDate = t('errors.INVALID_START');
    if (!Number.isInteger(helpers) || helpers < 0 || helpers > 200) problems.helpersNeeded = t('errors.FIELD_INVALID');
    if (amount !== undefined && !(amount > 0)) problems.amount = t('errors.INVALID_QUANTITY');
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    const body = {
      title: form.title.trim(),
      description: form.description.trim(),
      crop: form.crop.trim(),
      startDate: form.startDate,
      startTime: form.startTime || undefined,
      governorate: form.governorate || undefined,
      locality: form.locality.trim(),
      expectedQuantity: amount !== undefined ? { amount, unit: form.unit } : undefined,
      helpersNeeded: helpers,
      transportNeeded: form.transportNeeded,
    };

    setSubmitting(true);
    try {
      const harvest = isEdit ? await updateHarvest(id, body) : await createHarvest(body);
      navigate(`/harvests/${harvest.id}`);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'VALIDATION_ERROR') {
        const rejected = {};
        for (const name of Object.keys(invalidFields(err))) rejected[name] = t('errors.FIELD_INVALID');
        setFieldErrors(rejected);
      } else {
        setError(code);
      }
      setSubmitting(false);
    }
  }

  return (
    <section className="narrow">
      <h1>{isEdit ? t('harvests.form.editTitle') : t('harvests.form.createTitle')}</h1>

      <form onSubmit={handleSubmit} noValidate>
        <FormField id="title" label={t('harvests.form.title')} error={fieldErrors.title} type="text" value={form.title} onChange={handleChange} />
        <FormField id="description" as="textarea" rows="3" label={t('harvests.form.description')} value={form.description} onChange={handleChange} />
        <FormField id="crop" label={t('harvests.form.crop')} error={fieldErrors.crop} type="text" value={form.crop} onChange={handleChange} />
        <FormField id="startDate" label={t('harvests.form.startDate')} error={fieldErrors.startDate} type="date" dir="ltr" min={isoDay(0)} max={isoDay(365)} value={form.startDate} onChange={handleChange} />
        <FormField id="startTime" label={t('harvests.form.startTime')} error={fieldErrors.startTime} type="time" dir="ltr" value={form.startTime} onChange={handleChange} />
        <FormField id="governorate" as="select" label={t('harvests.form.governorate')} value={form.governorate} onChange={handleChange}>
          {GOVERNORATES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`governorates.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="locality" label={t('harvests.form.locality')} type="text" value={form.locality} onChange={handleChange} />
        <FormField id="amount" label={t('harvests.form.amount')} error={fieldErrors.amount ?? fieldErrors.expectedQuantity} type="text" inputMode="decimal" dir="ltr" value={form.amount} onChange={handleChange} />
        <FormField id="unit" as="select" label={t('harvests.form.unit')} value={form.unit} onChange={handleChange}>
          {UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {t(`units.${unit}`)}
            </option>
          ))}
        </FormField>
        <FormField id="helpersNeeded" label={t('harvests.form.helpers')} error={fieldErrors.helpersNeeded} type="number" min="0" max="200" dir="ltr" value={form.helpersNeeded} onChange={handleChange} />

        <div className="field">
          <label className="checkbox">
            <input type="checkbox" name="transportNeeded" checked={form.transportNeeded} onChange={handleChange} />
            <span>{t('harvests.form.transport')}</span>
          </label>
        </div>

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <div className="actions">
          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('harvests.form.saving') : t('harvests.form.save')}
          </button>
          <Link to={isEdit ? `/harvests/${id}` : '/harvests'} className="btn btn-secondary">
            {t('harvests.form.cancel')}
          </Link>
        </div>
      </form>
    </section>
  );
}