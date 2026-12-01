import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import TierMedal3D from '../components/TierMedal3D';
import '../styles/subpages.css';
import '../styles/dashboard.css';

function getTimeGreeting(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return 'Good Morning';
  if (h >= 12 && h < 17) return 'Good Afternoon';
  if (h >= 17 && h < 21) return 'Good Evening';
  return 'Good Night';
}

const VIP_MIN_SELLING_VOLUME = 9999;

function getRoleFacecardConfig(user, totalSalesAmount = 0) {
  const rawRole = String(user?.role || 'Customer').trim();
  const roleLower = rawRole.toLowerCase();
  const qualifiedForVip = totalSalesAmount >= VIP_MIN_SELLING_VOLUME;

  if (user?.isAdmin) {
    return {
      tierClass: 'tier-admin',
      badge: 'Admin Executive Pass',
      tierName: 'Executive Gold Tier',
      medalImg: '/images/medals/gold-medal.jpg',
      medalLabel: 'Executive Gold Tier Medal',
      perks: ['Full Catalog Access', 'Price Sync Control', 'Priority Gateway'],
      nextTier: null,
      vipQualified: true,
    };
  }
  if (roleLower === 'vip' || qualifiedForVip) {
    return {
      tierClass: 'tier-vip',
      badge: qualifiedForVip ? 'VIP Golden Tier' : `VIP · $${VIP_MIN_SELLING_VOLUME.toLocaleString()} Min Vol`,
      tierName: 'Golden Tier',
      medalImg: '/images/medals/gold-medal.jpg',
      medalLabel: 'VIP Golden Tier Medal',
      perks: [`$${VIP_MIN_SELLING_VOLUME.toLocaleString()}+ Selling Volume`, 'Priority Dispatch', 'Auto-Refund Shield'],
      nextTier: qualifiedForVip
        ? null
        : {
            targetLabel: `VIP Minimum Volume ($${VIP_MIN_SELLING_VOLUME.toLocaleString()})`,
            goalSpend: VIP_MIN_SELLING_VOLUME,
          },
      vipQualified: qualifiedForVip,
    };
  }
  if (roleLower === 'reseller') {
    return {
      tierClass: 'tier-reseller',
      badge: 'Reseller Silver Tier',
      tierName: 'Silver Tier',
      medalImg: '/images/medals/silver-medal.jpg',
      medalLabel: 'Reseller Silver Tier Medal',
      perks: ['Wholesale Volume Ready', 'CSV Order Exports', '24/7 Direct Desk'],
      nextTier: {
        targetLabel: `VIP Golden Tier ($${VIP_MIN_SELLING_VOLUME.toLocaleString()} min selling volume)`,
        goalSpend: VIP_MIN_SELLING_VOLUME,
      },
      vipQualified: qualifiedForVip,
    };
  }
  return {
    tierClass: 'tier-customer',
    badge: 'Customer Bronze Tier',
    tierName: 'Bronze Tier',
    medalImg: '/images/medals/bronze-medal.jpg',
    medalLabel: 'Customer Bronze Tier Medal',
    perks: ['Instant ID Delivery', 'Zero Password Policy', 'Auto-Refund Shield'],
    nextTier: {
      targetLabel: `VIP Golden Tier ($${VIP_MIN_SELLING_VOLUME.toLocaleString()} min selling volume)`,
      goalSpend: VIP_MIN_SELLING_VOLUME,
    },
    vipQualified: qualifiedForVip,
  };
}

export default function DashboardPage() {
  const { user, authLoading, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [now, setNow] = useState(() => new Date());
  const [orders, setOrders] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [platformVolume, setPlatformVolume] = useState('0.00 USDT');
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [orderFilter, setOrderFilter] = useState('all');

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(id);
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoadingData(true);
    setLoadError('');
    try {
      const statsRes = await apiRequest('/api/stats').catch(() => null);
      if (statsRes?.success && statsRes.stats?.totalMonthlyVolume) {
        setPlatformVolume(statsRes.stats.totalMonthlyVolume);
      }
      if (!user) {
        setOrders([]);
        setTransactions([]);
        return;
      }
      const [ordRes, walRes] = await Promise.all([apiRequest('/api/orders'), apiRequest('/api/wallet')]);
      if (ordRes?.success && Array.isArray(ordRes.orders)) setOrders(ordRes.orders);
      if (walRes?.success && Array.isArray(walRes.wallet?.transactions)) {
        setTransactions(walRes.wallet.transactions);
      }
    } catch (err) {
      if (err.status !== 401) {
        setLoadError(err.message || 'Could not refresh live orders and wallet data.');
      }
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const analytics = useMemo(() => {
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const totalOrders = orders.length;
    const completed = orders.filter((o) => String(o.status).toLowerCase() === 'completed').length;
    const pending = orders.filter((o) => ['processing', 'pending'].includes(String(o.status).toLowerCase())).length;
    const refundedOrFailed = orders.filter((o) =>
      ['failed', 'refunded', 'cancelled'].includes(String(o.status).toLowerCase())
    ).length;

    const totalSalesAmount = orders
      .filter((o) => !['failed', 'refunded', 'cancelled'].includes(String(o.status).toLowerCase()))
      .reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
    const lifetimeSpent = orders.reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
    const completionRate = totalOrders > 0 ? Math.round((completed / totalOrders) * 100) : 100;
    const avgTicket = totalOrders > 0 ? lifetimeSpent / totalOrders : 0;

    const todaysOrders = orders.filter((o) => {
      if (!o.createdAt) return false;
      const d = new Date(o.createdAt);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return k === todayKey;
    });
    const todaysSpend = todaysOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0);

    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dayOrders = orders.filter((o) => String(o.createdAt || '').slice(0, 10) === iso);
      const spend = dayOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0);
      days.push({ iso, label, count: dayOrders.length, spend });
    }

    // Top Games spend breakdown
    const gameTotals = new Map();
    orders.forEach((o) => {
      const name = o.gameName || 'Game Top-Up';
      gameTotals.set(name, (gameTotals.get(name) || 0) + (Number(o.amount) || 0));
    });
    const topGames = Array.from(gameTotals.entries())
      .map(([name, amount]) => ({
        name,
        amount,
        share: lifetimeSpent > 0 ? Math.round((amount / lifetimeSpent) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 3);

    return {
      totalOrders,
      completed,
      pending,
      refundedOrFailed,
      totalSalesAmount,
      lifetimeSpent,
      completionRate,
      avgTicket,
      todaysCount: todaysOrders.length,
      todaysSpend,
      days,
      topGames,
    };
  }, [orders, now]);

  const filteredRecentOrders = useMemo(() => {
    if (orderFilter === 'all') return orders;
    return orders.filter((o) => String(o.status || '').toLowerCase() === orderFilter);
  }, [orders, orderFilter]);

  function exportPersonalCsv() {
    if (orders.length === 0) {
      showToast('No orders available to export yet.', 'warning');
      return;
    }
    const headers = ['Order ID', 'Date', 'Game', 'Package', 'Player ID', 'IGN', 'Amount (USDT)', 'Status'];
    const rows = orders.map((o) => [
      `"${o.orderId || ''}"`,
      `"${new Date(o.createdAt).toISOString()}"`,
      `"${(o.gameName || '').replace(/"/g, '""')}"`,
      `"${(o.packageTitle || '').replace(/"/g, '""')}"`,
      `"${o.playerId || ''}"`,
      `"${(o.ign || '').replace(/"/g, '""')}"`,
      Number(o.amount || 0).toFixed(2),
      `"${o.status || ''}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `1TopupZone_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`Exported ${orders.length} orders to CSV.`, 'success');
  }

  async function copyAccountId(id) {
    try {
      await navigator.clipboard.writeText(id);
      showToast('Account ID copied!', 'success');
    } catch {
      showToast('Copy failed. Please select and copy manually.', 'warning');
    }
  }

  if (authLoading) {
    return (
      <div className="dash-shell">
        <div className="page-card" style={{ textAlign: 'center', padding: '2.5rem' }}>
          <p style={{ color: 'var(--text-muted)' }}>Loading your dashboard...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="dash-shell">
        <div className="page-header-card">
          <div>
            <h1>{getTimeGreeting(now)}!</h1>
            <p>Sign in to view your sales, order volume, available USDT, and account pass.</p>
          </div>
          <div className="stat-tile" style={{ padding: '0.75rem 1.25rem' }}>
            <span className="stat-tile-label">Platform Volume</span>
            <span className="stat-tile-val" style={{ fontSize: '1.25rem' }}>{platformVolume}</span>
          </div>
        </div>

        <div className="page-card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
          <h2>Sign In to View Your Dashboard</h2>
          <p style={{ color: 'var(--text-muted)', maxWidth: 520, margin: '0.4rem auto 1.25rem' }}>
            Access live order analytics, your digital member facecard, wallet balance, and order history.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/login" className="neu-btn pink-btn">
              Sign In
            </Link>
            <Link to="/register" className="neu-btn primary-btn">
              Create Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const realName = user.fullName || user.username;
  const greeting = getTimeGreeting(now);
  const formattedNow = now.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const walletBal = Number(user.walletBalance || 0);
  const facecard = getRoleFacecardConfig(user, analytics.totalSalesAmount);
  const tierProgressPct = facecard.nextTier
    ? Math.min(100, Math.round((analytics.totalSalesAmount / facecard.nextTier.goalSpend) * 100))
    : 100;

  const maxSpend = Math.max(...analytics.days.map((d) => d.spend), 5);
  const chartHeight = 96;
  const chartWidth = 460;
  const stepX = chartWidth / Math.max(analytics.days.length - 1, 1);
  const points = analytics.days.map((d, i) => ({
    ...d,
    x: Math.round(i * stepX),
    y: Math.round(chartHeight - (d.spend / maxSpend) * (chartHeight - 18) - 8),
  }));
  const polyPoints = [`0,${chartHeight}`, ...points.map((p) => `${p.x},${p.y}`), `${chartWidth},${chartHeight}`].join(' ');
  const linePoints = points.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="dash-shell">
      {loadError && (
        <AlertBanner
          variant="warning"
          title="Could Not Refresh Dashboard Data"
          message={loadError}
          actionLabel="Retry"
          onAction={loadDashboard}
        />
      )}

      {/* 1 & 2. Luxury Top Stage: Greeting Left + Separate Role Facecard Right */}
      <div className="dash-luxury-stage">
        <div className="dash-greeting-panel">
          <div>
            <div className="dash-time-row">
              <span className="dash-live-clock-pill">
                <span className="dash-live-dot" />
                {formattedNow}
              </span>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                Platform Vol: {platformVolume}
              </span>
            </div>

            <div className="dash-greeting-heading" style={{ marginTop: '0.85rem' }}>
              <h1>
                {greeting}, {realName}
              </h1>
              <p className="dash-greeting-sub">
                Welcome back to your {user.isAdmin ? 'Administrator' : user.role || 'Customer'} command deck.
              </p>
            </div>
          </div>

          {facecard.nextTier && (
            <div className="dash-tier-progress-box">
              <div className="dash-tier-progress-head">
                <span>Progress to {facecard.nextTier.targetLabel}</span>
                <span>
                  {analytics.totalSalesAmount.toFixed(2)} / {facecard.nextTier.goalSpend.toLocaleString()} USDT ({tierProgressPct}%)
                </span>
              </div>
              <div className="dash-tier-track">
                <div className="dash-tier-fill" style={{ width: `${tierProgressPct}%` }} />
              </div>
            </div>
          )}

          <div className="dash-hero-actions">
            <Link to="/" className="neu-btn primary-btn">
              Browse Games
            </Link>
            <Link to="/wallet" className="neu-btn pink-btn">
              Wallet &amp; Funds
            </Link>
            <button type="button" className="neu-btn" onClick={exportPersonalCsv}>
              Export CSV
            </button>
            {user.isAdmin && (
              <Link to="/admin" className="neu-btn outline-btn">
                Admin Panel
              </Link>
            )}
          </div>
        </div>

        {/* Dedicated Role Facecard (Customer / VIP / Reseller / Admin) */}
        <div className={`role-facecard ${facecard.tierClass}`}>
          <div className="facecard-top">
            <span className="facecard-brand">1TopupZone</span>
            <span className="facecard-tier-pill">{facecard.badge}</span>
          </div>

          <div className="facecard-mid">
            <div className="facecard-medal-lockup">
              <TierMedal3D
                tierClass={facecard.tierClass}
                medalImg={facecard.medalImg}
                medalLabel={facecard.medalLabel}
                tierName={facecard.tierName}
                roleCode={
                  facecard.tierClass === 'tier-vip'
                    ? '$9,999+'
                    : facecard.tierClass === 'tier-reseller'
                    ? 'SILVER'
                    : facecard.tierClass === 'tier-admin'
                    ? 'ADMIN'
                    : 'BRONZE'
                }
              />
              <div className="facecard-medal-caption">
                <span className="facecard-medal-tier">{facecard.tierName}</span>
                <span className="facecard-medal-sub">
                  {facecard.tierClass === 'tier-vip'
                    ? 'Golden VIP Crest'
                    : facecard.tierClass === 'tier-reseller'
                    ? 'Silver Partner Crest'
                    : facecard.tierClass === 'tier-admin'
                    ? 'Executive Crest'
                    : 'Bronze Member Crest'}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="facecard-id-btn"
              title="Tap to copy Account ID"
              onClick={() => copyAccountId(user.id)}
            >
              {user.id}
            </button>
          </div>

          <div className="facecard-holder-row">
            <div>
              <span className="facecard-label">Cardholder</span>
              <span className="facecard-holder-name">{realName}</span>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span className="facecard-label">Member Since</span>
              <span style={{ fontSize: '0.88rem', fontWeight: 700 }}>
                {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'Active'}
              </span>
            </div>
          </div>

          <div className="facecard-perks">
            {facecard.perks.map((perk) => (
              <span key={perk} className="facecard-perk-chip">
                {perk}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Two Containers: Total Sales (Amount) & Volume (Numbers) */}
      <div className="dash-two-col-metrics">
        <div className="dash-kpi-card">
          <div className="dash-kpi-top">
            <span>Total Sales (Amount)</span>
            <span>USDT</span>
          </div>
          <div className="dash-kpi-value">{analytics.totalSalesAmount.toFixed(2)} USDT</div>
          <div className="dash-kpi-sub">Total settled order amount • Avg {analytics.avgTicket.toFixed(2)} USDT</div>
        </div>

        <div className="dash-kpi-card">
          <div className="dash-kpi-top">
            <span>Volume (Numbers)</span>
            <Link to="/orders" className="green-text">Orders →</Link>
          </div>
          <div className="dash-kpi-value">{analytics.totalOrders}</div>
          <div className="dash-kpi-sub">
            {analytics.completed} completed ({analytics.completionRate}% success rate)
          </div>
        </div>
      </div>

      {/* 4. Below it: Available USDT */}
      <div className="dash-kpi-card dash-metric-banner luxury-wallet-accent">
        <div>
          <div className="dash-kpi-top">
            <span>Available USDT</span>
          </div>
          <div className="dash-kpi-value">{walletBal.toFixed(2)} USDT</div>
          <div className="dash-kpi-sub">Ready for instant top-up checkout</div>
        </div>
        <Link to="/wallet" className="neu-btn pink-btn">
          Open Wallet →
        </Link>
      </div>

      {/* 5. Below it: Today's Orders */}
      <div className="dash-kpi-card dash-metric-banner">
        <div>
          <div className="dash-kpi-top">
            <span>Today&apos;s Orders</span>
          </div>
          <div className="dash-kpi-value">{analytics.todaysCount}</div>
          <div className="dash-kpi-sub">{analytics.todaysSpend.toFixed(2)} USDT today</div>
        </div>
        <Link to="/orders" className="neu-btn">
          View Orders →
        </Link>
      </div>

      {/* 6. Below it: Lifetime Spend */}
      <div className="dash-kpi-card dash-metric-banner">
        <div>
          <div className="dash-kpi-top">
            <span>Lifetime Spend</span>
          </div>
          <div className="dash-kpi-value">{analytics.lifetimeSpent.toFixed(2)} USDT</div>
          <div className="dash-kpi-sub">Across {analytics.totalOrders} total orders</div>
        </div>
        <Link to="/track-order" className="neu-btn">
          Track Order →
        </Link>
      </div>

      {/* 7-Day Activity Chart + Top Games / Order Breakdown */}
      <div className="dash-grid-main">
        <div className="page-card">
          <div className="dash-card-head">
            <h2>7-Day Spend Activity</h2>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Daily Volume Trend
            </span>
          </div>

          <div style={{ width: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <svg viewBox={`0 0 ${chartWidth} ${chartHeight + 28}`} style={{ width: '100%', minWidth: 340, height: 150, overflow: 'visible' }}>
              <defs>
                <linearGradient id="userSpendGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FF1A75" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#FF1A75" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <line x1="0" y1={chartHeight} x2={chartWidth} y2={chartHeight} stroke="rgba(20,66,52,0.12)" strokeWidth="1" />
              <polygon points={polyPoints} fill="url(#userSpendGrad)" />
              <polyline points={linePoints} fill="none" stroke="#FF1A75" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
              {points.map((p) => (
                <g key={p.iso}>
                  <circle cx={p.x} cy={p.y} r="4" fill="#FF1A75" stroke="#fff" strokeWidth="2" />
                  <text x={p.x} y={chartHeight + 17} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                    {p.label}
                  </text>
                  {p.spend > 0 && (
                    <text x={p.x} y={Math.max(p.y - 7, 10)} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--forest-green)">
                      ${p.spend.toFixed(0)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>

          {analytics.topGames.length > 0 && (
            <div style={{ marginTop: '1rem', paddingTop: '0.85rem', borderTop: '1px dashed var(--butter-cream-border)' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.55rem' }}>
                Top Games by Spend
              </div>
              {analytics.topGames.map((g) => (
                <div key={g.name} className="dash-progress-row" style={{ marginBottom: '0.5rem' }}>
                  <div className="dash-progress-labels">
                    <span>{g.name}</span>
                    <span>{g.amount.toFixed(2)} USDT ({g.share}%)</span>
                  </div>
                  <div className="dash-progress-track">
                    <div className="dash-progress-fill" style={{ width: `${g.share}%`, background: 'var(--forest-green)' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="page-card">
          <div className="dash-card-head">
            <h2>Order Breakdown &amp; Shortcuts</h2>
          </div>

          <div className="dash-progress-row">
            <div className="dash-progress-labels">
              <span>Completed Orders</span>
              <span className="green-text">{analytics.completed}</span>
            </div>
            <div className="dash-progress-track">
              <div
                className="dash-progress-fill"
                style={{
                  width: `${analytics.totalOrders ? (analytics.completed / analytics.totalOrders) * 100 : 0}%`,
                  background: '#059669',
                }}
              />
            </div>
          </div>

          <div className="dash-progress-row">
            <div className="dash-progress-labels">
              <span>In Progress / Pending</span>
              <span style={{ color: '#b45309' }}>{analytics.pending}</span>
            </div>
            <div className="dash-progress-track">
              <div
                className="dash-progress-fill"
                style={{
                  width: `${analytics.totalOrders ? (analytics.pending / analytics.totalOrders) * 100 : 0}%`,
                  background: '#F59E0B',
                }}
              />
            </div>
          </div>

          <div className="dash-progress-row">
            <div className="dash-progress-labels">
              <span>Failed / Refunded</span>
              <span style={{ color: '#dc2626' }}>{analytics.refundedOrFailed}</span>
            </div>
            <div className="dash-progress-track">
              <div
                className="dash-progress-fill"
                style={{
                  width: `${analytics.totalOrders ? (analytics.refundedOrFailed / analytics.totalOrders) * 100 : 0}%`,
                  background: '#DC2626',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginTop: '1rem' }}>
            <Link to="/track-order" className="quick-nav-tile">🔍 Track Specific Order ID</Link>
            <Link to="/queries" className="quick-nav-tile">💬 Submit Support Query</Link>
          </div>
        </div>
      </div>

      {/* Recent Orders & Recent Wallet Activity */}
      <div className="dash-grid-even">
        <div className="page-card">
          <div className="dash-card-head">
            <h2>Recent Orders</h2>
            <Link to="/orders" className="pink-text" style={{ fontSize: '0.84rem', fontWeight: 700 }}>
              View All →
            </Link>
          </div>

          <div className="dash-filter-pills">
            {['all', 'completed', 'processing', 'failed'].map((st) => (
              <button
                key={st}
                type="button"
                className={`dash-filter-pill ${orderFilter === st ? 'active' : ''}`}
                onClick={() => setOrderFilter(st)}
              >
                {st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>

          {loadingData ? (
            <p style={{ color: 'var(--text-muted)' }}>Loading orders...</p>
          ) : filteredRecentOrders.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No matching orders found.</p>
          ) : (
            <div className="orders-list-wrap">
              {filteredRecentOrders.slice(0, 5).map((o) => {
                const st = String(o.status || '').toLowerCase();
                const pillCls =
                  st === 'failed' || st === 'refunded'
                    ? 'status-failed'
                    : st === 'processing' || st === 'pending'
                    ? 'status-pending'
                    : '';
                return (
                  <div
                    key={o.orderId}
                    className="order-row-card clickable"
                    style={{ cursor: 'pointer', padding: '0.85rem 1rem' }}
                    onClick={() => navigate(`/track-order?orderId=${encodeURIComponent(o.orderId)}`)}
                  >
                    <div>
                      <strong style={{ color: 'var(--forest-green)', fontSize: '0.88rem' }}>
                        {o.gameName} • {o.packageTitle}
                      </strong>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        #{o.orderId} • ID: {o.playerId}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <strong style={{ fontSize: '0.86rem' }}>{Number(o.amount).toFixed(2)} USDT</strong>
                      <span className={`order-status-pill ${pillCls}`}>{o.status}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="page-card">
          <div className="dash-card-head">
            <h2>Recent Wallet Activity</h2>
            <Link to="/wallet" className="pink-text" style={{ fontSize: '0.84rem', fontWeight: 700 }}>
              Full Ledger →
            </Link>
          </div>

          {loadingData ? (
            <p style={{ color: 'var(--text-muted)' }}>Loading wallet ledger...</p>
          ) : transactions.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No wallet transactions recorded yet.</p>
          ) : (
            <div className="orders-list-wrap">
              {transactions.slice(0, 5).map((t) => (
                <div key={t.id} className="order-row-card" style={{ padding: '0.85rem 1rem' }}>
                  <div>
                    <strong style={{ color: 'var(--forest-green)', fontSize: '0.88rem' }}>{t.title}</strong>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {t.date || new Date(t.createdAt).toLocaleDateString()} • {t.id}
                    </div>
                  </div>
                  <strong style={{ color: t.type === 'Credit' ? '#059669' : '#DC2626', fontSize: '0.88rem' }}>
                    {t.type === 'Credit' ? '+' : '-'}
                    {Number(t.amount).toFixed(2)} USDT
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Account Profile (Read-Only, Non-Editable) */}
      <div className="page-card">
        <div className="dash-card-head">
          <h2>Account Profile</h2>
          <button type="button" className="neu-btn" style={{ color: '#DC2626' }} onClick={logout}>
            Sign Out
          </button>
        </div>

        <div className="dash-profile-list">
          <div className="dash-profile-row">
            <span className="dash-profile-label">Full Name</span>
            <strong>{realName}</strong>
          </div>
          <div className="dash-profile-row">
            <span className="dash-profile-label">Username &amp; ID</span>
            <strong>{user.username} (<code className="mono">{user.id}</code>)</strong>
          </div>
          <div className="dash-profile-row">
            <span className="dash-profile-label">Email Address</span>
            <strong>{user.email || '-'}</strong>
          </div>
          <div className="dash-profile-row">
            <span className="dash-profile-label">Phone Number</span>
            <strong>{user.phone || '-'}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
