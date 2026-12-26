import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Alert from '../../components/common/Alert.jsx';
import Pagination from '../../components/common/Pagination.jsx';
import { fetchNotifications, markAllNotificationsRead, markNotificationRead } from '../../services/notifications.js';
import { errorCode } from '../../utils/errors.js';
import { formatDate } from '../../utils/format.js';
import { describeNotification } from './describe.js';

export default function NotificationsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage;
  const navigate = useNavigate();
  const [query, setQuery] = useState({ unread: false, page: 1 });
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let active = true;
    fetchNotifications({ page: query.page, limit: 20, unread: query.unread ? 'true' : '' })
      .then((data) => {
        if (active) setState({ loading: false, data, error: null });
      })
      .catch((error) => {
        if (active) setState({ loading: false, data: null, error: errorCode(error) });
      });
    return () => {
      active = false;
    };
  }, [query]);

  function update(next) {
    setState((current) => ({ ...current, loading: true }));
    setQuery(next);
  }

  const patchItems = (change) =>
    setState((current) => ({ ...current, data: { ...current.data, items: current.data.items.map(change) } }));

  async function open(notification) {
    if (!notification.read) {
      await markNotificationRead(notification.id).catch(() => {});
      patchItems((item) => (item.id === notification.id ? { ...item, read: true } : item));
    }
    if (notification.link) navigate(notification.link);
  }

  async function markAll() {
    await markAllNotificationsRead().catch(() => {});
    patchItems((item) => ({ ...item, read: true }));
  }

  const items = state.data?.items ?? [];

  return (
    <section>
      <div className="row">
        <h1>{t('notifications.title')}</h1>
        <button type="button" className="btn btn-secondary" onClick={markAll} disabled={items.every((item) => item.read)}>
          {t('notifications.markAll')}
        </button>
      </div>

      <label className="checkbox">
        <input type="checkbox" checked={query.unread} onChange={(event) => update({ unread: event.target.checked, page: 1 })} />
        <span>{t('notifications.unreadOnly')}</span>
      </label>

      {state.error && <Alert type="error">{t(`errors.${state.error}`, { defaultValue: t('errors.UNKNOWN') })}</Alert>}
      {state.loading && !state.data && <p className="muted">{t('common.loading')}</p>}
      {state.data && items.length === 0 && <p className="muted">{t('notifications.empty')}</p>}

      <ul className="list">
        {items.map((notification) => (
          <li key={notification.id} className={notification.read ? 'card' : 'card unread'}>
            <p>{describeNotification(t, notification)}</p>
            <p className="hint">
              {formatDate(notification.createdAt, lang, { dateStyle: 'medium', timeStyle: 'short' })}
              {!notification.read && ` · ${t('notifications.unread')}`}
            </p>
            {(notification.link || !notification.read) && (
              <button type="button" className="btn-link" onClick={() => open(notification)}>
                {t('notifications.open')}
              </button>
            )}
          </li>
        ))}
      </ul>

      {state.data && items.length > 0 && (
        <Pagination page={state.data.pagination.page} pages={state.data.pagination.pages} total={state.data.pagination.total} onChange={(page) => update({ ...query, page })} />
      )}
    </section>
  );
}