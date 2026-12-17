import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ChangePasswordModal } from './AuthModal';
import MaintenancePage from '../pages/MaintenancePage';

const DRAWER_LINKS = [
  { to: '/', icon: '🏠', label: 'Home' },
  { to: '/#games', icon: '🎮', label: 'Games' },
  { to: '/orders', icon: '📦', label: 'Orders' },
  { to: '/dashboard', icon: '📊', label: 'Dashboard' },
  { to: '/wallet', icon: '💳', label: 'Wallet' },
  { to: '/queries', icon: '💬', label: 'My Queries' },
  { to: '/track-order', icon: '🔍', label: 'Track Order' },
  { to: '/api-service', icon: '🔌', label: 'API Service' },
  { to: '/contact', icon: '🎧', label: 'Contact Us' },
  { to: '/about', icon: 'ℹ️', label: 'About Us' },
];

export default function Layout() {
  const { user, publicSettings, isMaintenanceMode, openAuthModal, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();

  const balance = Number(user?.walletBalance || 0);
  const formattedBalance = `${balance.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDT`;

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    document.body.classList.toggle('drawer-locked', drawerOpen);
    return () => document.body.classList.remove('drawer-locked');
  }, [drawerOpen]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function handleGamesNav(e) {
    e.preventDefault();
    setDrawerOpen(false);
    if (location.pathname === '/') {
      document.getElementById('gamesSection')?.scrollIntoView({ behavior: 'smooth' });
    } else {
      navigate('/');
      setTimeout(() => {
        document.getElementById('gamesSection')?.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    }
  }

  function handleSearchNav() {
    if (location.pathname !== '/') {
      navigate('/');
      setTimeout(() => {
        document.getElementById('gameSearchInput')?.focus();
      }, 180);
    } else {
      const input = document.getElementById('gameSearchInput');
      if (input) {
        input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        input.focus();
      }
    }
  }

  const announcement = publicSettings?.announcement;
  const showAnnouncement =
    !isMaintenanceMode &&
    !announcementDismissed &&
    Boolean(announcement?.active && announcement?.message);

  const announcementColors = {
    promo: '#FF6584',
    alert: '#F59E0B',
    info: '#2563EB',
  };

  if (isMaintenanceMode) {
    return <MaintenancePage />;
  }

  return (
    <div className="app-shell">
      {showAnnouncement && (
        <div
          className="announcement-banner"
          style={{ background: announcementColors[announcement.type] || '#10B981' }}
        >
          <span>📢 {announcement.message}</span>
          <button
            type="button"
            className="announcement-close"
            onClick={() => setAnnouncementDismissed(true)}
            aria-label="Dismiss announcement"
          >
            &times;
          </button>
        </div>
      )}

      <header className={`site-header-container ${scrolled ? 'scrolled' : ''}`}>
        <div className="site-navbar">
          <div className="nav-left">
            <button
              type="button"
              className="neu-icon-btn mobile-hamburger-btn"
              onClick={() => setDrawerOpen(true)}
              title="Open Navigation Menu"
              aria-label="Toggle Navigation Menu"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <Link to="/" className="brand-link">
              <span className="brand-title">
                1Topup<span className="pink-text">Zone</span>
              </span>
            </Link>
          </div>

          <nav className="nav-middle">
            <NavLink to="/" end className={({ isActive }) => `nav-tab-link ${isActive ? 'active' : ''}`}>
              <span className="nav-link-icon">🏠</span>
              <span>Home</span>
            </NavLink>
            <a href="#gamesSection" onClick={handleGamesNav} className="nav-tab-link">
              <span className="nav-link-icon">🎮</span>
              <span>Games</span>
            </a>
            <NavLink to="/orders" className={({ isActive }) => `nav-tab-link ${isActive ? 'active' : ''}`}>
              <span className="nav-link-icon">📦</span>
              <span>Orders</span>
            </NavLink>
            <NavLink to="/dashboard" className={({ isActive }) => `nav-tab-link ${isActive ? 'active' : ''}`}>
              <span className="nav-link-icon">📊</span>
              <span>Dashboard</span>
            </NavLink>
            <NavLink to="/api-service" className={({ isActive }) => `nav-tab-link ${isActive ? 'active' : ''}`}>
              <span className="nav-link-icon">🔌</span>
              <span>API</span>
            </NavLink>
          </nav>

          <div className="nav-right">
            <button type="button" className="nav-search-trigger" onClick={handleSearchNav} title="Search Games">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <span className="search-label">Search Games</span>
            </button>

            <Link to="/wallet" className="header-balance-pill" title="Open Wallet">
              <span className="wallet-icon">💳</span>
              <span className="wallet-amt">{formattedBalance}</span>
              <span className="wallet-add-icon">+</span>
            </Link>

            {user?.isAdmin && (
              <Link to="/admin" className="neu-btn pink-btn nav-admin-btn">
                🛡️ Admin Panel
              </Link>
            )}

            <button
              type="button"
              className="nav-profile-btn"
              onClick={() => (user ? navigate('/dashboard') : openAuthModal('login'))}
              title={user ? `Signed in as ${user.username}` : 'Sign In / Profile'}
            >
              <span className="profile-avatar-mini">👤</span>
              <span className="profile-label">{user ? user.username : 'Sign In'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Hamburger Drawer */}
      <div
        className={`mobile-drawer-overlay ${drawerOpen ? 'open' : 'closed'}`}
        aria-hidden={!drawerOpen}
        onClick={(e) => {
          if (e.target === e.currentTarget) setDrawerOpen(false);
        }}
      >
        <div className="mobile-drawer-content">
          <div className="drawer-header borderless-drawer-header">
            <span className="drawer-huge-brand">
              1Topup<span className="pink-text">zone</span>
            </span>
            <button
              type="button"
              className="borderless-close"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
            >
              ✕
            </button>
          </div>

          <nav className="drawer-nav-list clean-drawer-nav">
            {DRAWER_LINKS.map((item) =>
              item.to === '/#games' ? (
                <a key={item.label} href="#gamesSection" onClick={handleGamesNav} className="drawer-nav-item">
                  <span className="nav-item-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </a>
              ) : (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) => `drawer-nav-item ${isActive ? 'active' : ''}`}
                >
                  <span className="nav-item-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </NavLink>
              )
            )}

            {user?.isAdmin && (
              <Link to="/admin" className="drawer-nav-item">
                <span className="nav-item-icon">🛡️</span>
                <span style={{ color: 'var(--hot-pink)', fontWeight: 800 }}>Admin Panel</span>
              </Link>
            )}

            {user ? (
              <button
                type="button"
                className="drawer-nav-item signout-nav-item"
                onClick={async () => {
                  setDrawerOpen(false);
                  await logout();
                }}
              >
                <span className="nav-item-icon">🚪</span>
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                className="drawer-nav-item"
                onClick={() => {
                  setDrawerOpen(false);
                  openAuthModal('login');
                }}
              >
                <span className="nav-item-icon">👤</span>
                <span>Sign In</span>
              </button>
            )}
          </nav>
        </div>
      </div>

      <main className="app-main">
        <Outlet />
      </main>

      <footer className="clean-site-footer ot-footer">
        <div className="ot-footer-grid">
          <div className="ot-footer-brand-col">
            <Link to="/" className="ot-footer-logo">1TopupZone</Link>
            <p className="ot-footer-tagline">
              Official automated gaming top-up storefront with instant USDT wallet checkout and 24/7 order tracking.
            </p>
          </div>
          <div className="ot-footer-col">
            <h4>Explore</h4>
            <Link to="/">Home</Link>
            <a href="#gamesSection" onClick={handleGamesNav}>Games</a>
            <Link to="/orders">Orders</Link>
            <Link to="/dashboard">Dashboard</Link>
            <Link to="/wallet">Wallet</Link>
            <Link to="/api-service">API Service</Link>
          </div>
          <div className="ot-footer-col">
            <h4>Help</h4>
            <Link to="/queries">My Queries</Link>
            <Link to="/track-order">Track Order</Link>
            <Link to="/contact">Contact Us</Link>
          </div>
          <div className="ot-footer-col">
            <h4>Legal</h4>
            <Link to="/about">About Us</Link>
            <Link to="/terms">Terms &amp; Conditions</Link>
            <Link to="/refund-policy">Refund &amp; Return Policy</Link>
            <Link to="/privacy-policy">Privacy Policy</Link>
          </div>
        </div>
        <div className="ot-footer-bottom">
          <span>© 2026 1TopupZone • All Payments in USDT</span>
          <span>Secure payments • Instant delivery</span>
        </div>
      </footer>

      <ChangePasswordModal />
    </div>
  );
}
