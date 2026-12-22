import { Navigate, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../hooks/useAuth.js';

export default function PublicOnly() {
  const { t } = useTranslation();
  const { status } = useAuth();

  if (status === 'loading') return <p className="muted">{t('common.loading')}</p>;
  if (status === 'authenticated') return <Navigate to="/account" replace />;
  return <Outlet />;
}