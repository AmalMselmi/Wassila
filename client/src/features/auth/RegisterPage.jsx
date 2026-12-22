import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { registerAccount } from '../../services/auth.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { GOVERNORATES } from '../../utils/governorates.js';
import { passwordProblem, USERNAME_PATTERN } from '../../utils/validation.js';

const EMPTY_FORM = {
  username: '',
  phone: '',
  password: '',
  governorate: '',
  role: 'member',
  acceptTerms: false,
};

export default function RegisterPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Governorates sorted by their name in the current language.
  const governorates = useMemo(
    () =>
      GOVERNORATES.map((slug) => ({ slug, label: t(`governorates.${slug}`) })).sort((a, b) =>
        a.label.localeCompare(b.label, i18n.resolvedLanguage)
      ),
    [t, i18n.resolvedLanguage]
  );

  function handleChange(event) {
    const { name, type, value, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  // Quick checks for fast feedback. The server validates everything again.
  function findProblems() {
    const problems = {};
    if (!USERNAME_PATTERN.test(form.username.trim())) problems.username = t('validation.username');
    if (!form.phone.trim()) problems.phone = t('validation.required');
    const passwordKey = passwordProblem(form.password);
    if (passwordKey) problems.password = t(passwordKey);
    if (!form.governorate) problems.governorate = t('validation.required');
    if (!form.acceptTerms) problems.acceptTerms = t('validation.terms');
    return problems;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const problems = findProblems();
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      const result = await registerAccount({
        username: form.username.trim(),
        phone: form.phone.trim(),
        password: form.password,
        governorate: form.governorate,
        role: form.role,
        language: i18n.resolvedLanguage,
        acceptTerms: true,
      });
      navigate('/verify-phone', {
        replace: true,
        state: { phone: form.phone.trim(), otpSent: result.verification.otpSent },
      });
    } catch (err) {
      const code = errorCode(err);
      if (code === 'USERNAME_TAKEN') {
        setFieldErrors({ username: t('errors.USERNAME_TAKEN') });
      } else if (code === 'VALIDATION_ERROR') {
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
      <h1>{t('register.title')}</h1>

      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id="username"
          label={t('register.username')}
          hint={t('register.usernameHint')}
          error={fieldErrors.username}
          type="text"
          dir="ltr"
          autoComplete="username"
          autoCapitalize="none"
          value={form.username}
          onChange={handleChange}
        />

        <FormField
          id="phone"
          label={t('register.phone')}
          hint={t('register.phoneHint')}
          error={fieldErrors.phone}
          type="tel"
          dir="ltr"
          autoComplete="tel"
          value={form.phone}
          onChange={handleChange}
        />

        <FormField
          id="password"
          label={t('register.password')}
          hint={t('register.passwordHint')}
          error={fieldErrors.password}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          value={form.password}
          onChange={handleChange}
        />

        <FormField
          id="governorate"
          as="select"
          label={t('register.governorate')}
          error={fieldErrors.governorate}
          value={form.governorate}
          onChange={handleChange}
        >
          <option value="">{t('register.governoratePlaceholder')}</option>
          {governorates.map(({ slug, label }) => (
            <option key={slug} value={slug}>
              {label}
            </option>
          ))}
        </FormField>

        <FormField id="role" as="select" label={t('register.role')} value={form.role} onChange={handleChange}>
          <option value="member">{t('roles.member')}</option>
          <option value="transporter">{t('roles.transporter')}</option>
        </FormField>

        <div className="field">
          <label className="checkbox">
            <input
              type="checkbox"
              name="acceptTerms"
              checked={form.acceptTerms}
              onChange={handleChange}
              aria-invalid={fieldErrors.acceptTerms ? 'true' : undefined}
            />
            <span>{t('register.terms')}</span>
          </label>
          {fieldErrors.acceptTerms && <p className="field-error">{fieldErrors.acceptTerms}</p>}
        </div>

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <button type="submit" className="btn" disabled={submitting}>
          {submitting ? t('register.submitting') : t('register.submit')}
        </button>
      </form>

      <p className="form-links">
        {t('register.haveAccount')} <Link to="/login">{t('nav.login')}</Link>
      </p>
    </section>
  );
}