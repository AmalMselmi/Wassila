import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import {
  cancelHarvest,
  completeHarvest,
  fetchHarvest,
  joinHarvest,
  leaveHarvest,
} from '../../services/harvests.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';

export default function HarvestPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  const [state, setState] = useState({ loading: true, harvest: null, error: null });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    let active = true;
    fetchHarvest(id)
      .then((harvest) => {
        if (active) setState({ loading: false, harvest, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, harvest: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { harvest } = state;
  const isOpen = harvest.status === 'open';
  const canJoin = isOpen && !harvest.isMine && !harvest.joined && !harvest.isPast && harvest.spotsLeft > 0;

  async function run(work) {
    setBusy(true);
    setActionError(null);
    try {
      setState({ loading: false, harvest: await work(), error: null });
    } catch (error) {
      setActionError(errorCode(error));
    } finally {
      setBusy(false);
    }
  }

  function handleCancel() {
    if (window.confirm(t('harvests.detail.confirmCancel'))) run(() => cancelHarvest(id));
  }

  return (
    <section className="stack">
      <div className="row">
        <h1>{harvest.title}</h1>
        <StatusBadge kind="harvest" status={harvest.status} />
      </div>

      {harvest.description && <p>{harvest.description}</p>}

      <dl className="details">
        <dt>{t('harvests.detail.when')}</dt>
        <dd>{formatDate(harvest.startsAt, lang, { dateStyle: 'full', timeStyle: 'short' })}</dd>
        <dt>{t('harvests.detail.where')}</dt>
        <dd>
          {t(`governorates.${harvest.governorate}`)}
          {harvest.locality && ` · ${harvest.locality}`}
        </dd>
        <dt>{t('harvests.detail.crop')}</dt>
        <dd>{harvest.crop}</dd>
        {harvest.expectedQuantity && (
          <>
            <dt>{t('harvests.detail.expected')}</dt>
            <dd>
              {harvest.expectedQuantity.amount} {t(`units.${harvest.expectedQuantity.unit}`)}
            </dd>
          </>
        )}
        <dt>{t('harvests.detail.organizer')}</dt>
        <dd>{harvest.organizer?.displayName ?? harvest.organizer?.username}</dd>
      </dl>

      <p>
        {t('harvests.spots', { spots: harvest.spotsLeft })} · {t('harvests.participants', { total: harvest.participantCount })}
        {harvest.transportNeeded && <span className="badge badge-info">{t('harvests.transportNeeded')}</span>}
      </p>

      {actionError && <Alert type="error">{t(`errors.${actionError}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {/* ---------------- helpers ---------------- */}
      {!harvest.isMine && (
        <div className="stack">
          {harvest.joined && <Alert type="success">{t('harvests.detail.joined')}</Alert>}
          {canJoin && (
            <button type="button" className="btn" disabled={busy} onClick={() => run(() => joinHarvest(id))}>
              {t('harvests.detail.join')}
            </button>
          )}
          {harvest.joined && isOpen && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => leaveHarvest(id))}>
              {t('harvests.detail.leave')}
            </button>
          )}
          {isOpen && !harvest.joined && !harvest.isPast && harvest.spotsLeft === 0 && (
            <p className="muted">{harvest.helpersNeeded === 0 ? t('harvests.detail.noHelpers') : t('harvests.detail.full')}</p>
          )}
          {isOpen && !harvest.joined && harvest.isPast && <p className="muted">{t('harvests.detail.started')}</p>}
        </div>
      )}

      {/* ---------------- the organizer ---------------- */}
      {harvest.isMine && (
        <div className="stack">
          <p className="hint">{t('harvests.detail.yours')}</p>
          {isOpen && (
            <div className="actions">
              <Link to={`/harvests/${id}/edit`} className="btn btn-secondary">
                {t('harvests.detail.edit')}
              </Link>
              {harvest.isPast && (
                <button type="button" className="btn" disabled={busy} onClick={() => run(() => completeHarvest(id))}>
                  {t('harvests.detail.complete')}
                </button>
              )}
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleCancel}>
                {t('harvests.detail.cancel')}
              </button>
            </div>
          )}

          <h2>{t('harvests.detail.participantsTitle')}</h2>
          {harvest.participants?.length === 0 && <p className="muted">{t('harvests.detail.noParticipants')}</p>}
          <ul className="list">
            {harvest.participants?.map((participant) => (
              <li key={participant.id}>
                {participant.displayName ?? participant.username} · {t(`governorates.${participant.governorate}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}