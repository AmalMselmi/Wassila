import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { downloadResource, fetchResource, withdrawResource } from '../../services/resources.js';
import { saveBlob } from '../../utils/download.js';
import { errorCode } from '../../utils/errors.js';

export default function ResourcePage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const [state, setState] = useState({ loading: true, resource: null, error: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    fetchResource(id)
      .then((resource) => {
        if (active) setState({ loading: false, resource, error: null });
      })
      .catch((err) => {
        if (active) setState({ loading: false, resource: null, error: errorCode(err) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;

  const { resource } = state;

  async function run(work) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      // A download error arrives as a Blob, so only the status is reliable here.
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const download = () =>
    run(async () => {
      const { blob, filename } = await downloadResource(id);
      saveBlob(blob, filename);
    });

  const withdraw = () => {
    if (!window.confirm(t('resources.detail.confirmWithdraw'))) return;
    run(async () => {
      await withdrawResource(id);
      navigate('/resources');
    });
  };

  return (
    <section className="stack">
      {location.state?.sent && <Alert type="success">{t('resources.form.sent')}</Alert>}
      <div className="row">
        <h1>{resource.title}</h1>
        {resource.status && <StatusBadge kind="resource" status={resource.status} />}
      </div>
      <p className="hint">
        {t(`resourceCategories.${resource.category}`)} · {t(`languages.${resource.language}`)} ·{' '}
        {t('resources.detail.by', { name: resource.author?.displayName ?? resource.author?.username })}
      </p>
      {/* Plain text, displayed as text (React escapes it). */}
      <p className="preserve">{resource.description}</p>

      {resource.status === 'rejected' && resource.rejectionReason && (
        <Alert type="error">{t('resources.detail.rejectedBecause', { reason: resource.rejectionReason })}</Alert>
      )}
      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {resource.file ? (
        <div className="card stack">
          <p>
            {resource.file.name} · {Math.max(1, Math.round(resource.file.sizeBytes / 1024))} Ko
          </p>
          {!resource.file.scanned && <p className="hint">{t('resources.detail.notScanned')}</p>}
          <button type="button" className="btn" disabled={busy} onClick={download}>
            {busy ? t('resources.detail.downloading') : t('resources.detail.download')}
          </button>
          <p className="hint">{t('resources.downloads', { total: resource.downloadCount })}</p>
        </div>
      ) : (
        <p className="muted">{t('resources.detail.noFile')}</p>
      )}

      {resource.isMine && (
        <button type="button" className="btn-link" disabled={busy} onClick={withdraw}>
          {t('resources.detail.withdraw')}
        </button>
      )}
    </section>
  );
}