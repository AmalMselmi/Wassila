//the batch history, shared by the producer’s page and the public page

import { useTranslation } from 'react-i18next';
import { formatDate } from '../../utils/format.js';

export default function EventTimeline({ events }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;

  return (
    <ol className="timeline">
      {events.map((event, index) => (
        <li key={`${event.type}-${index}`}>
          <strong>{t(`eventTypes.${event.type}`)}</strong>
          <span className="hint"> · {formatDate(event.occurredAt, lang)}</span>
          {event.location?.governorate && (
            <span className="hint"> · {t(`governorates.${event.location.governorate}`)}</span>
          )}
          {event.description && <p>{event.description}</p>}
          {event.changedFields?.length > 0 && (
            <p className="hint">
              {t('batches.changedFields', {
                fields: event.changedFields.map((field) => t(`batchFields.${field}`)).join(', '),
              })}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}