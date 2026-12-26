import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { createResource } from '../../services/resources.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { RESOURCE_CATEGORIES } from './categories.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ALLOWED = ['application/pdf', DOCX];
const MAX_BYTES = 10 * 1024 * 1024;

export default function ResourceFormPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: '', description: '', category: '', language: i18n.resolvedLanguage === 'ar' ? 'ar' : 'fr' });
  const [file, setFile] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const change = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  function chooseFile(event) {
    const chosen = event.target.files?.[0] ?? null;
    if (chosen && (!ALLOWED.includes(chosen.type) || chosen.size > MAX_BYTES)) {
      setFile(null);
      setFieldErrors((current) => ({ ...current, file: t('resources.form.badFile') }));
      event.target.value = '';
      return;
    }
    setFile(chosen);
    setFieldErrors((current) => ({ ...current, file: undefined }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    const problems = {};
    if (form.title.trim().length < 3) problems.title = t('validation.required');
    if (form.description.trim().length < 10) problems.description = t('validation.required');
    if (!form.category) problems.category = t('validation.required');
    if (fieldErrors.file) problems.file = fieldErrors.file;
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      const resource = await createResource(
        { title: form.title.trim(), description: form.description.trim(), category: form.category, language: form.language },
        file
      );
      navigate(`/resources/${resource.id}`, { state: { sent: true } });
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
      <h1>{t('resources.form.title')}</h1>
      <p className="hint">{t('resources.form.help')}</p>
      <form onSubmit={handleSubmit} noValidate>
        <FormField id="title" label={t('resources.form.name')} error={fieldErrors.title} type="text" value={form.title} onChange={change} />
        <FormField id="description" as="textarea" rows="4" label={t('resources.form.description')} error={fieldErrors.description} value={form.description} onChange={change} />
        <FormField id="category" as="select" label={t('resources.form.category')} error={fieldErrors.category} value={form.category} onChange={change}>
          <option value="">{t('resources.form.choose')}</option>
          {RESOURCE_CATEGORIES.map((slug) => (
            <option key={slug} value={slug}>
              {t(`resourceCategories.${slug}`)}
            </option>
          ))}
        </FormField>
        <FormField id="language" as="select" label={t('resources.form.language')} value={form.language} onChange={change}>
          {['fr', 'ar', 'en'].map((code) => (
            <option key={code} value={code}>
              {t(`languages.${code}`)}
            </option>
          ))}
        </FormField>
        <FormField id="file" label={t('resources.form.file')} error={fieldErrors.file} type="file" accept={`.pdf,.docx,${ALLOWED.join(',')}`} onChange={chooseFile} />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <div className="actions">
          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? t('resources.form.submitting') : t('resources.form.submit')}
          </button>
          <Link to="/resources" className="btn btn-secondary">
            {t('productForm.cancel')}
          </Link>
        </div>
      </form>
    </section>
  );
}