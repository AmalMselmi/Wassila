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
import MarketPage from '../features/market/MarketPage.jsx';
import ProductPage from '../features/market/ProductPage.jsx';
import MyProductsPage from '../features/market/MyProductsPage.jsx';
import ProductFormPage from '../features/market/ProductFormPage.jsx';
import OrdersPage from '../features/orders/OrdersPage.jsx';
import OrderPage from '../features/orders/OrderPage.jsx';
import DemandsPage from '../features/groupsales/DemandsPage.jsx';
import DemandFormPage from '../features/groupsales/DemandFormPage.jsx';
import DemandPage from '../features/groupsales/DemandPage.jsx';
import TracePage from '../features/traceability/TracePage.jsx';
import BatchesPage from '../features/traceability/BatchesPage.jsx';
import BatchFormPage from '../features/traceability/BatchFormPage.jsx';
import BatchPage from '../features/traceability/BatchPage.jsx';
import HarvestsPage from '../features/harvests/HarvestsPage.jsx';
import HarvestFormPage from '../features/harvests/HarvestFormPage.jsx';
import HarvestPage from '../features/harvests/HarvestPage.jsx';

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="login" element={<LoginPage />} />

        {/* Public: anyone can browse the market */}
        <Route path="market" element={<MarketPage />} />
        <Route path="market/:id" element={<ProductPage />} />
        <Route path="trace" element={<TracePage />} />
        <Route path="trace/:code" element={<TracePage />} />
        <Route path="batches" element={<BatchesPage />} />
        <Route path="batches/new" element={<BatchFormPage />} />
        <Route path="batches/:id" element={<BatchPage />} />
        <Route path="batches/:id/edit" element={<BatchFormPage />} />
        <Route path="harvests" element={<HarvestsPage />} />
        <Route path="harvests/new" element={<HarvestFormPage />} />
        <Route path="harvests/:id" element={<HarvestPage />} />
        <Route path="harvests/:id/edit" element={<HarvestFormPage />} />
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

          {/* Members and transporters trade (the server checks this too) */}
          <Route element={<RequireRole roles={['member', 'transporter']} />}>
            <Route path="my-products" element={<MyProductsPage />} />
            <Route path="my-products/new" element={<ProductFormPage />} />
            <Route path="my-products/:id/edit" element={<ProductFormPage />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="orders/:id" element={<OrderPage />} />
            <Route path="group-sales" element={<DemandsPage />} />
            <Route path="group-sales/new" element={<DemandFormPage />} />
            <Route path="group-sales/:id" element={<DemandPage />} />
            <Route path="batches" element={<BatchesPage />} />
            <Route path="batches/new" element={<BatchFormPage />} />
            <Route path="batches/:id" element={<BatchPage />} />
            <Route path="batches/:id/edit" element={<BatchFormPage />} />
            <Route path="harvests" element={<HarvestsPage />} />
            <Route path="harvests/new" element={<HarvestFormPage />} />
            <Route path="harvests/:id" element={<HarvestPage />} />
            <Route path="harvests/:id/edit" element={<HarvestFormPage />} />
          </Route>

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