import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import { createShare, fetchContacts, revokeShare, updateShareLocation } from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import { getPosition } from '../../utils/geolocation.js';

const HOURS = [1, 2, 4, 8, 12];

export default function LocationSharePanel({ tripId }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  const [contacts, setContacts] = useState(null);
  const [selected, setSelected] = useState([]);
  const [hours, setHours] = useState(2);
  const [created, setCreated] = useState(null); // { share, viewerToken }
  const [noGeo, setNoGeo] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    fetchContacts()
      .then((list) => {
        if (active) setContacts(list);
      })
      .catch((err) => {
        if (active) setError(errorCode(err));
      });
    return () => {
      active = false;
    };
  }, []);

  // While the share is active, the position is sent every minute (only while this page is open).
  useEffect(() => {
    if (!created) return undefined;
    let stopped = false;
    async function push() {
      const position = await getPosition();
      if (stopped) return;
      if (!position) {
        setNoGeo(true);
        return;
      }
      await updateShareLocation(created.share.id, position).catch(() => {});
    }
    push();
    const timer = setInterval(push, 60_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [created]);

  const toggle = (id) =>
    setSelected((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setCreated(await createShare({ tripId, contactIds: selected, hours }));
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    try {
      await revokeShare(created.share.id);
      setCreated(null);
      setCopied(false);
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    const link = `${window.location.origin}/location/${created.viewerToken}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (!contacts) return error ? <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert> : null;

  return (
    <div className="card stack">
      <h2>{t('location.panel.title')}</h2>
      <p className="hint">{t('location.panel.help')}</p>
      {error && <Alert type="error">{t(`errors.${error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {!created && contacts.length === 0 && <p className="muted">{t('location.panel.noContacts')}</p>}

      {!created && contacts.length > 0 && (
        <>
          <fieldset>
            <legend>{t('location.panel.contacts')}</legend>
            {contacts.map((contact) => (
              <label key={contact.id} className="checkbox">
                <input type="checkbox" checked={selected.includes(contact.id)} onChange={() => toggle(contact.id)} />
                <span>{contact.name}</span>
              </label>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="share-hours">{t('location.panel.hours')}</label>
            <select id="share-hours" value={hours} onChange={(event) => setHours(Number(event.target.value))}>
              {HOURS.map((value) => (
                <option key={value} value={value}>
                  {t('location.panel.hoursOption', { hours: value })}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn" disabled={busy || selected.length === 0} onClick={start}>
            {t('location.panel.start')}
          </button>
        </>
      )}

      {created && (
        <>
          <Alert type="success">{t('location.panel.active', { date: formatDate(created.share.expiresAt, lang, { dateStyle: 'short', timeStyle: 'short' }) })}</Alert>
          <p>{t('location.panel.link')}</p>
          <p className="code-box" dir="ltr">
            {`${window.location.origin}/location/${created.viewerToken}`}
          </p>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={copyLink}>
              {t('location.panel.copy')}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={stop}>
              {t('location.panel.stop')}
            </button>
          </div>
          {copied && <p className="hint">{t('location.panel.copied')}</p>}
          <p className="hint">{t('location.panel.updatesOpen')}</p>
          {noGeo && <Alert type="error">{t('location.panel.noGeo')}</Alert>}
        </>
      )}
    </div>
  );
}