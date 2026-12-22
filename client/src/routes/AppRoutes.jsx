import { Route, Routes } from 'react-router-dom';
import Layout from '../components/layout/Layout.jsx';
import RequireAuth from './RequireAuth.jsx';
import RequireRole from './RequireRole.jsx';
import PublicOnly from './PublicOnly.jsx';
import HomePage from '../pages/HomePage.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';
import LoginPage from '../features/auth/LoginPage.jsx';
import AccountPage from '../features/auth/AccountPage.jsx';
import RegisterPage from '../features/auth/RegisterPage.jsx';
import VerifyPhonePage from '../features/auth/VerifyPhonePage.jsx';
import ForgotPasswordPage from '../features/auth/ForgotPasswordPage.jsx';
import ResetPasswordPage from '../features/auth/ResetPasswordPage.jsx';
import AdminPage from '../features/admin/AdminPage.jsx';

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="login" element={<LoginPage />} />

        {/* Only for visitors who are not signed in */}
        <Route element={<PublicOnly />}>
          <Route path="register" element={<RegisterPage />} />
          <Route path="verify-phone" element={<VerifyPhonePage />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
        </Route>

        {/* Only for signed-in users */}
        <Route element={<RequireAuth />}>
          <Route path="account" element={<AccountPage />} />

          {/* Only for administrators (the server checks this too) */}
          <Route element={<RequireRole roles={['admin']} />}>
            <Route path="admin" element={<AdminPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}