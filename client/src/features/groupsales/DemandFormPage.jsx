import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { createDemand } from '../../services/demands.js';
import { CATEGORIES, UNITS } from '../../utils/catalog.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { tndToMillimes } from '../../utils/format.js';
import { GOVERNORATES } from '../../utils/governorates.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (offsetDays) => new Date(Date.now() + offsetDays * DAY_MS).toISOString().slice(0, 10);

// The server names some fields differently from the form.
const FIELD_ALIASES = { quantityNeeded: 'amount', maxUnitPriceMillimes: 'maxPrice' };

export default function DemandFormPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    title: '',
    description: '',
    productName: '',
    category: '',
    amount: '',
    unit: 'kg',
    maxPrice: '',
    governorate: user?.governorate ?? '',
    neededBy: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleChange(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function findProblems(amount, maxPriceMillimes) {
    const problems = {};
    if (form.title.trim().length < 3) problems.title = t('validation.required');
    if (form.productName.trim().length < 2) problems.productName = t('validation.required');
    if (!form.category) problems.category = t('validation.required');
    if (!(amount > 0)) problems.amount = t('errors.INVALID_QUANTITY');
    if (form.maxPrice.trim() && !(Number.isInteger(maxPriceMillimes) && maxPriceMillimes >= 0)) {
      problems.maxPrice = t('errors.INVALID_PRICE');
    }
    if (!form.neededBy) problems.neededBy = t('validation.required');
    else if (form.neededBy <= isoDay(0) || form.neededBy > isoDay(365)) problems.neededBy = t('errors.INVALID_DATE');
    return problems;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const amount = Number(form.amount.replace(',', '.'));
    const maxPriceMillimes = form.maxPrice.trim() ? tndToMillimes(form.maxPrice) : undefined;
    const problems = findProblems(amount, maxPriceMillimes);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      const demand = await createDemand({
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        productName: form.productName.trim(),
        category: form.category,
        quantityNeeded: { amount, unit: form.unit },
        maxUnitPriceMillimes: maxPriceMillimes,
        governorate: form.governorate || undefined,
        neededBy: form.neededBy,
      });
      navigate(`/group-sales/${demand.id}`);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'VALIDATION_ERROR') {
        const rejected = {};
        for (const name of Object.keys(invalidFields(err))) {
          rejected[FIELD_ALIASES[name] ?? name] = t('errors.FIELD_INVALID');
        }
        setFieldErrors(rejected);
      } else {
        setError(code);
      }
      setSubmitting(false);
    }
  }

  return (
    <section className="narrow">
      <h1>{t('groupSales.form.title')}</h1>

      <form onSubmit={handleSubmit} noValidate>
        <FormField id="title" label={t('groupSales.form.name')} error={fieldErrors.title} type="text" value={form.title} onChange={handleChange} />
        <FormField id="description" as="textarea" rows="3" label={t('groupSales.form.description')} value={form.description} onChange={handleChange} />
        <FormField id="productName" label={t('groupSales.form.productName')} error={fieldErrors.productName} type="text" value={form.productName} onChange={handleChange} />
        <FormField id="category" as="select" label={t('groupSales.form.category')} error={fieldErrors.category} value={form.category} onChange={handleChange}>
          <option value="">{t('groupSales.form.choose')}</option>
          {CATEGORIES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`categories.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField
          id="amount"
          label={t('groupSales.form.amount')}
          error={fieldErrors.amount}
          type="text"
          inputMode="decimal"
          dir="ltr"
          value={form.amount}
          onChange={handleChange}
        />
        <FormField id="unit" as="select" label={t('groupSales.form.unit')} value={form.unit} onChange={handleChange}>
          {UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {t(`units.${unit}`)}
            </option>
          ))}
        </FormField>
        <FormField
          id="maxPrice"
          label={t('groupSales.form.maxPrice')}
          error={fieldErrors.maxPrice}
          type="text"
          inputMode="decimal"
          dir="ltr"
          value={form.maxPrice}
          onChange={handleChange}
        />
        <FormField id="governorate" as="select" label={t('groupSales.form.governorate')} value={form.governorate} onChange={handleChange}>
          {GOVERNORATES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`governorates.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField
          id="neededBy"
          label={t('groupSales.form.neededBy')}
          error={fieldErrors.neededBy}
          type="date"
          dir="ltr"
          min={isoDay(1)}
          max={isoDay(365)}
          value={form.neededBy}
          onChange={handleChange}
        />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <div className="actions">
          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('groupSales.form.submitting') : t('groupSales.form.submit')}
          </button>
          <Link to="/group-sales" className="btn btn-secondary">
            {t('productForm.cancel')}
          </Link>
        </div>
      </form>
    </section>
  );
}