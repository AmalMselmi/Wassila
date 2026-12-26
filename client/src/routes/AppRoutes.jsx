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
import TripsPage from '../features/mobility/TripsPage.jsx';
import TripFormPage from '../features/mobility/TripFormPage.jsx';
import TripPage from '../features/mobility/TripPage.jsx';
import RequestsPage from '../features/mobility/RequestsPage.jsx';
import RequestPage from '../features/mobility/RequestPage.jsx';
import SafetyPage from '../features/mobility/SafetyPage.jsx';
import LocationViewPage from '../features/mobility/LocationViewPage.jsx';
import CommunityPage from '../features/community/CommunityPage.jsx';
import PostFormPage from '../features/community/PostFormPage.jsx';
import PostPage from '../features/community/PostPage.jsx';
import ResourcesPage from '../features/resources/ResourcesPage.jsx';
import ResourceFormPage from '../features/resources/ResourceFormPage.jsx';
import ResourcePage from '../features/resources/ResourcePage.jsx';
import VerifyIdentityPage from '../features/resources/VerifyIdentityPage.jsx';
import NotificationsPage from '../features/notifications/NotificationsPage.jsx';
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
        <Route path="location/:token" element={<LocationViewPage />} />
        <Route path="batches" element={<BatchesPage />} />
        <Route path="batches/new" element={<BatchFormPage />} />
        <Route path="batches/:id" element={<BatchPage />} />
        <Route path="batches/:id/edit" element={<BatchFormPage />} />
        <Route path="harvests" element={<HarvestsPage />} />
        <Route path="harvests/new" element={<HarvestFormPage />} />
        <Route path="harvests/:id" element={<HarvestPage />} />
        <Route path="harvests/:id/edit" element={<HarvestFormPage />} />
        <Route path="trips" element={<TripsPage />} />
        <Route path="trips/:id" element={<TripPage />} />
        <Route path="trip-requests" element={<RequestsPage />} />
        <Route path="trip-requests/:id" element={<RequestPage />} />
        <Route path="safety" element={<SafetyPage />} />
        <Route path="community" element={<CommunityPage />} />
        <Route path="community/new" element={<PostFormPage />} />
        <Route path="community/:id" element={<PostPage />} />
        <Route path="community/:id/edit" element={<PostFormPage />} />
        <Route path="resources" element={<ResourcesPage />} />
        <Route path="resources/new" element={<ResourceFormPage />} />
        <Route path="resources/:id" element={<ResourcePage />} />
        <Route path="verification" element={<VerifyIdentityPage />} />
        {/* Only transporters publish trips (the server checks this too) */}
        <Route element={<RequireRole roles={['transporter']} />}>
          <Route path="trips/new" element={<TripFormPage />} />
        </Route>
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
          <Route path="notifications" element={<NotificationsPage />} />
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