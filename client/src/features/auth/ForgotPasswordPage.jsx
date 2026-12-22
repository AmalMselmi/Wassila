import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { forgotPassword } from '../../services/auth.js';
import { errorCode } from '../../utils/errors.js';

export default function ForgotPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState(null);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);

    if (!phone.trim()) {
      setPhoneError(t('validation.required'));
      return;
    }
    setPhoneError(null);

    setSubmitting(true);
    try {
      await forgotPassword({ phone: phone.trim() });
      navigate('/reset-password', { state: { phone: phone.trim() } });
    } catch (err) {
      setError(errorCode(err));
      setSubmitting(false);
    }
  }

  return (
    <section className="narrow">
      <h1>{t('forgot.title')}</h1>
      <p>{t('forgot.intro')}</p>

      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id="phone"
          label={t('verify.phone')}
          error={phoneError}
          type="tel"
          dir="ltr"
          autoComplete="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
        />

        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <button type="submit" className="btn" disabled={submitting}>
          {submitting ? t('forgot.submitting') : t('forgot.submit')}
        </button>
      </form>

      <p className="form-links">
        <Link to="/login">{t('forgot.back')}</Link>
      </p>
    </section>
  );
}