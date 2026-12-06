import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import ErrorPage from './ErrorPage';
import '../styles/subpages.css';

const FALLBACK_IMG =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="100%25" height="100%25" fill="%23144234"/><text x="50%25" y="54%25" fill="%23FAF4E8" font-family="sans-serif" font-size="42" font-weight="bold" text-anchor="middle">1T</text></svg>';

export default function ProductPage() {
  const { id: paramId } = useParams();
  const [searchParams] = useSearchParams();
  const gameId = paramId || searchParams.get('id') || searchParams.get('game') || '';

  const { user, isMaintenanceMode, openAuthModal, syncSession } = useAuth();
  const { showToast } = useToast();

  const [game, setGame] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [walletBalance, setWalletBalance] = useState(null);

  const [playerId, setPlayerId] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [charname, setCharname] = useState('');

  const [verifiedIgn, setVerifiedIgn] = useState(null);
  const [verifiedRegion, setVerifiedRegion] = useState('Global Server');
  const [verifyError, setVerifyError] = useState('');
  const [verifying, setVerifying] = useState(false);

  const [selectedPack, setSelectedPack] = useState(null);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [stage, setStage] = useState('select'); // 'select' | 'receipt' | 'failed'

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponStatus, setCouponStatus] = useState(null);

  const [paying, setPaying] = useState(false);
  const [orderReceipt, setOrderReceipt] = useState(null);
  const [orderFailure, setOrderFailure] = useState(null);

  const loadWallet = useCallback(async () => {
    try {
      const data = await apiRequest('/api/wallet');
      if (data?.success && data.wallet) {
        setWalletBalance(Number(data.wallet.balance || 0));
      }
    } catch {
      setWalletBalance(null);
    }
  }, []);

  useEffect(() => {
    loadWallet();
  }, [user, loadWallet]);

  const loadGame = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    setNotFound(false);
    try {
      const data = await apiRequest('/api/games');
      const list = data?.games || [];
      let picked = null;
      if (gameId) {
        picked = list.find((g) => g.id === gameId) || null;
        if (!picked) {
          setNotFound(true);
          setGame(null);
          return;
        }
      } else {
        picked = list[0] || null;
      }

      setGame(picked);
      if (picked) {
        document.title = `${picked.name} Top-Up | 1TopupZone`;
        const schema = Array.isArray(picked.inputSchema) ? picked.inputSchema : [];
        const isLoginMode = schema.some((f) => f.secret || f.type === 'password');
        if (picked.isVoucher) setVerifiedIgn('Digital Voucher');
        else if (isLoginMode) setVerifiedIgn('Direct Account Login');
        else setVerifiedIgn(null);
      }
    } catch (err) {
      setLoadError(err.message || 'Failed to connect to the storefront catalog.');
    } finally {
      setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    setSelectedPack(null);
    setCheckoutModalOpen(false);
    setPlayerId('');
    setZoneId('');
    setCharname('');
    setVerifiedIgn(null);
    setVerifyError('');
    setAppliedCoupon(null);
    setCouponStatus(null);
    setOrderReceipt(null);
    setOrderFailure(null);
    setStage('select');
  }, [gameId]);

  useEffect(() => {
    loadGame();
  }, [loadGame, user?.id, user?.role]);

  useEffect(() => {
    if (!checkoutModalOpen) return undefined;
    document.body.classList.add('drawer-locked');
    const onKey = (e) => {
      if (e.key === 'Escape' && !paying) setCheckoutModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('drawer-locked');
      window.removeEventListener('keydown', onKey);
    };
  }, [checkoutModalOpen, paying]);

  const schemaInfo = useMemo(() => {
    const schema = Array.isArray(game?.inputSchema) ? game.inputSchema : [];
    const userField = schema.find((f) => f.key === 'userid') || null;
    const serverField = schema.find((f) => f.key === 'serverid') || null;
    const charField = schema.find((f) => f.key === 'charname') || null;
    const isVoucher = Boolean(game?.isVoucher);
    const isLoginMode = schema.some((f) => f.secret || f.type === 'password');
    const needsZone = !isVoucher && Boolean(serverField ? serverField.required !== false : game?.requiresZone);
    const needsChar = !isVoucher && Boolean(charField ? charField.required !== false : game?.requiresCharname);
    const serverOptions = Array.isArray(serverField?.options) ? serverField.options : [];
    return { userField, serverField, charField, isVoucher, isLoginMode, needsZone, needsChar, serverOptions };
  }, [game]);

  function resetVerificationOnly() {
    if (!schemaInfo.isVoucher && !schemaInfo.isLoginMode) {
      setVerifiedIgn(null);
      setVerifyError('');
    }
    if (stage === 'failed') {
      setOrderFailure(null);
      setStage('select');
    }
  }

  async function handleVerifyPlayer() {
    const pid = playerId.trim();
    const zid = zoneId.trim();
    const cval = charname.trim();

    if (!pid || pid.length < 3) {
      setVerifyError('Please enter a valid User ID / Player ID (at least 3 characters).');
      showToast('Please enter a valid User ID / Player ID', 'error');
      return;
    }
    if (schemaInfo.needsZone && !zid) {
      const msg = `Please enter or select ${schemaInfo.serverField?.label || 'Zone / Server ID'}.`;
      setVerifyError(msg);
      showToast(msg, 'error');
      return;
    }
    if (schemaInfo.needsChar && !cval) {
      const msg = `Please enter ${schemaInfo.charField?.label || 'Character Name'}.`;
      setVerifyError(msg);
      showToast(msg, 'error');
      return;
    }

    setVerifying(true);
    setVerifyError('');
    try {
      const data = await apiRequest('/api/verify-id', {
        method: 'POST',
        timeoutMs: 14000,
        body: { gameId: game.id, playerId: pid, zoneId: zid, charname: cval || undefined },
      });
      const player = data.player || data.data;
      if (data.success && player?.ign) {
        setVerifiedIgn(player.ign);
        setVerifiedRegion(player.region || 'Global Server');
        showToast(`Verified: ${player.ign}`, 'success');
      } else {
        setVerifiedIgn(null);
        const msg = data.error || 'Player ID not found on official server.';
        setVerifyError(msg);
        showToast(msg, 'error');
      }
    } catch (err) {
      setVerifiedIgn(null);
      const msg = err.message || 'Verification failed. Please check your ID and retry.';
      setVerifyError(msg);
      showToast(msg, 'error');
    } finally {
      setVerifying(false);
    }
  }

  async function handleApplyCoupon() {
    if (!selectedPack) {
      showToast('Select a package first', 'warning');
      return;
    }
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setCouponStatus({ ok: false, text: 'Enter a coupon code before clicking Apply.' });
      return;
    }
    try {
      const data = await apiRequest('/api/coupons/validate', {
        method: 'POST',
        body: { code, amount: Number(selectedPack.price) },
      });
      if (data.success && data.valid) {
        setAppliedCoupon(data);
        setCouponStatus({
          ok: true,
          text: `Coupon ${data.code} applied (-${Number(data.discountAmount).toFixed(2)} USDT)`,
        });
      }
    } catch (err) {
      setAppliedCoupon(null);
      setCouponStatus({ ok: false, text: err.message });
    }
  }

  async function handlePayNow() {
    if (isMaintenanceMode) {
      showToast('Checkout is paused during scheduled maintenance.', 'warning');
      return;
    }
    if (!user) {
      showToast('Please sign in to complete your wallet payment.', 'warning');
      openAuthModal('login');
      return;
    }

    setPaying(true);
    setOrderFailure(null);
    try {
      const data = await apiRequest('/api/orders/create', {
        method: 'POST',
        timeoutMs: 35000,
        body: {
          gameId: game.id,
          packageId: selectedPack.id,
          playerId: playerId.trim(),
          zoneId: zoneId.trim(),
          charname: charname.trim() || undefined,
          ign: verifiedIgn,
          couponCode: appliedCoupon?.code,
          paymentMethod: '1Topupzone USDT Wallet',
        },
      });
      showToast(data.message || 'Order Submitted Successfully!', 'success');
      if (data.walletBalance !== undefined) {
        setWalletBalance(Number(data.walletBalance));
      }
      await syncSession();
      setOrderReceipt(data.order);
      setStage('receipt');
    } catch (err) {
      if (err.status === 401) {
        showToast('Session expired. Please sign in again.', 'warning');
        openAuthModal('login');
        return;
      }

      if (err.data?.walletBalance !== undefined) {
        setWalletBalance(Number(err.data.walletBalance));
      }
      await syncSession();

      const lower = String(err.message || '').toLowerCase();
      const insufficient = lower.includes('insufficient');
      const refunded = Boolean(err.data?.refunded);
      const failedOrderId = err.data?.orderId || '';

      setOrderFailure({
        message: err.message || 'Order could not be completed.',
        insufficient,
        refunded,
        orderId: failedOrderId,
        refundAmount: err.data?.refundAmount,
        code: err.code || '',
      });
      setStage('failed');
      showToast(err.message || 'Order failed', 'error');
    } finally {
      setPaying(false);
    }
  }

  if (loading) {
    return (
      <div className="subpage-shell">
        <div className="page-card" style={{ textAlign: 'center', padding: '2.5rem' }}>
          <p style={{ color: 'var(--text-muted)' }}>Loading game catalog...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <ErrorPage
        code="503"
        title="Could Not Load Product Catalog"
        message={loadError}
        onRetry={loadGame}
      />
    );
  }

  if (notFound) {
    return (
      <ErrorPage
        code="404"
        title="Game Not Found"
        message={`No active top-up product matched "${gameId}". It may have been removed or renamed.`}
      />
    );
  }

  if (!game) {
    return (
      <ErrorPage
        code="404"
        title="No Active Products"
        message="There are currently no active top-up products published in the store catalog."
      />
    );
  }

  const basePrice = selectedPack ? Number(selectedPack.price) : 0;
  const finalPrice = appliedCoupon && selectedPack ? Number(appliedCoupon.finalAmount) : basePrice;
  const hasRequiredInputs = schemaInfo.isVoucher
    ? true
    : Boolean(
        playerId.trim() &&
          (!schemaInfo.needsZone || zoneId.trim()) &&
          (!schemaInfo.needsChar || charname.trim()) &&
          (schemaInfo.isLoginMode || verifiedIgn)
      );
  const readyToOrder = Boolean(selectedPack && !isMaintenanceMode && hasRequiredInputs);

  let hintText = '';
  if (isMaintenanceMode) hintText = 'Maintenance mode active';
  else if (!selectedPack) hintText = 'Select a package above to continue';
  else if (!schemaInfo.isVoucher && !schemaInfo.isLoginMode && (!playerId.trim() || !verifiedIgn)) {
    hintText = `${selectedPack.name} • Enter & verify Player ID`;
  } else {
    hintText = schemaInfo.isVoucher ? `${selectedPack.name} • Instant PIN` : `${selectedPack.name} • ${verifiedIgn || playerId}`;
  }

  return (
    <div className="subpage-shell">
      <div className="product-hero">
        <div className="product-hero-top">
          <img
            src={game.image || FALLBACK_IMG}
            alt={game.name}
            className="product-cover-img"
            onError={(e) => {
              e.currentTarget.src = FALLBACK_IMG;
            }}
          />
          <div>
            <h1>{game.name}</h1>
            <p className="product-company-name">{game.publisher || 'Official Publisher'}</p>
            {game.pricingTier === 'reseller' && (
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="product-instant-pill" style={{ background: '#0F766E', color: '#FFFFFF' }}>
                  Reseller Rate Active
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Step 1: Select Package First */}
      <div className="page-card">
        <h2>1. Select Recharge Package</h2>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          {schemaInfo.isVoucher
            ? 'Choose a voucher package to open instant checkout.'
            : 'Choose a recharge package to enter your ID details and complete checkout.'}
        </p>

        {(!game.packages || game.packages.length === 0) ? (
          <div style={{ marginTop: '1rem' }}>
            <AlertBanner
              variant="warning"
              title="No Packages Configured"
              message="This game does not have active recharge packages right now. Please check another game or contact support."
            />
          </div>
        ) : (
          <div className="pack-grid-page">
            {game.packages.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pack-tile ${selectedPack?.id === p.id ? 'selected' : ''}`}
                onClick={() => {
                  setSelectedPack(p);
                  setAppliedCoupon(null);
                  setCouponStatus(null);
                  setOrderFailure(null);
                  setOrderReceipt(null);
                  setStage('select');
                  setCheckoutModalOpen(true);
                }}
              >
                {p.discount && <span className="pack-tag-badge">{p.discount}</span>}
                <span className="pack-tile-title">{p.name}</span>
                <span className="pack-tile-price">{Number(p.price).toFixed(2)} USDT</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compact Sticky Wallet Bar */}
      <div className="sticky-payment-dock">
        <div className="sticky-wallet-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span style={{ fontSize: '1.25rem' }}>💳</span>
            <div>
              <strong style={{ fontSize: '0.88rem', color: 'var(--forest-green)', display: 'block' }}>
                1TopupZone Wallet
              </strong>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                Balance:{' '}
                <strong style={{ color: 'var(--forest-green)' }}>
                  {walletBalance === null ? 'Sign in required' : `${walletBalance.toFixed(2)} USDT`}
                </strong>
              </span>
            </div>
          </div>
          <Link
            to="/wallet"
            style={{
              fontSize: '0.74rem',
              fontWeight: 700,
              color: '#059669',
              background: 'rgba(16,185,129,0.12)',
              padding: '5px 11px',
              borderRadius: 999,
            }}
          >
            + Add Balance
          </Link>
        </div>

        <div className="sticky-action-row">
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{hintText}</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--forest-green)' }}>
              {selectedPack ? `${finalPrice.toFixed(2)} USDT` : '--'}
            </div>
          </div>
          <button
            type="button"
            className="neu-btn pink-btn"
            disabled={!selectedPack || isMaintenanceMode}
            onClick={() => {
              if (!selectedPack) return;
              setCheckoutModalOpen(true);
            }}
          >
            {stage === 'receipt' ? 'View Receipt' : 'Continue Checkout'}
          </button>
        </div>
      </div>

      {/* Checkout Popup Modal (Account ID / Server / Promo / Order Confirmation) */}
      {checkoutModalOpen && selectedPack && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !paying) setCheckoutModalOpen(false);
          }}
        >
          <div className="modal-card checkout-modal-card" role="dialog" aria-modal="true" aria-labelledby="checkoutModalTitle">
            <button
              type="button"
              className="modal-close-btn"
              aria-label="Close checkout"
              disabled={paying}
              onClick={() => setCheckoutModalOpen(false)}
            >
              ✕
            </button>

            <div className="checkout-modal-head">
              <img
                src={game.image || FALLBACK_IMG}
                alt={game.name}
                className="checkout-modal-thumb"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_IMG;
                }}
              />
              <div>
                <h3 id="checkoutModalTitle" style={{ fontSize: '1.08rem', fontWeight: 800, color: 'var(--forest-green)', margin: 0 }}>
                  {game.name}
                </h3>
                <span className="checkout-pack-pill">
                  {selectedPack.name} • {Number(selectedPack.price).toFixed(2)} USDT
                </span>
              </div>
            </div>

            <div className="sticky-wallet-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <span style={{ fontSize: '1.1rem' }}>💳</span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Wallet:{' '}
                  <strong style={{ color: 'var(--forest-green)' }}>
                    {walletBalance === null ? 'Sign in required' : `${walletBalance.toFixed(2)} USDT`}
                  </strong>
                </span>
              </div>
              <Link
                to="/wallet"
                onClick={() => setCheckoutModalOpen(false)}
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: '#059669',
                  background: 'rgba(16,185,129,0.12)',
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                + Add Balance
              </Link>
            </div>

            {stage === 'select' && (
              <>
                {game.fieldNotes && (
                  <AlertBanner variant="info" title="Important Note" message={game.fieldNotes} />
                )}

                {schemaInfo.isVoucher ? (
                  <AlertBanner
                    variant="success"
                    title="Instant Digital Voucher / PIN"
                    message="No Player ID or password needed. Confirm your order below to receive your digital PIN."
                  />
                ) : (
                  <div className="subpage-form">
                    <div>
                      <label htmlFor="prodPlayerId">{schemaInfo.userField?.label || 'Player ID / User ID'}</label>
                      <input
                        id="prodPlayerId"
                        type={
                          schemaInfo.userField?.type === 'email'
                            ? 'email'
                            : schemaInfo.userField?.type === 'password'
                            ? 'password'
                            : 'text'
                        }
                        className="subpage-input"
                        placeholder={`Enter ${schemaInfo.userField?.label || 'your in-game Player ID'}`}
                        value={playerId}
                        onChange={(e) => {
                          setPlayerId(e.target.value);
                          resetVerificationOnly();
                        }}
                      />
                    </div>

                    {(schemaInfo.needsZone || schemaInfo.serverField?.key) && (
                      <div>
                        <label htmlFor="prodZoneField">{schemaInfo.serverField?.label || 'Zone ID / Server ID'}</label>
                        {schemaInfo.serverOptions.length > 0 ? (
                          <select
                            id="prodZoneField"
                            className="subpage-select"
                            value={zoneId}
                            onChange={(e) => {
                              setZoneId(e.target.value);
                              resetVerificationOnly();
                            }}
                          >
                            <option value="">Select {schemaInfo.serverField?.label || 'Server'}...</option>
                            {schemaInfo.serverOptions.map((o) => {
                              const val = typeof o === 'object' ? o.value ?? o.id ?? '' : o;
                              const label = typeof o === 'object' ? o.label ?? val : o;
                              return (
                                <option key={String(val)} value={String(val)}>
                                  {label}
                                </option>
                              );
                            })}
                          </select>
                        ) : (
                          <input
                            id="prodZoneField"
                            type={schemaInfo.serverField?.type === 'password' ? 'password' : 'text'}
                            className="subpage-input"
                            placeholder={
                              schemaInfo.serverField?.type === 'password'
                                ? `Enter ${schemaInfo.serverField.label}`
                                : 'e.g. 2049'
                            }
                            value={zoneId}
                            onChange={(e) => {
                              setZoneId(e.target.value);
                              resetVerificationOnly();
                            }}
                          />
                        )}
                      </div>
                    )}

                    {schemaInfo.needsChar && (
                      <div>
                        <label htmlFor="prodCharname">{schemaInfo.charField?.label || 'Character Name'}</label>
                        <input
                          id="prodCharname"
                          type="text"
                          className="subpage-input"
                          placeholder={`Enter ${schemaInfo.charField?.label || 'Character Name'}`}
                          value={charname}
                          onChange={(e) => setCharname(e.target.value)}
                        />
                      </div>
                    )}

                    {!schemaInfo.isLoginMode && (
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="neu-btn primary-btn"
                          disabled={verifying}
                          onClick={handleVerifyPlayer}
                        >
                          {verifying
                            ? 'Verifying...'
                            : verifiedIgn
                            ? `✓ Verified: ${verifiedIgn}`
                            : 'Verify Ingame Name'}
                        </button>
                      </div>
                    )}

                    {verifiedIgn && !schemaInfo.isLoginMode && (
                      <AlertBanner
                        variant="success"
                        title="Player Verified"
                        message={`${verifiedIgn} (${verifiedRegion})`}
                      />
                    )}

                    {verifyError && (
                      <AlertBanner
                        variant="error"
                        title="Verification Failed"
                        message={verifyError}
                        actionLabel="Retry"
                        onAction={handleVerifyPlayer}
                      />
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="text"
                    className="subpage-input"
                    placeholder="Promo / Coupon Code (optional)"
                    style={{ flex: 1, textTransform: 'uppercase' }}
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                  />
                  <button type="button" className="neu-btn" onClick={handleApplyCoupon}>
                    Apply
                  </button>
                </div>

                {couponStatus && (
                  <AlertBanner
                    variant={couponStatus.ok ? 'success' : 'error'}
                    title={couponStatus.ok ? 'Coupon Applied' : 'Invalid Coupon'}
                    message={couponStatus.text}
                    onDismiss={() => setCouponStatus(null)}
                  />
                )}

                <div className="summary-box">
                  <div className="summary-row">
                    <span style={{ color: 'var(--text-muted)' }}>Package:</span>
                    <strong style={{ color: 'var(--forest-green)' }}>{selectedPack.name}</strong>
                  </div>
                  <div className="summary-row">
                    <span style={{ color: 'var(--text-muted)' }}>Account / IGN:</span>
                    <strong style={{ color: 'var(--forest-green)' }}>
                      {schemaInfo.isVoucher
                        ? 'Instant Digital PIN'
                        : playerId.trim()
                        ? `${playerId.trim()}${verifiedIgn ? ` (${verifiedIgn})` : ''}`
                        : 'Enter ID above'}
                    </strong>
                  </div>
                  {appliedCoupon && (
                    <div className="summary-row">
                      <span style={{ color: 'var(--text-muted)' }}>Promo Discount:</span>
                      <strong className="green-text">-{Number(appliedCoupon.discountAmount).toFixed(2)} USDT</strong>
                    </div>
                  )}
                  <div className="summary-row">
                    <span style={{ color: 'var(--text-muted)' }}>Gateway Fee:</span>
                    <strong className="green-text">0.00 USDT</strong>
                  </div>
                  <hr style={{ border: 0, borderTop: '1px dashed var(--butter-cream-border)' }} />
                  <div className="summary-row" style={{ alignItems: 'baseline' }}>
                    <span style={{ fontWeight: 700, color: 'var(--forest-green)' }}>Total Payable:</span>
                    <strong style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--hot-pink)' }}>
                      {finalPrice.toFixed(2)} USDT
                    </strong>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.65rem' }}>
                  <button
                    type="button"
                    className="neu-btn"
                    disabled={paying}
                    onClick={() => setCheckoutModalOpen(false)}
                  >
                    Change Pack
                  </button>
                  <button
                    type="button"
                    className="neu-btn pink-btn"
                    style={{ flex: 1 }}
                    disabled={!readyToOrder || paying}
                    onClick={handlePayNow}
                  >
                    {paying ? 'Processing Wallet Payment...' : 'Confirm & Pay'}
                  </button>
                </div>
              </>
            )}

            {stage === 'failed' && orderFailure && (
              <div className="order-failed-box" role="alert">
                <h3>
                  {orderFailure.insufficient
                    ? 'Insufficient Wallet Balance'
                    : orderFailure.refunded
                    ? 'Order Dispatch Failed — Refunded Automatically'
                    : 'Order Failed'}
                </h3>
                <p style={{ fontSize: '0.88rem', lineHeight: 1.5 }}>{orderFailure.message}</p>

                <div className="order-failed-meta">
                  {orderFailure.orderId && (
                    <span>
                      Order Ref: <strong className="mono">{orderFailure.orderId}</strong>
                    </span>
                  )}
                  {orderFailure.refunded && orderFailure.refundAmount != null && (
                    <span className="green-text">
                      Refunded: +{Number(orderFailure.refundAmount).toFixed(2)} USDT
                    </span>
                  )}
                  {walletBalance !== null && (
                    <span>
                      Current Balance: <strong>{walletBalance.toFixed(2)} USDT</strong>
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: 4 }}>
                  {orderFailure.insufficient ? (
                    <Link to="/wallet" onClick={() => setCheckoutModalOpen(false)} className="neu-btn pink-btn">
                      Add Balance in Wallet
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="neu-btn pink-btn"
                      disabled={paying}
                      onClick={handlePayNow}
                    >
                      {paying ? 'Retrying...' : 'Retry Order'}
                    </button>
                  )}
                  <button type="button" className="neu-btn" onClick={() => setStage('select')}>
                    Edit Details
                  </button>
                  <Link to="/queries" onClick={() => setCheckoutModalOpen(false)} className="neu-btn">
                    Contact Support
                  </Link>
                </div>
              </div>
            )}

            {stage === 'receipt' && orderReceipt && (
              <div className="receipt-box">
                <div className="receipt-row">
                  <span>Order:</span>
                  <strong className="pink-text">{orderReceipt.orderId}</strong>
                </div>
                {orderReceipt.reference && (
                  <div className="receipt-row">
                    <span>Reference:</span>
                    <span className="mono">{orderReceipt.reference}</span>
                  </div>
                )}
                <div className="receipt-row">
                  <span>IGN:</span>
                  <strong>{orderReceipt.ign}</strong>
                </div>
                <div className="receipt-row">
                  <span>Paid:</span>
                  <strong>{Number(orderReceipt.amount).toFixed(2)} USDT</strong>
                </div>
                {orderReceipt.voucher && (
                  <div className="receipt-row">
                    <span>Voucher PIN:</span>
                    <strong className="pink-text mono">{orderReceipt.voucher}</strong>
                  </div>
                )}
                {orderReceipt.sn && (
                  <div className="receipt-row">
                    <span>Serial No:</span>
                    <span className="mono">{orderReceipt.sn}</span>
                  </div>
                )}
                <div className="receipt-row">
                  <span>Status:</span>
                  <span className="green-text">
                    🟢 {orderReceipt.status} ({orderReceipt.apiLatency})
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.65rem', marginTop: '0.85rem', alignItems: 'center' }}>
                  <button type="button" className="neu-btn" onClick={() => setCheckoutModalOpen(false)}>
                    Done
                  </button>
                  <Link
                    to={`/track-order?orderId=${encodeURIComponent(orderReceipt.orderId)}`}
                    onClick={() => setCheckoutModalOpen(false)}
                    className="neu-btn primary-btn"
                    style={{ flex: 1, textAlign: 'center' }}
                  >
                    Track Delivery Status →
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
