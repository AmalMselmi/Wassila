import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { fetchVerificationStatus, submitVerification } from '../../services/resources.js';
import { errorCode } from '../../utils/errors.js';

const FIELDS = {
  selfie_id: ['selfie', 'idFront', 'idBack'],
  driver_documents: ['license', 'vehicleDocument'],
};
const REQUIRED = { selfie: true, idFront: true, license: true, vehicleDocument: true };
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

const without = (object, key) =>
  Object.fromEntries(Object.entries(object).filter(([name]) => name !== key));

export default function VerifyIdentityPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const methods = user.role === 'transporter' ? ['selfie_id', 'driver_documents'] : ['selfie_id'];

  const [status, setStatus] = useState(null);
  const [method, setMethod] = useState('selfie_id');
  const [files, setFiles] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetchVerificationStatus()
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch((err) => {
        if (active) setError(errorCode(err));
      });
    return () => {
      active = false;
    };
  }, []);

  if (!status) return error ? <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert> : <p className="muted">{t('common.loading')}</p>;

  const canSubmit = status.identityStatus !== 'pending' && status.identityStatus !== 'verified';

    function choose(field, event) {
    const file = event.target.files?.[0];
    const pdfAllowed = field === 'license' || field === 'vehicleDocument';
    const validType = file && (IMAGE_TYPES.includes(file.type) || (pdfAllowed && file.type === 'application/pdf'));
    if (file && (!validType || file.size > MAX_BYTES)) {
      event.target.value = '';
      setFiles((current) => without(current, field));
      setFieldErrors((current) => ({ ...current, [field]: t('verification.badFile') }));
      return;
    }
    setFiles((current) => (file ? { ...current, [field]: file } : without(current, field)));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    const problems = {};
    for (const field of FIELDS[method]) {
      if (REQUIRED[field] && !files[field]) problems[field] = t('validation.required');
    }
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    setBusy(true);
    try {
      await submitVerification(method, files);
      setStatus(await fetchVerificationStatus());
      setFiles({});
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow stack">
      <h1>{t('verification.title')}</h1>
      <p>{t('verification.intro')}</p>
      <p className="hint">{t('verification.privacy')}</p>

      <p>
        {t('verification.status')} : <strong>{t(`identity.${status.identityStatus}`)}</strong>
      </p>
      {status.identityStatus === 'pending' && <Alert type="info">{t('verification.pending')}</Alert>}
      {status.identityStatus === 'verified' && <Alert type="success">{t('verification.verified')}</Alert>}
      {status.identityStatus === 'rejected' && status.request?.rejectionReason && (
        <Alert type="error">{t('verification.rejectedBecause', { reason: status.request.rejectionReason })}</Alert>
      )}
      {status.identityStatus === 'rejected' && <p className="hint">{t('verification.retry')}</p>}

      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {canSubmit && (
        <form onSubmit={handleSubmit} noValidate className="card">
          {methods.length > 1 && (
            <FormField id="method" as="select" label={t('verification.method')} value={method} onChange={(event) => { setMethod(event.target.value); setFiles({}); setFieldErrors({}); }}>
              {methods.map((value) => (
                <option key={value} value={value}>
                  {t(`verification.methods.${value}`)}
                </option>
              ))}
            </FormField>
          )}
          {FIELDS[method].map((field) => (
            <FormField
              key={`${method}-${field}`}
              id={field}
              label={t(`verification.files.${field}`)}
              error={fieldErrors[field]}
              type="file"
              accept={field === 'license' || field === 'vehicleDocument' ? 'image/jpeg,image/png,image/webp,application/pdf' : 'image/jpeg,image/png,image/webp'}
              onChange={(event) => choose(field, event)}
            />
          ))}
          <button type="submit" className="btn" disabled={busy}>
            {busy ? t('verification.submitting') : t('verification.submit')}
          </button>
        </form>
      )}
    </section>
  );
}