import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import HomePage from './pages/HomePage';
import ProductPage from './pages/ProductPage';
import WalletPage from './pages/WalletPage';
import OrdersPage from './pages/OrdersPage';
import TrackOrderPage from './pages/TrackOrderPage';
import DashboardPage from './pages/DashboardPage';
import QueriesPage from './pages/QueriesPage';
import ContactPage from './pages/ContactPage';
import AuthPage from './pages/AuthPage';
import ApiDocsPage from './pages/ApiDocsPage';
import AdminPage from './pages/AdminPage';
import ErrorPage from './pages/ErrorPage';
import { AboutPage, PrivacyPolicyPage, RefundPolicyPage, TermsPage } from './pages/LegalPages';
import './styles/onetopup-theme.css';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/index.html" element={<Navigate to="/" replace />} />
        <Route path="/product/:id" element={<ProductPage />} />
        <Route path="/product.html" element={<ProductPage />} />
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/wallet.html" element={<Navigate to="/wallet" replace />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders.html" element={<Navigate to="/orders" replace />} />
        <Route path="/track-order" element={<TrackOrderPage />} />
        <Route path="/track-order.html" element={<Navigate to="/track-order" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/dashboard.html" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<AuthPage defaultMode="login" />} />
        <Route path="/signin" element={<Navigate to="/login" replace />} />
        <Route path="/register" element={<AuthPage defaultMode="register" />} />
        <Route path="/signup" element={<Navigate to="/register" replace />} />
        <Route path="/queries" element={<QueriesPage />} />
        <Route path="/queries.html" element={<Navigate to="/queries" replace />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/contact.html" element={<Navigate to="/contact" replace />} />
        <Route path="/api-service" element={<ApiDocsPage />} />
        <Route path="/api-service.html" element={<Navigate to="/api-service" replace />} />
        <Route path="/api-docs" element={<Navigate to="/api-service" replace />} />
        <Route path="/api-docs.html" element={<Navigate to="/api-service" replace />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/about.html" element={<Navigate to="/about" replace />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/terms.html" element={<Navigate to="/terms" replace />} />
        <Route path="/refund-policy" element={<RefundPolicyPage />} />
        <Route path="/refund-policy.html" element={<Navigate to="/refund-policy" replace />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/privacy-policy.html" element={<Navigate to="/privacy-policy" replace />} />
        <Route path="/404" element={<ErrorPage code="404" />} />
        <Route path="*" element={<ErrorPage code="404" />} />
      </Route>
      <Route path="/admin/*" element={<AdminPage />} />
      <Route path="/admin.html" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
