import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { adminRequest, setAdminToken } from '../api/admin';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ErrorPage from './ErrorPage';
import { DashboardSkeleton } from '../components/Skeleton';
import '../styles/admin.css';
import AdminOverviewTab from './admin/AdminOverviewTab';
import AdminOrdersTab from './admin/AdminOrdersTab';
import AdminProductsTab from './admin/AdminProductsTab';
import AdminProductEditorPage from './admin/AdminProductEditorPage';
import AdminPriceSyncTab from './admin/AdminPriceSyncTab';
import AdminUsersTab from './admin/AdminUsersTab';
import AdminDepositsTab from './admin/AdminDepositsTab';
import AdminCouponsTab from './admin/AdminCouponsTab';
import AdminTopixTab from './admin/AdminTopixTab';
import AdminSettingsTab from './admin/AdminSettingsTab';
import AdminLogsTab from './admin/AdminLogsTab';

const ADMIN_TABS = [
  { id: 'overview', label: '📊 Overview' },
  { id: 'orders', label: '📦 Orders Management' },
  { id: 'products', label: '🎮 Products & Catalog' },
  { id: 'pricesync', label: '🔄 Price Sync' },
  { id: 'users', label: '👥 Users & Wallets' },
  { id: 'deposits', label: '💳 Credits & Tickets' },
  { id: 'coupons', label: '🎟️ Coupons & Promos' },
  { id: 'topix', label: '🌐 Wholesale Gateway' },
  { id: 'settings', label: '⚙️ Settings' },
  { id: 'logs', label: '📜 Audit Logs' },
];

export default function AdminPage() {
  const { user, authLoading, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [authenticated, setAuthenticated] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Overview / Telemetry shared state
  const [overviewStats, setOverviewStats] = useState(null);
  const [recentOrders, setRecentOrders] = useState([]);
  const [telemetry, setTelemetry] = useState(null);
  const [topixMonitor, setTopixMonitor] = useState(null);

  // Order Inspector / Status modal shared across Overview & Orders
  const [inspectedOrderDetail, setInspectedOrderDetail] = useState(null);
  const [statusModalOrderId, setStatusModalOrderId] = useState(null);
  const [priceSyncScope, setPriceSyncScope] = useState('all');

  const handleUnauthorized = useCallback(() => {
    setAuthenticated(false);
    setCheckingAuth(false);
  }, []);

  const handleEditorBack = useCallback(() => {
    setActiveTab('products');
    navigate('/admin');
  }, [navigate]);

  const loadTelemetry = useCallback(
    async (manual = false) => {
      try {
        const res = await adminRequest('/api/admin/telemetry', {}, { onUnauthorized: handleUnauthorized });
        if (res.success && res.telemetry) {
          setTelemetry(res.telemetry);
          if (res.telemetry?.topix?.monitor) setTopixMonitor(res.telemetry.topix.monitor);
          if (manual) showToast('✓ Live store performance refreshed!', 'pink');
        }
      } catch {
        // Ignore
      }
    },
    [handleUnauthorized, showToast]
  );

  const loadTopixLiveStatus = useCallback(async () => {
    try {
      const res = await adminRequest('/api/admin/topix/live-status', {}, { onUnauthorized: handleUnauthorized });
      if (res?.success && res.monitor) {
        setTopixMonitor(res.monitor);
      }
    } catch {
      // Ignore silent poll errors
    }
  }, [handleUnauthorized]);

  const handlePingTopix = useCallback(async () => {
    try {
      const res = await adminRequest('/api/admin/topix/ping', { method: 'POST' }, { onUnauthorized: handleUnauthorized });
      if (res?.monitor) setTopixMonitor(res.monitor);
      if (res?.success) {
        showToast(`✓ Topix API live (${res.pingMs}ms)`, 'pink');
      } else {
        showToast(res?.message || res?.error || 'Topix ping reported an issue', 'error');
      }
    } catch (err) {
      showToast(err?.message || 'Topix test request failed', 'error');
    }
  }, [handleUnauthorized, showToast]);

  const loadOverview = useCallback(async () => {
    loadTelemetry(false);
    try {
      const res = await adminRequest('/api/admin/overview', {}, { onUnauthorized: handleUnauthorized });
      if (res.success) {
        setOverviewStats(res.stats);
        setRecentOrders(res.recentOrders || []);
        if (res.topixMonitor) setTopixMonitor(res.topixMonitor);
      }
    } catch {
      // Handled via unauthorized
    }
  }, [handleUnauthorized, loadTelemetry]);

  const handleEditorSaved = useCallback(() => {
    loadOverview();
    setActiveTab('products');
    navigate('/admin');
  }, [loadOverview, navigate]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !user.isAdmin) {
      setAuthenticated(false);
      setCheckingAuth(false);
      return;
    }

    let cancelled = false;
    setCheckingAuth(true);
    async function init() {
      try {
        await adminRequest('/api/admin/me', {}, { onUnauthorized: handleUnauthorized });
        if (!cancelled) {
          setAuthenticated(true);
          setCheckingAuth(false);
          loadOverview();
        }
      } catch {
        if (!cancelled) {
          setAuthenticated(false);
          setCheckingAuth(false);
        }
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, handleUnauthorized, loadOverview]);

  async function handleLogout() {
    try {
      await adminRequest('/api/admin/logout', { method: 'POST' }, {});
    } catch {
      // Ignore
    }
    setAdminToken('');
    await logout();
    navigate('/');
  }

  async function inspectOrder(orderId) {
    try {
      const data = await adminRequest(`/api/admin/orders/${orderId}/details`, {}, { onUnauthorized: handleUnauthorized });
      if (data.success && data.order) {
        setInspectedOrderDetail(data);
        setActiveTab('orders');
      } else {
        showToast('Could not load order details', 'error');
      }
    } catch (err) {
      if (err.message !== 'Unauthorized') showToast('Failed to inspect order', 'error');
    }
  }

  async function refundOrder(orderId) {
    if (!window.confirm(`Refund order ${orderId} back to the user's USDT wallet?`)) return;
    try {
      const res = await adminRequest(`/api/admin/orders/${orderId}/refund`, { method: 'POST' }, { onUnauthorized: handleUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        loadOverview();
        if (inspectedOrderDetail?.order?.orderId === orderId) inspectOrder(orderId);
      } else {
        showToast(res.error || 'Refund failed', 'error');
      }
    } catch {
      showToast('Refund error', 'error');
    }
  }

  const pathAfterAdmin = location.pathname.replace(/^\/admin\/?/, '');
  const isNewProductRoute = pathAfterAdmin === 'products/new';
  const editMatch = pathAfterAdmin.match(/^products\/([^/]+)$/);
  const isEditProductRoute = Boolean(editMatch && editMatch[1] !== 'new');
  const editingGameId = isEditProductRoute ? decodeURIComponent(editMatch[1]) : '';
  const isProductEditorRoute = isNewProductRoute || isEditProductRoute;

  const activeNavTab = isProductEditorRoute ? 'products' : activeTab;
  const activeTitle = isNewProductRoute
    ? '➕ Add New Product'
    : isEditProductRoute
    ? `✏️ Edit Product (${editingGameId})`
    : ADMIN_TABS.find((t) => t.id === activeTab)?.label || 'Admin Panel';
  const topixBal = overviewStats?.topixBalance ?? telemetry?.topix?.balance;

  if (authLoading || (user?.isAdmin && checkingAuth)) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--butter-cream-bg)', padding: '2rem 1rem' }}>
        <DashboardSkeleton />
      </div>
    );
  }

  if (!user || !user.isAdmin || !authenticated) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--butter-cream-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <ErrorPage code="404" />
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <div className={`admin-sidebar-backdrop ${sidebarOpen ? 'open' : ''}`} onClick={() => setSidebarOpen(false)} />

      <aside className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="admin-sidebar-head">
          <Link to="/" className="brand-link">
            <span className="brand-title" style={{ fontSize: '1.2rem' }}>
              1Topup<span className="pink-text">Admin</span>
            </span>
          </Link>
        </div>

        <nav className="admin-nav-list">
          {ADMIN_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`admin-nav-btn ${activeNavTab === t.id ? 'active' : ''}`}
              onClick={() => {
                if (isProductEditorRoute) navigate('/admin');
                setActiveTab(t.id);
                setSidebarOpen(false);
              }}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="admin-sidebar-foot">
          <Link to="/" className="neu-btn" style={{ fontSize: '0.82rem' }}>
            🏠 Back to Storefront
          </Link>
          <button type="button" className="neu-btn" style={{ fontSize: '0.82rem', color: '#DC2626' }} onClick={handleLogout}>
            🚪 Logout
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              type="button"
              className="neu-btn admin-mobile-menu-btn"
              style={{ padding: '0.45rem 0.7rem' }}
              onClick={() => setSidebarOpen((v) => !v)}
            >
              ☰
            </button>
            <h1 className="admin-topbar-title">{activeTitle}</h1>
          </div>
          <div className="admin-topbar-right">
            <span className="admin-pill">🟢 Storefront Engine Live</span>
            <span className="admin-pill">
              Topix Bal: {topixBal !== undefined && topixBal !== null ? `${Number(topixBal).toFixed(2)} USD` : '--'}
            </span>
          </div>
        </header>

        <div className="admin-content">
          {checkingAuth ? (
            <div className="admin-card" style={{ textAlign: 'center', padding: '2.5rem' }}>
              Checking admin session...
            </div>
          ) : authenticated ? (
            isProductEditorRoute ? (
              <AdminProductEditorPage
                mode={isNewProductRoute ? 'create' : 'edit'}
                gameId={editingGameId}
                onUnauthorized={handleUnauthorized}
                onBack={handleEditorBack}
                onSaved={handleEditorSaved}
              />
            ) : (
            <>
              {activeTab === 'overview' && (
                <AdminOverviewTab
                  overviewStats={overviewStats}
                  telemetry={telemetry}
                  topixMonitor={topixMonitor}
                  recentOrders={recentOrders}
                  onRefreshTelemetry={() => loadTelemetry(true)}
                  onRefreshTopixStatus={loadTopixLiveStatus}
                  onPingTopix={handlePingTopix}
                  onViewAllOrders={() => setActiveTab('orders')}
                  onInspectOrder={inspectOrder}
                  onOpenStatus={(oid) => {
                    setStatusModalOrderId(oid);
                    setActiveTab('orders');
                  }}
                  onRefundOrder={refundOrder}
                />
              )}
              {activeTab === 'orders' && (
                <AdminOrdersTab
                  onUnauthorized={handleUnauthorized}
                  onOrderChanged={loadOverview}
                  inspectedOrderDetail={inspectedOrderDetail}
                  onInspectOrder={inspectOrder}
                  onCloseInspect={() => setInspectedOrderDetail(null)}
                  statusModalOrderId={statusModalOrderId}
                  onOpenStatusModal={(oid) => setStatusModalOrderId(oid)}
                  onCloseStatusModal={() => setStatusModalOrderId(null)}
                  onRefundOrder={refundOrder}
                />
              )}
              {activeTab === 'products' && (
                <AdminProductsTab
                  onUnauthorized={handleUnauthorized}
                  onOpenPriceSync={(scopeId) => {
                    setPriceSyncScope(scopeId || 'all');
                    setActiveTab('pricesync');
                  }}
                />
              )}
              {activeTab === 'pricesync' && (
                <AdminPriceSyncTab
                  onUnauthorized={handleUnauthorized}
                  initialScope={priceSyncScope}
                  onProductsUpdated={loadOverview}
                />
              )}
              {activeTab === 'users' && (
                <AdminUsersTab onUnauthorized={handleUnauthorized} onUserChanged={loadOverview} />
              )}
              {activeTab === 'deposits' && (
                <AdminDepositsTab onUnauthorized={handleUnauthorized} onCreditApplied={loadOverview} />
              )}
              {activeTab === 'coupons' && <AdminCouponsTab onUnauthorized={handleUnauthorized} />}
              {activeTab === 'topix' && (
                <AdminTopixTab
                  onUnauthorized={handleUnauthorized}
                  onBalanceChecked={(bal) => setOverviewStats((s) => ({ ...(s || {}), topixBalance: bal }))}
                />
              )}
              {activeTab === 'settings' && <AdminSettingsTab onUnauthorized={handleUnauthorized} />}
              {activeTab === 'logs' && <AdminLogsTab onUnauthorized={handleUnauthorized} />}
            </>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
