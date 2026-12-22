import { Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';
import ForbiddenPage from '../pages/ForbiddenPage.jsx';

export default function RequireRole({ roles }) {
  const { user } = useAuth();
  return roles.includes(user?.role) ? <Outlet /> : <ForbiddenPage />;
}