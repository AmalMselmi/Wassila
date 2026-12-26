import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth.js';
import LanguageSwitcher from './LanguageSwitcher.jsx';
import NotificationBell from '../../features/notifications/NotificationBell.jsx';

// Links for members and transporters (administrators moderate, they do not trade).
const tradeLinks = [
  ['/my-products', 'nav.myProducts'],
  ['/orders', 'nav.orders'],
  ['/group-sales', 'nav.groupSales'],
  ['/batches', 'nav.batches'],
  ['/harvests', 'nav.harvests'],
  ['/trips', 'nav.trips'],
  ['/trip-requests', 'nav.requests'],
  ['/safety', 'nav.safety'],
  ['/community', 'nav.community'],
  ['/resources', 'nav.resources'],
  ['/verification', 'nav.verification'],
];

export default function Layout() {
  const { t } = useTranslation();
  const { status, user, logout } = useAuth();
  const navigate = useNavigate();
  const isTrader = status === 'authenticated' && user?.role !== 'admin';

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  return (
    <>
      <header className="site-header">
        <Link to="/" className="brand">
          {t('app.name')}
        </Link>

        <nav className="site-nav" aria-label={t('nav.main')}>
          <NavLink to="/" end>
            {t('nav.home')}
          </NavLink>
          <NavLink to="/market">{t('nav.market')}</NavLink>
          <NavLink to="/trace">{t('nav.trace')}</NavLink>
          {isTrader &&
            tradeLinks.map(([to, label]) => (
              <NavLink key={to} to={to}>
                {t(label)}
              </NavLink>
            ))}
          {status === 'authenticated' && <NavLink to="/account">{t('nav.account')}</NavLink>}
          {status === 'authenticated' && <NotificationBell />}
          {user?.role === 'admin' && <NavLink to="/admin">{t('nav.admin')}</NavLink>}
          {status === 'anonymous' && <NavLink to="/login">{t('nav.login')}</NavLink>}
          {status === 'anonymous' && <NavLink to="/register">{t('nav.register')}</NavLink>}
          {status === 'authenticated' && (
            <button type="button" className="btn-link" onClick={handleLogout}>
              {t('nav.logout')}
            </button>
          )}
        </nav>

        <LanguageSwitcher />
      </header>

      <main className="container">
        <Outlet />
      </main>
    </>
  );
}