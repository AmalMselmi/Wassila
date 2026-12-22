import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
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
  const destination = location.state?.from?.pathname ?? '/account';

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

      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="username">{t('login.username')}</label>
          <input
            id="username"
            name="username"
            type="text"
            dir="ltr"
            autoComplete="username"
            autoCapitalize="none"
            required
            value={form.username}
            onChange={handleChange}
          />
        </div>

        <div className="field">
          <label htmlFor="password">{t('login.password')}</label>
          <input
            id="password"
            name="password"
            type="password"
            dir="ltr"
            autoComplete="current-password"
            required
            value={form.password}
            onChange={handleChange}
          />
        </div>

        {error && (
          <p className="error" role="alert">
            {t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}
          </p>
        )}

        <button type="submit" className="btn" disabled={submitting || !form.username || !form.password}>
          {submitting ? t('login.submitting') : t('login.submit')}
        </button>
      </form>
    </section>
  );
}