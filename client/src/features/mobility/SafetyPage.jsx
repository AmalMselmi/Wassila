import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import {
  addContact,
  cancelSos,
  fetchContacts,
  fetchShares,
  fetchSos,
  removeContact,
  revokeShare,
  sendSos,
} from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import { getPosition } from '../../utils/geolocation.js';

const RELATIONSHIPS = ['family', 'friend', 'neighbor', 'other'];
const dateTime = { dateStyle: 'short', timeStyle: 'short' };

export default function SafetyPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  const [data, setData] = useState({ contacts: [], shares: [], alerts: [] });
  const [loaded, setLoaded] = useState(false);
  const [contact, setContact] = useState({ name: '', phone: '', relationship: '' });
  const [attach, setAttach] = useState(false);
  const [sosResult, setSosResult] = useState(null);
  const [locationFailed, setLocationFailed] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([fetchContacts(), fetchShares(), fetchSos()])
      .then(([contacts, shares, alerts]) => {
        if (active) {
          setData({ contacts, shares, alerts });
          setLoaded(true);
        }
      })
      .catch((err) => {
        if (active) {
          setError(errorCode(err));
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const patch = (changes) => setData((current) => ({ ...current, ...changes }));

  async function run(work) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  const submitContact = (event) => {
    event.preventDefault();
    if (contact.name.trim().length < 2 || !contact.phone.trim()) {
      setError('FIELD_INVALID');
      return;
    }
    run(async () => {
      const created = await addContact({
        name: contact.name.trim(),
        phone: contact.phone.trim(),
        ...(contact.relationship && { relationship: contact.relationship }),
      });
      patch({ contacts: [...data.contacts, created] });
      setContact({ name: '', phone: '', relationship: '' });
    });
  };

  const deleteContact = (target) => {
    if (!window.confirm(t('safety.contacts.confirmRemove'))) return;
    run(async () => {
      await removeContact(target.id);
      patch({ contacts: data.contacts.filter((entry) => entry.id !== target.id) });
    });
  };

  const triggerSos = () => {
    if (!window.confirm(t('safety.sos.confirm'))) return;
    run(async () => {
      setSosResult(null);
      setLocationFailed(false);
      let location = null;
      if (attach) {
        location = await getPosition();
        if (!location) setLocationFailed(true);
      }
      const alert = await sendSos(location ? { location } : {});
      setSosResult(alert);
      patch({ alerts: [alert, ...data.alerts] });
    });
  };

  const stopShare = (share) =>
    run(async () => {
      await revokeShare(share.id);
      patch({ shares: data.shares.filter((entry) => entry.id !== share.id) });
    });

  const endAlert = (alert) =>
    run(async () => {
      const updated = await cancelSos(alert.id);
      patch({ alerts: data.alerts.map((entry) => (entry.id === alert.id ? updated : entry)) });
    });

  if (!loaded) return <p className="muted">{t('common.loading')}</p>;

  return (
    <section className="stack">
      <h1>{t('safety.title')}</h1>
      <p className="muted">{t('safety.intro')}</p>
      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {/* ---------------- SOS ---------------- */}
      <div className="card stack">
        <h2>{t('safety.sos.title')}</h2>
        <p>{t('safety.sos.about')}</p>
        <p>
          <strong>{t('safety.sos.emergency')}</strong>
        </p>
        <label className="checkbox">
          <input type="checkbox" checked={attach} onChange={(event) => setAttach(event.target.checked)} />
          <span>{t('safety.sos.attach')}</span>
        </label>
        <button type="button" className="btn btn-sos" disabled={busy} onClick={triggerSos}>
          {t('safety.sos.button')}
        </button>

        {locationFailed && <Alert type="error">{t('safety.sos.locationFailed')}</Alert>}
        {sosResult && (
          <>
            {sosResult.contacts.total === 0 ? (
              <Alert type="error">{t('safety.sos.noContacts')}</Alert>
            ) : (
              <Alert type="info">
                {t('safety.sos.result', {
                  total: sosResult.contacts.total,
                  sent: sosResult.contacts.sent,
                  failed: sosResult.contacts.failed,
                  notConfigured: sosResult.contacts.notConfigured,
                })}
              </Alert>
            )}
            {sosResult.contacts.notConfigured > 0 && <Alert type="error">{t('safety.sos.notConfigured')}</Alert>}
          </>
        )}
      </div>

      {/* ---------------- contacts ---------------- */}
      <div className="card stack">
        <h2>{t('safety.contacts.title')}</h2>
        <p className="hint">{t('safety.contacts.help')}</p>
        {data.contacts.length === 0 && <p className="muted">{t('safety.contacts.empty')}</p>}
        <ul className="list">
          {data.contacts.map((entry) => (
            <li key={entry.id} className="row">
              <span>
                <strong>{entry.name}</strong> ·{' '}
                <span dir="ltr">{entry.phone}</span>
                {entry.relationship && ` · ${t(`relationships.${entry.relationship}`)}`}
              </span>
              <button type="button" className="btn-link" disabled={busy} onClick={() => deleteContact(entry)}>
                {t('safety.contacts.remove')}
              </button>
            </li>
          ))}
        </ul>

        {data.contacts.length < 3 && (
          <form onSubmit={submitContact} noValidate>
            <FormField id="contactName" label={t('safety.contacts.name')} type="text" value={contact.name} onChange={(event) => setContact({ ...contact, name: event.target.value })} />
            <FormField id="contactPhone" label={t('safety.contacts.phone')} type="tel" dir="ltr" value={contact.phone} onChange={(event) => setContact({ ...contact, phone: event.target.value })} />
            <FormField id="contactRelationship" as="select" label={t('safety.contacts.relationship')} value={contact.relationship} onChange={(event) => setContact({ ...contact, relationship: event.target.value })}>
              <option value="">{t('safety.contacts.none')}</option>
              {RELATIONSHIPS.map((value) => (
                <option key={value} value={value}>
                  {t(`relationships.${value}`)}
                </option>
              ))}
            </FormField>
            <button type="submit" className="btn" disabled={busy}>
              {t('safety.contacts.add')}
            </button>
          </form>
        )}
      </div>

      {/* ---------------- active shares ---------------- */}
      <div className="card stack">
        <h2>{t('safety.shares.title')}</h2>
        {data.shares.length === 0 && <p className="muted">{t('safety.shares.empty')}</p>}
        <ul className="list">
          {data.shares.map((share) => (
            <li key={share.id} className="row">
              <span>{t('safety.shares.until', { date: formatDate(share.expiresAt, lang, dateTime) })}</span>
              <button type="button" className="btn-link" disabled={busy} onClick={() => stopShare(share)}>
                {t('safety.shares.stop')}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* ---------------- alert history ---------------- */}
      {data.alerts.length > 0 && (
        <div className="card stack">
          <h2>{t('safety.sos.history')}</h2>
          <ul className="list">
            {data.alerts.map((alert) => (
              <li key={alert.id} className="row">
                <span>
                  {formatDate(alert.createdAt, lang, dateTime)} · {t(`sosStatus.${alert.status}`)}
                </span>
                {alert.status === 'active' && (
                  <button type="button" className="btn-link" disabled={busy} onClick={() => endAlert(alert)}>
                    {t('safety.sos.cancel')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}