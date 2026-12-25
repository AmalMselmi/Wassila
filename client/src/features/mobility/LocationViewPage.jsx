import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import { viewShare } from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';

const dateTime = { dateStyle: 'medium', timeStyle: 'short' };

export default function LocationViewPage() {
  const { token } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [state, setState] = useState({ loading: true, share: null, error: null });

  useEffect(() => {
    let active = true;
    const load = () =>
      viewShare(token)
        .then((share) => {
          if (active) setState({ loading: false, share, error: null });
        })
        .catch((error) => {
          if (active) setState({ loading: false, share: null, error: errorCode(error) });
        });
    load();
    const timer = setInterval(load, 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{state.error === 'NOT_FOUND' ? t('location.view.gone') : t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { share } = state;
  const { location } = share;

  return (
    <section className="stack narrow">
      <h1>{t('location.view.title')}</h1>
      <p>{t('location.view.by', { name: share.sharedBy })}</p>
      {share.trip && (
        <p>
          {t('location.view.trip', {
            from: t(`governorates.${share.trip.origin}`),
            to: t(`governorates.${share.trip.destination}`),
          })}
        </p>
      )}
      <p className="hint">{t('location.view.expires', { date: formatDate(share.expiresAt, lang, dateTime) })}</p>

      {location ? (
        <div className="card stack">
          <p>{t('location.view.last', { date: formatDate(location.recordedAt, lang, dateTime) })}</p>
          {location.accuracyM != null && <p className="hint">{t('location.view.precision', { meters: location.accuracyM })}</p>}
          <a
            className="btn"
            href={`https://www.openstreetmap.org/?mlat=${location.lat}&mlon=${location.lng}#map=16/${location.lat}/${location.lng}`}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t('location.view.openMap')}
          </a>
        </div>
      ) : (
        <p className="muted">{t('location.view.none')}</p>
      )}
      <p className="hint">{t('location.view.auto')}</p>
    </section>
  );
}