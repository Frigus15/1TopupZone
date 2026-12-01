import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import '../styles/subpages.css';

export default function WalletPage() {
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();

  const [wallet, setWallet] = useState(null);
  const [unauth, setUnauth] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await apiRequest('/api/wallet');
      if (data?.success && data.wallet) {
        setWallet(data.wallet);
        setUnauth(false);
      }
    } catch (err) {
      if (err.status === 401) {
        setUnauth(true);
      } else {
        setLoadError(err.message || 'Failed to load wallet details.');
        showToast(err.message || 'Failed to load wallet', 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadWallet();
  }, [user, loadWallet]);

  const balanceFmt = `${Number(wallet?.balance || 0).toFixed(2)} USDT`;
  const support = wallet?.support || {};
  const manualTopup = wallet?.manualTopup || {};
  const transactions = wallet?.transactions || [];

  const cleanWa = String(support.whatsapp || '').replace(/[^0-9]/g, '');
  const tgHandle = String(support.telegram || '')
    .replace(/^@/, '')
    .replace(/^https?:\/\/t\.me\//i, '');

  async function handleCopyId() {
    if (!wallet?.userId) return;
    try {
      await navigator.clipboard.writeText(`${wallet.username} (${wallet.userId})`);
      showToast('Account ID & Username copied!', 'success');
    } catch {
      showToast('Could not access clipboard automatically. Please copy manually.', 'warning');
    }
  }

  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>💳 My Wallet &amp; Balance</h1>
          <p>
            Wallet funds are added by our Admin. View your Account ID, recharge contacts, and transaction history below.
          </p>
        </div>
        <div className="stat-tile" style={{ padding: '0.75rem 1.25rem' }}>
          <span className="stat-tile-label">Available Balance</span>
          <span className="stat-tile-val" style={{ fontSize: '1.35rem' }}>
            {balanceFmt}
          </span>
        </div>
      </div>

      {loading ? (
        <div className="page-card" style={{ textAlign: 'center', padding: '2rem' }}>
          <p style={{ color: 'var(--text-muted)' }}>Loading wallet...</p>
        </div>
      ) : loadError ? (
        <AlertBanner
          variant="error"
          title="Wallet Unavailable"
          message={loadError}
          actionLabel="Retry"
          onAction={loadWallet}
        />
      ) : unauth ? (
        <div className="page-card" style={{ textAlign: 'center', padding: '2rem' }}>
          <h2>🔒 Sign In to Access Your Wallet</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Sign in or create an account to view your Account ID, current balance, and transaction history.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="neu-btn pink-btn" onClick={() => openAuthModal('login')}>
              Sign In
            </button>
            <button type="button" className="neu-btn" onClick={() => openAuthModal('register')}>
              Create Account
            </button>
          </div>
        </div>
      ) : (
        <div className="subpage-grid-2">
          <div className="page-card">
            <h2>How to Add Balance</h2>
            <div className="subpage-form">
              <div
                style={{
                  background: 'rgba(20,66,52,0.05)',
                  border: '1.5px solid rgba(20,66,52,0.12)',
                  borderRadius: 10,
                  padding: '0.9rem',
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>
                  YOUR ACCOUNT DETAILS (SHARE WITH ADMIN TO CREDIT):
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ color: 'var(--forest-green)', fontSize: '0.95rem' }}>
                      {wallet?.username || 'Member'}
                    </strong>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}> • ID: </span>
                    <code className="mono" style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--hot-pink)' }}>
                      {wallet?.userId || '-'}
                    </code>
                  </div>
                  <button type="button" className="neu-btn" style={{ padding: '0.35rem 0.75rem', fontSize: '0.76rem' }} onClick={handleCopyId}>
                    📋 Copy ID
                  </button>
                </div>
              </div>

              {manualTopup.enabled !== false && (
                <div
                  style={{
                    background: 'rgba(255,26,117,0.04)',
                    border: '1.5px solid rgba(255,26,117,0.14)',
                    borderRadius: 10,
                    padding: '0.9rem',
                  }}
                >
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--hot-pink)', marginBottom: 4 }}>
                    ADMIN RECHARGE INSTRUCTIONS
                  </div>
                  <p style={{ fontSize: '0.88rem', lineHeight: 1.55 }}>
                    {manualTopup.instructions ||
                      'Contact the Admin with your Account ID and Username to have balance credited to your account.'}
                  </p>
                </div>
              )}

              <div>
                <label>Contact Admin to Add Balance</label>
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {support.whatsapp && (
                    <a
                      href={cleanWa ? `https://wa.me/${cleanWa}` : '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neu-btn"
                      style={{ fontSize: '0.82rem' }}
                    >
                      💬 WhatsApp: {support.whatsapp}
                    </a>
                  )}
                  {support.telegram && (
                    <a
                      href={`https://t.me/${encodeURIComponent(tgHandle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neu-btn"
                      style={{ fontSize: '0.82rem' }}
                    >
                      ✈️ Telegram: {support.telegram}
                    </a>
                  )}
                  {support.discord && (
                    <a
                      href={/^https?:\/\//i.test(support.discord) ? support.discord : '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neu-btn"
                      style={{ fontSize: '0.82rem' }}
                    >
                      🎮 Discord Support
                    </a>
                  )}
                  {support.email && (
                    <a href={`mailto:${support.email}`} className="neu-btn" style={{ fontSize: '0.82rem' }}>
                      ✉️ {support.email}
                    </a>
                  )}
                  {!support.whatsapp && !support.telegram && !support.discord && !support.email && (
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      Please use the support ticket button below or visit the Contact page.
                    </span>
                  )}
                </div>
              </div>

              <Link to="/queries" className="neu-btn pink-btn full-width">
                💬 Submit Balance Request Ticket →
              </Link>
            </div>
          </div>

          <div className="page-card">
            <h2>Wallet Transaction Ledger</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '0.9rem' }}>
              Shows every credit from Admin, order purchase, and refund.
            </p>
            <div className="orders-list-wrap">
              {transactions.length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  No wallet transactions yet. Ask the Admin to credit your balance to get started!
                </div>
              ) : (
                transactions.map((t) => (
                  <div key={t.id} className="order-row-card">
                    <div>
                      <strong style={{ color: 'var(--forest-green)' }}>{t.title}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {t.date || new Date(t.createdAt).toLocaleDateString()} • {t.id}
                      </div>
                    </div>
                    <strong style={{ color: t.type === 'Credit' ? '#059669' : '#DC2626' }}>
                      {t.type === 'Credit' ? '+' : '-'}
                      {Number(t.amount).toFixed(2)} USDT
                    </strong>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
