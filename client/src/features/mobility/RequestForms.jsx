import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { rateRequest, sendReport } from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';

const CATEGORIES = ['safety', 'harassment', 'no_show', 'fraud', 'vehicle', 'other'];

export function RatingForm({ requestId, onDone }) {
  const { t } = useTranslation();
  const [score, setScore] = useState('5');
  const [comment, setComment] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rateRequest(requestId, { score: Number(score), ...(comment.trim() && { comment: comment.trim() }) });
      onDone();
    } catch (err) {
      setError(errorCode(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="card">
      <h2>{t('rating.title')}</h2>
      <FormField id="score" as="select" label={t('rating.score')} value={score} onChange={(event) => setScore(event.target.value)}>
        {[5, 4, 3, 2, 1].map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </FormField>
      <FormField id="ratingComment" label={t('rating.comment')} type="text" value={comment} onChange={(event) => setComment(event.target.value)} />
      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      <button type="submit" className="btn" disabled={busy}>
        {t('rating.send')}
      </button>
    </form>
  );
}

export function ReportForm({ tripId, reportedUserId }) {
  const { t } = useTranslation();
  const [category, setCategory] = useState('safety');
  const [description, setDescription] = useState('');
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (description.trim().length < 10) {
      setError('FIELD_INVALID');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendReport({ tripId, reportedUserId, category, description: description.trim() });
      setSent(true);
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) return <Alert type="success">{t('report.sent')}</Alert>;

  return (
    <form onSubmit={submit} noValidate className="card">
      <h2>{t('report.title')}</h2>
      <FormField id="reportCategory" as="select" label={t('report.category')} value={category} onChange={(event) => setCategory(event.target.value)}>
        {CATEGORIES.map((value) => (
          <option key={value} value={value}>
            {t(`reportCategories.${value}`)}
          </option>
        ))}
      </FormField>
      <FormField id="reportDescription" as="textarea" rows="3" label={t('report.description')} value={description} onChange={(event) => setDescription(event.target.value)} />
      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      <button type="submit" className="btn" disabled={busy}>
        {t('report.send')}
      </button>
    </form>
  );
}