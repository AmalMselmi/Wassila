import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { resetPassword } from '../../services/auth.js';
import { errorCode, invalidFields } from '../../utils/errors.js';
import { isSixDigitCode, passwordProblem } from '../../utils/validation.js';

export default function ResetPasswordPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const [form, setForm] = useState({ phone: location.state?.phone ?? '', code: '', newPassword: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleChange(event) {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: name === 'code' ? value.replace(/\D/g, '').slice(0, 6) : value,
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    const problems = {};
    if (!form.phone.trim()) problems.phone = t('validation.required');
    if (!isSixDigitCode(form.code)) problems.code = t('validation.code');
    const passwordKey = passwordProblem(form.newPassword);
    if (passwordKey) problems.newPassword = t(passwordKey);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      await resetPassword({
        phone: form.phone.trim(),
        code: form.code.trim(),
        newPassword: form.newPassword,
      });
      navigate('/login', { replace: true, state: { notice: 'passwordReset' } });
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
      <h1>{t('reset.title')}</h1>

      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id="phone"
          label={t('verify.phone')}
          error={fieldErrors.phone}
          type="tel"
          dir="ltr"
          autoComplete="tel"
          value={form.phone}
          onChange={handleChange}
        />

        <FormField
          id="code"
          label={t('reset.code')}
          error={fieldErrors.code}
          type="text"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={form.code}
          onChange={handleChange}
        />

        <FormField
          id="newPassword"
          label={t('reset.newPassword')}
          hint={t('register.passwordHint')}
          error={fieldErrors.newPassword}
          type="password"
          dir="ltr"
          autoComplete="new-password"
          value={form.newPassword}
          onChange={handleChange}
        />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <button type="submit" className="btn" disabled={submitting}>
          {submitting ? t('reset.submitting') : t('reset.submit')}
        </button>
      </form>

      <p className="form-links">
        <Link to="/login">{t('forgot.back')}</Link>
      </p>
    </section>
  );
}