import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import QrImage from '../../components/common/QrImage.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { fetchTripRequest, requestAction } from '../../services/mobility.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import { RatingForm, ReportForm } from './RequestForms.jsx';
import { requestSummary, routeLabel } from './labels.js';

export default function RequestPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  const [state, setState] = useState({ loading: true, request: null, error: null });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [rated, setRated] = useState(false);

  useEffect(() => {
    let active = true;
    fetchTripRequest(id)
      .then((request) => {
        if (active) setState({ loading: false, request, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, request: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { request } = state;
  const isTransporter = request.myRole === 'transporter';
  const accepted = request.status === 'accepted';
  const tripOpen = ['scheduled', 'in_progress'].includes(request.trip?.status);
  const confirmation = request.confirmation;
  const counterpart = request.counterpart;

  async function run(work) {
    setBusy(true);
    setActionError(null);
    try {
      setState({ loading: false, request: await work(), error: null });
    } catch (error) {
      setActionError(errorCode(error));
    } finally {
      setBusy(false);
    }
  }

  const canCancel = tripOpen && (isTransporter ? accepted : ['pending', 'accepted'].includes(request.status));

  return (
    <section className="stack">
      <div className="row">
        <h1>{request.trip ? routeLabel(t, request.trip) : t('requests.title')}</h1>
        <StatusBadge kind="request" status={request.status} />
      </div>

      <dl className="details">
        <dt>{t('requests.detail.counterpart')}</dt>
        <dd>
          {counterpart?.displayName ?? counterpart?.username}
          {counterpart?.phone && (
            <>
              {' · '}
              <a href={`tel:${counterpart.phone}`} dir="ltr">
                {counterpart.phone}
              </a>
            </>
          )}
        </dd>
        <dt>{t('trips.detail.departure')}</dt>
        <dd>{request.trip && formatDate(request.trip.departureAt, lang, { dateStyle: 'full', timeStyle: 'short' })}</dd>
        <dt>{t('trips.detail.requestTitle')}</dt>
        <dd>
          {requestSummary(t, request)}
          {request.cargoDescription && ` · ${request.cargoDescription}`}
          {request.pickupLocality && ` · ${request.pickupLocality}`}
        </dd>
        {request.message && (
          <>
            <dt>{t('trips.detail.message')}</dt>
            <dd>{request.message}</dd>
          </>
        )}
      </dl>

      {!counterpart?.phone && ['pending'].includes(request.status) && <p className="hint">{t('requests.detail.phoneAfterAccept')}</p>}
      {request.status === 'refused' && request.refusalReason && (
        <p className="hint">{t('requests.detail.refusedWith', { reason: request.refusalReason })}</p>
      )}

      {request.vehicle && (
        <div className="card">
          <h2>{t('requests.detail.vehicle')}</h2>
          <p>
            {request.vehicle.type && t(`vehicleTypes.${request.vehicle.type}`)}
            {request.vehicle.model && ` · ${request.vehicle.model}`}
          </p>
          {request.vehicle.plateNumber && (
            <p>
              {t('requests.detail.plate')} : <strong dir="ltr">{request.vehicle.plateNumber}</strong>
            </p>
          )}
        </div>
      )}

      {actionError && <Alert type="error">{t(`errors.${actionError}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}

      {isTransporter && request.status === 'pending' && (
        <>
          <FormField id="refuseReason" label={t('requests.detail.refuseReason')} type="text" value={reason} onChange={(event) => setReason(event.target.value)} />
          <div className="actions">
            <button type="button" className="btn" disabled={busy} onClick={() => run(() => requestAction(id, 'accept'))}>
              {t('requests.detail.accept')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={() => run(() => requestAction(id, 'refuse', reason.trim() ? { reason: reason.trim() } : undefined))}
            >
              {t('requests.detail.refuse')}
            </button>
          </div>
        </>
      )}

      {canCancel && (
        <p>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => requestAction(id, 'cancel'))}>
            {t('requests.detail.cancel')}
          </button>
        </p>
      )}

      {accepted && (
        <div className="card stack">
          <h2>{t('requests.detail.confirmTitle')}</h2>
          <p className="hint">{t('requests.detail.confirmHelp')}</p>
          {confirmation?.confirmed && <Alert type="success">{t('requests.detail.bothConfirmed')}</Alert>}
          {confirmation && !confirmation.confirmed && confirmation.mine && (
            <p>
              {t('requests.detail.confirmedByMe')} {t('requests.detail.waitingOther')}
            </p>
          )}
          {tripOpen && confirmation && !confirmation.mine && (
            <button type="button" className="btn" disabled={busy} onClick={() => run(() => requestAction(id, 'confirm'))}>
              {t('requests.detail.confirm')}
            </button>
          )}

          <h3>{t('requests.detail.qrTitle')}</h3>
          <QrImage value={`${window.location.origin}/trip-requests/${request.id}`} alt={t('requests.detail.qrAlt')} />
        </div>
      )}

      {request.canRate && !rated && (
        <RatingForm
          requestId={request.id}
          onDone={async () => {
            setRated(true);
            setState({ loading: false, request: await fetchTripRequest(id), error: null });
          }}
        />
      )}
      {rated && <Alert type="success">{t('rating.done')}</Alert>}

      {(accepted || request.trip?.status === 'completed') && counterpart && (
        <>
          {!showReport && (
            <button type="button" className="btn-link" onClick={() => setShowReport(true)}>
              {t('report.open')}
            </button>
          )}
          {showReport && <ReportForm tripId={request.tripId} reportedUserId={counterpart.id} />}
        </>
      )}

      <p>
        <Link to={`/trips/${request.tripId}`}>{t('requests.detail.trip')}</Link>
      </p>
    </section>
  );
}