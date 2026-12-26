import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { fetchUnreadCount } from '../../services/notifications.js';

export default function NotificationBell() {
  const { t } = useTranslation();
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      fetchUnreadCount()
        .then((value) => {
          if (active) setCount(value);
        })
        .catch(() => {});
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <Link to="/notifications" className="bell" aria-label={count > 0 ? t('notifications.bell', { count }) : t('notifications.bellNone')}>
      <span aria-hidden="true">🔔</span>
      {count > 0 && <span className="bell-count">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}