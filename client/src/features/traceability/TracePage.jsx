import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import FormField from '../../components/forms/FormField.jsx';
import { fetchTrace } from '../../services/batches.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import EventTimeline from './EventTimeline.jsx';

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{10}$/;

function TraceLookup() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);

  function handleSubmit(event) {
    event.preventDefault();
    if (!CODE_PATTERN.test(code)) {
      setError(t('trace.invalidCode'));
      return;
    }
    navigate(`/trace/${code}`);
  }

  return (
    <section className="narrow">
      <h1>{t('trace.title')}</h1>
      <p>{t('trace.intro')}</p>
      <form onSubmit={handleSubmit} noValidate>
        <FormField
          id="code"
          label={t('trace.codeLabel')}
          error={error}
          type="text"
          dir="ltr"
          maxLength={10}
          autoComplete="off"
          autoCapitalize="characters"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase().replace(/\s/g, ''))}
        />
        <button type="submit" className="btn">
          {t('trace.lookup')}
        </button>
      </form>
    </section>
  );
}

function TraceResult({ code }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const [state, setState] = useState({ loading: true, trace: null, error: null });

  useEffect(() => {
    let active = true;
    fetchTrace(code)
      .then((trace) => {
        if (active) setState({ loading: false, trace, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, trace: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [code]);

  if (state.loading) return <p className="muted">{t('common.loading')}</p>;
  if (state.error) {
    return <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>;
  }

  const { trace } = state;
  return (
    <section className="stack">
      <Alert type="info">{t('trace.notice')}</Alert>
      <h1>{trace.productName}</h1>
      <p className="hint" dir="ltr">
        {t('batches.code', { code: trace.code })}
      </p>

      <dl className="details">
        <dt>{t('trace.origin')}</dt>
        <dd>
          {t(`governorates.${trace.origin.governorate}`)}
          {trace.origin.locality && ` · ${trace.origin.locality}`}
        </dd>
        <dt>{t('trace.harvestDate')}</dt>
        <dd>{formatDate(trace.harvestDate, lang)}</dd>
        <dt>{t('trace.quantity')}</dt>
        <dd>
          {trace.quantity.amount} {t(`units.${trace.quantity.unit}`)}
        </dd>
        <dt>{t('trace.production')}</dt>
        <dd>
          {t(`productionMethods.${trace.production.method}`)}
          {trace.production.practices && ` · ${trace.production.practices}`}
        </dd>
        <dt>{t('trace.producer')}</dt>
        <dd>
          {trace.producer.displayName ?? trace.producer.username} · {t(`governorates.${trace.producer.governorate}`)}
          {trace.producer.identityVerified && <span className="badge badge-success">{t('market.verified')}</span>}
        </dd>
      </dl>

      <h2>{t('trace.history')}</h2>
      <EventTimeline events={trace.events} />
    </section>
  );
}

export default function TracePage() {
  const { code } = useParams();
  return code ? <TraceResult code={code} /> : <TraceLookup />;
}