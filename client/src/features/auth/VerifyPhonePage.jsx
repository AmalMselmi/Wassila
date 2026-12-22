import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { resendPhoneCode, verifyPhone } from '../../services/auth.js';
import { errorCode } from '../../utils/errors.js';
import { isSixDigitCode } from '../../utils/validation.js';

const RESEND_WAIT_SECONDS = 60;

export default function VerifyPhonePage() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const [phone, setPhone] = useState(location.state?.phone ?? '');
  const [code, setCode] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  const smsFailed = location.state?.otpSent === false;

  // Counts the resend wait down, one second at a time.
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const problems = {};
    if (!phone.trim()) problems.phone = t('validation.required');
    if (!isSixDigitCode(code)) problems.code = t('validation.code');
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      await verifyPhone({ phone: phone.trim(), code: code.trim() });
      navigate('/login', { replace: true, state: { notice: 'phoneVerified' } });
    } catch (err) {
      setError(errorCode(err));
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError(null);
    setNotice(null);
    if (!phone.trim()) {
      setFieldErrors({ phone: t('validation.required') });
      return;
    }
    try {
      await resendPhoneCode({ phone: phone.trim() });
      // The server answers the same way whether or not the number has an account.
      setNotice(t('verify.resent'));
      setCooldown(RESEND_WAIT_SECONDS);
    } catch (err) {
      setError(errorCode(err));
    }
  }

  return (
    <section className="narrow">
      <h1>{t('verify.title')}</h1>

      <Alert type={smsFailed ? 'error' : 'info'}>{smsFailed ? t('verify.smsFailed') : t('verify.intro')}</Alert>
      {import.meta.env.DEV && <p className="hint">{t('verify.devHint')}</p>}

      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id="phone"
          label={t('verify.phone')}
          error={fieldErrors.phone}
          type="tel"
          dir="ltr"
          autoComplete="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
        />

        <FormField
          id="code"
          label={t('verify.code')}
          error={fieldErrors.code}
          type="text"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
        />

        {notice && <Alert type="success">{notice}</Alert>}
        {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

        <button type="submit" className="btn" disabled={submitting}>
          {submitting ? t('verify.submitting') : t('verify.submit')}
        </button>
      </form>

      <p className="form-links">
        <button type="button" className="btn-link" onClick={handleResend} disabled={cooldown > 0}>
          {cooldown > 0 ? t('verify.resendIn', { seconds: cooldown }) : t('verify.resend')}
        </button>
      </p>
    </section>
  );
}