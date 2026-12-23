import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { errorCode } from '../../utils/errors.js';

export default function LoginPage() {
  const { t } = useTranslation();
  const { status, login } = useAuth();
  const location = useLocation();

  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Back to the page the user wanted, or to the account page.
  const from = location.state?.from;
  const destination = from ? `${from.pathname}${from.search ?? ''}${from.hash ?? ''}` : '/account';  const notice = location.state?.notice;

  if (status === 'authenticated') {
    return <Navigate to={destination} replace />;
  }

  function handleChange(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login({ username: form.username.trim(), password: form.password });
    } catch (err) {
      setError(errorCode(err));
      setSubmitting(false);
    }
  }

  return (
    <section className="narrow">
      <h1>{t('login.title')}</h1>

      {notice && <Alert type="success">{t(`login.notice.${notice}`, { defaultValue: '' })}</Alert>}

      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id="username"
          label={t('login.username')}
          type="text"
          dir="ltr"
          autoComplete="username"
          autoCapitalize="none"
          required
          value={form.username}
          onChange={handleChange}
        />

        <FormField
          id="password"
          label={t('login.password')}
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={form.password}
          onChange={handleChange}
        />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <button type="submit" className="btn" disabled={submitting || !form.username || !form.password}>
          {submitting ? t('login.submitting') : t('login.submit')}
        </button>
      </form>

      <p className="form-links">
        <Link to="/forgot-password">{t('login.forgot')}</Link>
      </p>
      <p className="form-links">
        {t('login.noAccount')} <Link to="/register">{t('nav.register')}</Link>
      </p>
    </section>
  );
}