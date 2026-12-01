import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import AlertBanner from '../components/AlertBanner';
import '../styles/subpages.css';

export default function OrdersPage() {
  const { user, openAuthModal } = useAuth();
  const navigate = useNavigate();

  const [orders, setOrders] = useState([]);
  const [unauth, setUnauth] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/orders');
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      setUnauth(false);
    } catch (err) {
      if (err.status === 401) setUnauth(true);
      else setError(err.message || 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [user, loadOrders]);

  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>📦 My Orders</h1>
          <p>View all your recent instant USDT game top-up orders and delivery receipts.</p>
        </div>
        <Link to="/track-order" className="neu-btn pink-btn">
          🔍 Track Specific Order
        </Link>
      </div>

      <div className="page-card">
        <h2>Recent Top-Up History</h2>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
            Loading your orders...
          </div>
        ) : unauth ? (
          <div style={{ textAlign: 'center', padding: '2rem' }}>
            <p style={{ color: 'var(--text-muted)', marginBottom: '0.85rem' }}>
              Sign in to view your personal top-up orders &amp; receipts.
            </p>
            <button type="button" className="neu-btn pink-btn" onClick={() => openAuthModal('login')}>
              Sign In
            </button>
          </div>
        ) : error ? (
          <AlertBanner
            variant="error"
            title="Could Not Load Orders"
            message={error}
            actionLabel="Retry"
            onAction={loadOrders}
          />
        ) : orders.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
            You have not placed any top-up orders yet.
          </div>
        ) : (
          <div className="orders-list-wrap">
            {orders.map((o) => {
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
                  style={{ cursor: 'pointer' }}
                  onClick={() => navigate(`/track-order?orderId=${encodeURIComponent(o.orderId)}`)}
                >
                  <div>
                    <strong style={{ color: 'var(--forest-green)' }}>
                      {o.orderId} • {o.gameName} ({o.packageTitle})
                    </strong>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      Player ID: {o.playerId} • IGN: {o.ign || 'Player'} • Speed: {o.apiLatency || '0.9s'}
                    </div>
                    {o.voucher && (
                      <div className="mono" style={{ fontSize: '0.8rem', color: 'var(--hot-pink)', fontWeight: 700, marginTop: 3 }}>
                        🎟️ PIN: {o.voucher}
                      </div>
                    )}
                    {o.refunded && (
                      <div style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 600, marginTop: 3 }}>
                        Refunded to your USDT wallet
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <strong style={{ color: 'var(--forest-green)' }}>{Number(o.amount).toFixed(2)} USDT</strong>
                    <span className={`order-status-pill ${pillCls}`}>{o.status}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
