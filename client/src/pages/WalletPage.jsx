import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import '../styles/subpages.css';

function formatCountdown(expiresAtIso, nowMs) {
  if (!expiresAtIso) return '00:00';
  const diff = Math.max(0, new Date(expiresAtIso).getTime() - nowMs);
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatUsdtDisplay(val) {
  const num = Number(val || 0);
  const s = num.toFixed(4);
  return s.endsWith('00') ? num.toFixed(2) : s;
}

export default function WalletPage() {
  const { user, openAuthModal, syncSession } = useAuth();
  const { showToast } = useToast();

  const [wallet, setWallet] = useState(null);
  const [unauth, setUnauth] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  // BEP20 Auto-Gateway State
  const [depositAmt, setDepositAmt] = useState('4');
  const [activeIntent, setActiveIntent] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [creatingIntent, setCreatingIntent] = useState(false);
  const [checkingIntent, setCheckingIntent] = useState(false);
  const [gatewayAlert, setGatewayAlert] = useState(null);
  const [checkingDepId, setCheckingDepId] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadWallet = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) {
        setLoading(true);
        setLoadError('');
      }
      try {
        const data = await apiRequest('/api/wallet');
        if (data?.success && data.wallet) {
          setWallet(data.wallet);
          setUnauth(false);
          if (!silent && data.wallet.cryptoGateway?.activeIntent) {
            setActiveIntent((prev) => prev || data.wallet.cryptoGateway.activeIntent);
          }
        }
      } catch (err) {
        if (err.status === 401) {
          setUnauth(true);
        } else if (!silent) {
          setLoadError(err.message || 'Failed to load wallet details.');
          showToast(err.message || 'Failed to load wallet', 'error');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    loadWallet();
  }, [user, loadWallet]);

  // 15-minute live countdown tick while session is active
  useEffect(() => {
    if (!activeIntent?.expiresAt || activeIntent.status === 'Completed') return undefined;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeIntent?.expiresAt, activeIntent?.status]);

  // Generate local offline QR code for BEP20 merchant address
  useEffect(() => {
    let cancelled = false;
    if (!activeIntent?.recipientAddress) {
      setQrDataUrl('');
      return undefined;
    }
    QRCode.toDataURL(activeIntent.recipientAddress, {
      width: 220,
      margin: 2,
      color: { dark: '#144234', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [activeIntent?.recipientAddress]);

  const pollIntentStatus = useCallback(
    async (intentId, { manual = false } = {}) => {
      if (!intentId) return;
      if (manual) setCheckingIntent(true);
      try {
        const res = await apiRequest(
          `/api/wallet/deposit-intent/${encodeURIComponent(intentId)}/status${manual ? '?force=1' : ''}`
        );
        if (!res?.success || !res.intent) return;
        const nextIntent = res.intent;
        setActiveIntent(nextIntent);

        if (nextIntent.status === 'Completed') {
          const amtText = `${Number(nextIntent.exactAmount).toFixed(4)} USDT`;
          setGatewayAlert({
            variant: 'success',
            title: 'Payment Verified & Credited Automatically',
            message: `+${amtText} (BEP20) has been verified on BNB Smart Chain and credited to your wallet.`,
          });
          showToast(`+${amtText} credited to your wallet!`, 'success');
          await syncSession();
          await loadWallet({ silent: true });
        } else if (nextIntent.status === 'Submitted') {
          setGatewayAlert({
            variant: 'info',
            title: 'Payment Verified — Pending Admin Sign-Off',
            message: `${Number(nextIntent.exactAmount).toFixed(4)} USDT was verified on-chain and queued for final Admin approval.`,
          });
          await loadWallet({ silent: true });
        } else if (manual && nextIntent.status === 'Confirming') {
          showToast(
            `Payment detected! ${nextIntent.confirmations}/${nextIntent.confirmationsRequired} confirmations.`,
            'info'
          );
        } else if (manual && nextIntent.status === 'Active') {
          showToast('Still scanning BNB Smart Chain for your exact transfer...', 'info');
        }
      } catch (err) {
        if (manual) showToast(err.message || 'Could not check payment status yet', 'error');
      } finally {
        if (manual) setCheckingIntent(false);
      }
    },
    [loadWallet, showToast, syncSession]
  );

  // Automatic 5-second chain polling while deposit intent is Active or Confirming
  useEffect(() => {
    if (!activeIntent?.id) return undefined;
    if (!['Active', 'Confirming'].includes(activeIntent.status)) return undefined;
    const timer = setInterval(() => {
      pollIntentStatus(activeIntent.id, { manual: false });
    }, 5000);
    return () => clearInterval(timer);
  }, [activeIntent?.id, activeIntent?.status, pollIntentStatus]);

  const cryptoGateway = wallet?.cryptoGateway || {};
  const cryptoNetworks = cryptoGateway.networks || [];
  const bep20Net = cryptoNetworks[0] || null;
  const recentDeposits = useMemo(() => cryptoGateway.recentDeposits || [], [cryptoGateway.recentDeposits]);

  const checkDepositConfirmations = useCallback(
    async (depId, { quiet = false } = {}) => {
      if (!depId) return;
      if (!quiet) setCheckingDepId(depId);
      try {
        const res = await apiRequest(`/api/wallet/deposits/${encodeURIComponent(depId)}/check`, {
          method: 'POST',
        });
        if (res?.success) {
          if (res.status === 'Approved') {
            showToast(res.message || 'Deposit confirmed & credited!', 'success');
            await syncSession();
            await loadWallet({ silent: true });
          } else if (!quiet) {
            showToast(res.message || 'Confirmations updated', 'info');
            await loadWallet({ silent: true });
          } else {
            await loadWallet({ silent: true });
          }
        }
      } catch (err) {
        if (!quiet) showToast(err.message || 'Could not refresh confirmations', 'error');
      } finally {
        if (!quiet) setCheckingDepId('');
      }
    },
    [loadWallet, showToast, syncSession]
  );

  const confirmingDepositIds = useMemo(
    () => recentDeposits.filter((d) => d.status === 'Confirming').map((d) => d.id),
    [recentDeposits]
  );

  useEffect(() => {
    if (confirmingDepositIds.length === 0) return undefined;
    const timer = setInterval(() => {
      checkDepositConfirmations(confirmingDepositIds[0], { quiet: true });
    }, 10000);
    return () => clearInterval(timer);
  }, [confirmingDepositIds, checkDepositConfirmations]);

  const balanceFmt = `${formatUsdtDisplay(wallet?.balance || 0)} USDT`;
  const support = wallet?.support || {};
  const manualTopup = wallet?.manualTopup || {};
  const transactions = wallet?.transactions || [];
  const intentExpired =
    activeIntent &&
    (activeIntent.status === 'Expired' ||
      (activeIntent.status === 'Active' && activeIntent.expiresAt && nowMs > new Date(activeIntent.expiresAt).getTime()));

  const cleanWa = String(support.whatsapp || '').replace(/[^0-9]/g, '');
  const tgHandle = String(support.telegram || '')
    .replace(/^@/, '')
    .replace(/^https?:\/\/t\.me\//i, '');

  async function handleCopyText(text, label) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(String(text));
      showToast(`${label} copied!`, 'success');
    } catch {
      showToast('Clipboard blocked — please copy manually.', 'warning');
    }
  }

  async function handleStartIntent(e) {
    e.preventDefault();
    setGatewayAlert(null);
    if (!bep20Net) {
      return showToast('USDT (BEP20) receiving wallet is not configured yet.', 'error');
    }
    const minDep = Number(cryptoGateway.minDepositUSDT || 1);
    const numAmt = Number(depositAmt);
    if (Number.isNaN(numAmt) || numAmt < minDep) {
      return showToast(`Minimum deposit is ${minDep} USDT.`, 'error');
    }
    setCreatingIntent(true);
    try {
      const res = await apiRequest('/api/wallet/deposit-intent', {
        method: 'POST',
        body: { amount: numAmt },
      });
      if (res?.success && res.intent) {
        setActiveIntent(res.intent);
        setNowMs(Date.now());
        showToast(`Send exactly ${Number(res.intent.exactAmount).toFixed(4)} USDT (BEP20) within 15 minutes.`, 'info');
      }
    } catch (err) {
      const msg = err.message || 'Unable to start deposit session.';
      setGatewayAlert({ variant: 'error', title: 'Session Unavailable', message: msg });
      showToast(msg, 'error');
    } finally {
      setCreatingIntent(false);
    }
  }

  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>💳 My Wallet &amp; Auto USDT (BEP20)</h1>
          <p>
            Deposit USDT (BEP20) automatically — no wallet address or transaction hash required.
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
            Sign in or create an account to view your balance, deposit USDT (BEP20), and check your ledger.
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
          {/* LEFT COLUMN: Automated BEP20 Gateway + Admin Desk */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {cryptoGateway.enabled && bep20Net && (
              <div className="page-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                  <h2 style={{ marginBottom: 0 }}>🛡️ USDT (BEP20) Auto-Deposit</h2>
                  <span className="status-badge">BSC Automatic • 30 Confs</span>
                </div>
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
                  Enter how much USDT you want to add. We generate a unique exact decimal amount so our BNB Smart Chain scanner verifies your payment automatically within 15 minutes.
                </p>

                {gatewayAlert && (
                  <div style={{ marginBottom: '1rem' }}>
                    <AlertBanner
                      variant={gatewayAlert.variant}
                      title={gatewayAlert.title}
                      message={gatewayAlert.message}
                      onClose={() => setGatewayAlert(null)}
                    />
                  </div>
                )}

                {!activeIntent || activeIntent.status === 'Completed' ? (
                  <form className="subpage-form" onSubmit={handleStartIntent}>
                    <div>
                      <label htmlFor="cryptoDepAmt">Deposit Amount (USDT · BNB Smart Chain BEP20)</label>
                      <input
                        id="cryptoDepAmt"
                        type="number"
                        step="1"
                        min={cryptoGateway.minDepositUSDT || 1}
                        max={50000}
                        className="subpage-input"
                        placeholder="e.g. 4 or 7"
                        value={depositAmt}
                        onChange={(e) => setDepositAmt(e.target.value)}
                        required
                      />
                      <span style={{ display: 'block', fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 4 }}>
                        Min {cryptoGateway.minDepositUSDT || 1} USDT • A small unique decimal (e.g. 4.0027) is added automatically to identify your transfer.
                      </span>
                    </div>

                    <button type="submit" className="neu-btn pink-btn full-width" disabled={creatingIntent}>
                      {creatingIntent ? 'Creating Payment Request...' : 'Generate BEP20 Payment Amount →'}
                    </button>
                  </form>
                ) : (
                  <div className="crypto-intent-box">
                    <div className="crypto-intent-head">
                      <div>
                        <span className="mono" style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--forest-green)' }}>
                          SESSION {activeIntent.id}
                        </span>
                        <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-dark)' }}>
                          Network: USDT (BEP20 · BSC)
                        </div>
                      </div>
                      <span className={`crypto-timer-pill ${intentExpired ? 'expired' : ''}`}>
                        {intentExpired
                          ? 'Timed Out (15m)'
                          : activeIntent.status === 'Confirming'
                          ? `Confirming ${activeIntent.confirmations}/${activeIntent.confirmationsRequired}`
                          : `Time Left ${formatCountdown(activeIntent.expiresAt, nowMs)}`}
                      </span>
                    </div>

                    {/* Exact Amount To Send Box */}
                    <div className="crypto-amount-hero">
                      <div>
                        <span className="stat-tile-label" style={{ color: 'rgba(255,255,255,0.78)' }}>
                          EXACT AMOUNT TO SEND (DO NOT ROUND)
                        </span>
                        <div className="crypto-exact-num mono">
                          {Number(activeIntent.exactAmount).toFixed(4)} <span>USDT</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="neu-btn pink-btn"
                        style={{ padding: '0.5rem 0.9rem', fontSize: '0.8rem', flexShrink: 0 }}
                        onClick={() => handleCopyText(Number(activeIntent.exactAmount).toFixed(4), 'Exact USDT amount')}
                      >
                        Copy Amount
                      </button>
                    </div>

                    <div className="crypto-qr-layout">
                      {qrDataUrl && (
                        <div className="crypto-qr-card">
                          <img src={qrDataUrl} alt="USDT BEP20 Deposit QR" />
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 210, display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                        <div>
                          <span className="stat-tile-label">Send USDT (BEP20) To This Address</span>
                          <div className="crypto-addr-box">
                            <code className="mono">{activeIntent.recipientAddress}</code>
                            <button
                              type="button"
                              className="neu-btn"
                              style={{ padding: '0.35rem 0.7rem', fontSize: '0.75rem', flexShrink: 0 }}
                              onClick={() => handleCopyText(activeIntent.recipientAddress, 'BEP20 wallet address')}
                            >
                              Copy
                            </button>
                          </div>
                        </div>
                        <div className="crypto-security-note">
                          Send from any exchange or wallet (Binance, Bybit, OKX, Trust Wallet, MetaMask) without entering your wallet or TxHash. Ensure the recipient receives exactly{' '}
                          <strong>{Number(activeIntent.exactAmount).toFixed(4)} USDT</strong> on <strong>BEP20 (BNB Smart Chain)</strong> within 15 minutes.
                        </div>
                      </div>
                    </div>

                    {/* Live Automatic Chain Detection Banner */}
                    <div className={`crypto-live-banner ${activeIntent.status === 'Confirming' ? 'confirming' : intentExpired ? 'expired' : ''}`}>
                      <span className="crypto-live-dot" />
                      <div style={{ flex: 1, fontSize: '0.82rem', fontWeight: 600 }}>
                        {intentExpired
                          ? '15-minute payment window expired. If you did not send yet, start a fresh session.'
                          : activeIntent.status === 'Confirming'
                          ? `Payment detected on BNB Smart Chain! Confirmations: ${activeIntent.confirmations || 0}/${activeIntent.confirmationsRequired || 30}. Crediting automatically...`
                          : 'Listening automatically on BNB Smart Chain (BEP20) every 5s... Just send & wait here.'}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                      {!intentExpired && (
                        <button
                          type="button"
                          className="neu-btn primary-btn"
                          style={{ flex: 1 }}
                          disabled={checkingIntent}
                          onClick={() => pollIntentStatus(activeIntent.id, { manual: true })}
                        >
                          {checkingIntent ? 'Scanning BSC...' : 'Check Payment Now'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="neu-btn"
                        style={{ flex: intentExpired ? 1 : undefined }}
                        onClick={async () => {
                          const oldId = activeIntent?.id;
                          setActiveIntent(null);
                          setGatewayAlert(null);
                          if (oldId && !intentExpired) {
                            apiRequest(`/api/wallet/deposit-intent/${encodeURIComponent(oldId)}/cancel`, { method: 'POST' }).catch(() => {});
                          }
                        }}
                      >
                        {intentExpired ? 'Start New Deposit Session' : 'Cancel Session'}
                      </button>
                    </div>
                  </div>
                )}

                {recentDeposits.length > 0 && (
                  <div style={{ marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px dashed var(--butter-cream-border)' }}>
                    <h3 style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--forest-green)', marginBottom: '0.6rem' }}>
                      Recent Crypto Deposits
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                      {recentDeposits.slice(0, 6).map((d) => (
                        <div key={d.id} className="crypto-deposit-row">
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: '0.84rem', color: 'var(--forest-green)' }}>
                                {formatUsdtDisplay(d.amount)} USDT
                              </strong>
                              <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>• {d.network}</span>
                              <span className={`status-badge status-${d.status}`}>{d.status}</span>
                            </div>
                            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', wordBreak: 'break-all', marginTop: 2 }}>
                              {d.explorerUrl ? (
                                <a href={d.explorerUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--forest-green)' }}>
                                  {d.txHash.slice(0, 14)}...{d.txHash.slice(-8)} ↗
                                </a>
                              ) : (
                                d.txHash
                              )}
                              {d.status === 'Confirming' && ` • ${d.confirmations || 0}/${d.requiredConfirmations || 15} confirmations`}
                            </div>
                          </div>
                          {(d.status === 'Confirming' || d.status === 'Pending') && (
                            <button
                              type="button"
                              className="neu-btn"
                              style={{ padding: '0.35rem 0.7rem', fontSize: '0.74rem', flexShrink: 0 }}
                              disabled={checkingDepId === d.id}
                              onClick={() => checkDepositConfirmations(d.id)}
                            >
                              {checkingDepId === d.id ? 'Checking...' : 'Check Confs'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Account ID & Manual Admin Support Card */}
            <div className="page-card">
              <h2>Account ID &amp; Admin Desk</h2>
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
                    YOUR ACCOUNT DETAILS:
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
                    <button
                      type="button"
                      className="neu-btn"
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.76rem' }}
                      onClick={() => handleCopyText(`${wallet.username} (${wallet.userId})`, 'Account ID & Username')}
                    >
                      Copy ID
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
                      MANUAL TOP-UP SUPPORT
                    </div>
                    <p style={{ fontSize: '0.88rem', lineHeight: 1.55 }}>
                      {manualTopup.instructions ||
                        'Contact the Admin with your Account ID and Username for manual balance assistance.'}
                    </p>
                  </div>
                )}

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {support.whatsapp && (
                    <a
                      href={cleanWa ? `https://wa.me/${cleanWa}` : '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neu-btn"
                      style={{ fontSize: '0.82rem' }}
                    >
                      WhatsApp: {support.whatsapp}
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
                      Telegram: {support.telegram}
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
                      Discord Support
                    </a>
                  )}
                  {support.email && (
                    <a href={`mailto:${support.email}`} className="neu-btn" style={{ fontSize: '0.82rem' }}>
                      {support.email}
                    </a>
                  )}
                </div>

                <Link to="/queries" className="neu-btn pink-btn full-width">
                  Submit Support / Balance Ticket →
                </Link>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Wallet Ledger */}
          <div className="page-card">
            <h2>Wallet Transaction Ledger</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '0.9rem' }}>
              Shows every crypto deposit, Admin credit, order purchase, and refund.
            </p>
            <div className="orders-list-wrap">
              {transactions.length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  No wallet transactions yet. Generate a BEP20 payment above to fund your account automatically!
                </div>
              ) : (
                transactions.map((t) => (
                  <div key={t.id} className="order-row-card">
                    <div>
                      <strong style={{ color: 'var(--forest-green)' }}>{t.title}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {t.date || new Date(t.createdAt).toLocaleDateString()} • {t.id} • {t.status}
                      </div>
                    </div>
                    <strong style={{ color: t.type === 'Credit' ? '#059669' : '#DC2626' }}>
                      {t.type === 'Credit' ? '+' : '-'}
                      {formatUsdtDisplay(t.amount)} USDT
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
