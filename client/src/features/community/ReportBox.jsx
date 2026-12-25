import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { reportContent } from '../../services/community.js';
import { errorCode } from '../../utils/errors.js';

const REASONS = ['spam', 'harassment', 'misinformation', 'inappropriate', 'dangerous', 'other'];

/** targetType: "posts" or "comments". */
export default function ReportBox({ targetType, targetId }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [state, setState] = useState({ busy: false, sent: false, error: null });

  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, sent: false, error: null });
    try {
      await reportContent(targetType, targetId, { reason, ...(details.trim() && { details: details.trim() }) });
      setState({ busy: false, sent: true, error: null });
    } catch (error) {
      setState({ busy: false, sent: false, error: errorCode(error) });
    }
  }

  if (state.sent) return <Alert type="success">{t('community.post.reported')}</Alert>;

  return (
    <form onSubmit={submit} noValidate className="card">
      <h3>{t('community.post.reportTitle')}</h3>
      <FormField id={`reason-${targetId}`} as="select" label={t('community.post.reportReason')} value={reason} onChange={(event) => setReason(event.target.value)}>
        {REASONS.map((value) => (
          <option key={value} value={value}>
            {t(`reportReasons.${value}`)}
          </option>
        ))}
      </FormField>
      <FormField id={`details-${targetId}`} label={t('community.post.reportDetails')} type="text" value={details} onChange={(event) => setDetails(event.target.value)} />
      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      <button type="submit" className="btn" disabled={state.busy}>
        {t('community.post.reportSend')}
      </button>
    </form>
  );
}