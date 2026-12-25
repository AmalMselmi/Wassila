import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { createBatch, fetchBatch, updateBatch } from '../../services/batches.js';
import { CATEGORIES, UNITS } from '../../utils/catalog.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { GOVERNORATES } from '../../utils/governorates.js';

const METHODS = ['traditional', 'conventional', 'organic_claimed', 'unspecified'];
const today = () => new Date().toISOString().slice(0, 10);

const EMPTY = {
  productName: '',
  category: '',
  governorate: '',
  locality: '',
  harvestDate: '',
  amount: '',
  unit: 'kg',
  method: 'unspecified',
  practices: '',
};

const fromBatch = (batch) => ({
  productName: batch.productName,
  category: batch.category,
  governorate: batch.origin.governorate,
  locality: batch.origin.locality ?? '',
  harvestDate: batch.harvestDate.slice(0, 10),
  amount: String(batch.quantity.amount),
  unit: batch.quantity.unit,
  method: batch.production.method,
  practices: batch.production.practices ?? '',
});

export default function BatchFormPage() {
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
    fetchBatch(id)
      .then((batch) => {
        if (!active) return;
        setForm(fromBatch(batch));
        setState({ loading: false, error: null });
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
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const amount = Number(form.amount.replace(',', '.'));
    const problems = {};
    if (form.productName.trim().length < 2) problems.productName = t('validation.required');
    if (!form.category) problems.category = t('validation.required');
    if (!form.governorate) problems.governorate = t('validation.required');
    if (!form.harvestDate) problems.harvestDate = t('validation.required');
    else if (form.harvestDate > today()) problems.harvestDate = t('batches.form.pastDate');
    if (!(amount > 0)) problems.amount = t('errors.INVALID_QUANTITY');
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    const body = {
      productName: form.productName.trim(),
      category: form.category,
      origin: { governorate: form.governorate, locality: form.locality.trim() },
      harvestDate: form.harvestDate,
      quantity: { amount, unit: form.unit },
      production: { method: form.method, practices: form.practices.trim() },
    };

    setSubmitting(true);
    try {
      const batch = isEdit ? await updateBatch(id, body) : await createBatch(body);
      navigate(`/batches/${batch.id}`);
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
      <h1>{isEdit ? t('batches.form.editTitle') : t('batches.form.createTitle')}</h1>

      <form onSubmit={handleSubmit} noValidate>
        <FormField id="productName" label={t('batches.form.productName')} error={fieldErrors.productName} type="text" value={form.productName} onChange={handleChange} />
        <FormField id="category" as="select" label={t('batches.form.category')} error={fieldErrors.category} value={form.category} onChange={handleChange}>
          <option value="">{t('batches.form.choose')}</option>
          {CATEGORIES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`categories.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="governorate" as="select" label={t('batches.form.governorate')} error={fieldErrors.origin ?? fieldErrors.governorate} value={form.governorate} onChange={handleChange}>
          <option value="">{t('batches.form.choose')}</option>
          {GOVERNORATES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`governorates.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="locality" label={t('batches.form.locality')} type="text" value={form.locality} onChange={handleChange} />
        <FormField id="harvestDate" label={t('batches.form.harvestDate')} error={fieldErrors.harvestDate} type="date" dir="ltr" max={today()} value={form.harvestDate} onChange={handleChange} />
        <FormField id="amount" label={t('batches.form.amount')} error={fieldErrors.amount ?? fieldErrors.quantity} type="text" inputMode="decimal" dir="ltr" value={form.amount} onChange={handleChange} />
        <FormField id="unit" as="select" label={t('batches.form.unit')} value={form.unit} onChange={handleChange}>
          {UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {t(`units.${unit}`)}
            </option>
          ))}
        </FormField>
        <FormField id="method" as="select" label={t('batches.form.method')} value={form.method} onChange={handleChange}>
          {METHODS.map((method) => (
            <option key={method} value={method}>
              {t(`productionMethods.${method}`)}
            </option>
          ))}
        </FormField>
        <FormField id="practices" as="textarea" rows="3" label={t('batches.form.practices')} value={form.practices} onChange={handleChange} />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <div className="actions">
          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('batches.form.saving') : t('batches.form.save')}
          </button>
          <Link to={isEdit ? `/batches/${id}` : '/batches'} className="btn btn-secondary">
            {t('batches.form.cancel')}
          </Link>
        </div>
      </form>
    </section>
  );
}