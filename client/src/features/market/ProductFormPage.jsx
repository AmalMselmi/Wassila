import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import ProductImages from './ProductImages.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { createProduct, fetchMyProduct, updateProduct } from '../../services/products.js';
import { CATEGORIES, UNITS } from '../../utils/catalog.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { millimesToTnd, tndToMillimes } from '../../utils/format.js';
import { GOVERNORATES } from '../../utils/governorates.js';

const EMPTY = {
  title: '',
  description: '',
  category: '',
  price: '',
  unit: 'kg',
  quantityAvailable: '',
  minOrderQuantity: '',
  governorate: '',
};

const fromProduct = (product) => ({
  title: product.title,
  description: product.description ?? '',
  category: product.category,
  price: millimesToTnd(product.priceMillimes),
  unit: product.unit,
  quantityAvailable: String(product.quantityAvailable),
  minOrderQuantity: product.minOrderQuantity ? String(product.minOrderQuantity) : '',
  governorate: product.governorate,
});

const toNumber = (text) => Number(String(text).replace(',', '.'));

export default function ProductFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [state, setState] = useState({ loading: isEdit, product: null, error: null });
  const [form, setForm] = useState({ ...EMPTY, governorate: user?.governorate ?? '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    fetchMyProduct(id)
      .then((product) => {
        if (!active) return;
        setState({ loading: false, product, error: null });
        setForm(fromProduct(product));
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

  function handleChange(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function findProblems(priceMillimes, quantity) {
    const problems = {};
    if (form.title.trim().length < 3) problems.title = t('validation.required');
    if (!form.category) problems.category = t('validation.required');
    if (!Number.isInteger(priceMillimes) || priceMillimes < 0) problems.price = t('errors.INVALID_PRICE');
    if (form.quantityAvailable.trim() === '' || !(quantity >= 0)) problems.quantityAvailable = t('errors.INVALID_QUANTITY');
    return problems;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const priceMillimes = tndToMillimes(form.price);
    const quantity = toNumber(form.quantityAvailable);
    const problems = findProblems(priceMillimes, quantity);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    const body = {
      title: form.title.trim(),
      description: form.description.trim(),
      category: form.category,
      priceMillimes,
      unit: form.unit,
      quantityAvailable: quantity,
      minOrderQuantity: form.minOrderQuantity.trim() ? toNumber(form.minOrderQuantity) : undefined,
      governorate: form.governorate || undefined,
    };

    setSubmitting(true);
    try {
      if (isEdit) await updateProduct(id, body);
      else await createProduct(body);
      navigate('/my-products');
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
      <h1>{isEdit ? t('productForm.editTitle') : t('productForm.createTitle')}</h1>

      <form onSubmit={handleSubmit} noValidate>
        <FormField id="title" label={t('productForm.title')} error={fieldErrors.title} type="text" value={form.title} onChange={handleChange} />
        <FormField id="description" as="textarea" rows="4" label={t('productForm.description')} value={form.description} onChange={handleChange} />
        <FormField id="category" as="select" label={t('productForm.category')} error={fieldErrors.category} value={form.category} onChange={handleChange}>
          <option value="">{t('productForm.choose')}</option>
          {CATEGORIES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`categories.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField
          id="price"
          label={t('productForm.price')}
          hint={t('productForm.priceHint')}
          error={fieldErrors.price}
          type="text"
          inputMode="decimal"
          dir="ltr"
          value={form.price}
          onChange={handleChange}
        />
        <FormField id="unit" as="select" label={t('productForm.unit')} value={form.unit} onChange={handleChange}>
          {UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {t(`units.${unit}`)}
            </option>
          ))}
        </FormField>
        <FormField
          id="quantityAvailable"
          label={t('productForm.quantity')}
          error={fieldErrors.quantityAvailable}
          type="text"
          inputMode="decimal"
          dir="ltr"
          value={form.quantityAvailable}
          onChange={handleChange}
        />
        <FormField
          id="minOrderQuantity"
          label={t('productForm.minOrder')}
          type="text"
          inputMode="decimal"
          dir="ltr"
          value={form.minOrderQuantity}
          onChange={handleChange}
        />
        <FormField id="governorate" as="select" label={t('productForm.governorate')} value={form.governorate} onChange={handleChange}>
          {GOVERNORATES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`governorates.${slug}`)}
            </option>
          ))}
        </FormField>

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <div className="actions">
          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('productForm.saving') : t('productForm.save')}
          </button>
          <Link to="/my-products" className="btn btn-secondary">
            {t('productForm.cancel')}
          </Link>
        </div>
      </form>
{isEdit && state.product && <ProductImages productId={id} initialImages={state.product.images} />}
    </section>
  );
}