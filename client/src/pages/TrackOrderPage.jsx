import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import AlertBanner from '../components/AlertBanner';
import { CardListSkeleton } from '../components/Skeleton';
import '../styles/subpages.css';

export default function TrackOrderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialId = searchParams.get('orderId') || '';

  const [orderIdInput, setOrderIdInput] = useState(initialId);
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState(null);

  const lookupOrder = useCallback(async (id) => {
    const clean = String(id || '').trim();
    if (!clean) return;
    setLoading(true);
    setErrorInfo(null);
    setOrder(null);
    try {
      const data = await apiRequest(`/api/orders/${encodeURIComponent(clean)}`);
      if (data?.success && data.order) {
        setOrder(data.order);
      } else {
        setErrorInfo({ variant: 'warning', title: 'Order Not Found', message: `No order found matching "${clean}".`, canRetry: false });
      }
    } catch (err) {
      if (err.status === 404) {
        setErrorInfo({
          variant: 'warning',
          title: 'Order Not Found',
          message: `Order "${clean}" was not found. Double-check your Order ID and try again.`,
          canRetry: false,
        });
      } else {
        setErrorInfo({
          variant: 'error',
          title: 'Tracking Lookup Failed',
          message: err.message || 'Could not connect to Order Tracking API.',
          canRetry: true,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialId) lookupOrder(initialId);
  }, [initialId, lookupOrder]);

  function handleSubmit(e) {
    e.preventDefault();
    const clean = orderIdInput.trim();
    if (!clean) return;
    setSearchParams({ orderId: clean });
    lookupOrder(clean);
  }

  const stLower = String(order?.status || '').toLowerCase();
  const isFailed = stLower === 'failed' || stLower === 'refunded' || stLower === 'cancelled';

  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>🔍 Track Your Order</h1>
          <p>Enter your Order ID (e.g. 1TOPUPZONE2381683MSN) to inspect live automated injection status.</p>
        </div>
      </div>

      <div className="page-card">
        <form className="subpage-form" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="trackIdInput">Order ID</label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <input
                id="trackIdInput"
                type="text"
                className="subpage-input"
                style={{ flex: 1, minWidth: 220 }}
                placeholder="Enter Order ID (e.g. 1TOPUPZONE2381683MSN)"
                value={orderIdInput}
                onChange={(e) => setOrderIdInput(e.target.value)}
                required
              />
              <button type="submit" className="neu-btn pink-btn" disabled={loading}>
                {loading ? 'Checking...' : 'Check Live Status'}
              </button>
            </div>
          </div>
        </form>

        <div style={{ marginTop: '1.25rem' }}>
          {loading && <CardListSkeleton rows={2} />}

          {errorInfo && (
            <AlertBanner
              variant={errorInfo.variant}
              title={errorInfo.title}
              message={errorInfo.message}
              actionLabel={errorInfo.canRetry ? 'Retry' : ''}
              onAction={errorInfo.canRetry ? () => lookupOrder(orderIdInput) : null}
            />
          )}

          {order && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {isFailed && (
                <AlertBanner
                  variant="error"
                  title={`Order ${order.status}`}
                  message={
                    order.refunded
                      ? `Delivery could not be completed and ${Number(order.amount).toFixed(2)} USDT was automatically refunded to your wallet.`
                      : 'Delivery did not succeed. Contact support with your Order ID if you need assistance.'
                  }
                />
              )}

              <div className="receipt-box">
                <div className="receipt-row">
                  <span>Order ID:</span>
                  <strong className="pink-text">{order.orderId}</strong>
                </div>
                <div className="receipt-row">
                  <span>Status:</span>
                  <span className={isFailed ? 'pink-text' : 'green-text'}>{order.status}</span>
                </div>
                <div className="receipt-row">
                  <span>Game &amp; Pack:</span>
                  <strong>
                    {order.gameName} • {order.packageTitle}
                  </strong>
                </div>
                <div className="receipt-row">
                  <span>Player ID:</span>
                  <span>
                    {order.playerId} ({order.ign || 'Player'})
                  </span>
                </div>
                <div className="receipt-row">
                  <span>Amount:</span>
                  <strong>{Number(order.amount).toFixed(2)} USDT</strong>
                </div>
                {order.voucher && (
                  <div className="receipt-row">
                    <span>Voucher Code:</span>
                    <strong className="pink-text mono">{order.voucher}</strong>
                  </div>
                )}
                {order.sn && (
                  <div className="receipt-row">
                    <span>Serial No:</span>
                    <span className="mono">{order.sn}</span>
                  </div>
                )}
                <div className="receipt-row">
                  <span>Gateway Speed:</span>
                  <span>{order.apiLatency || '0.9s'}</span>
                </div>
              </div>

              {Array.isArray(order.deliverySteps) && order.deliverySteps.length > 0 && (
                <div className="page-card" style={{ padding: '1rem 1.2rem' }}>
                  <h3 style={{ marginTop: 0, marginBottom: '0.5rem' }}>Delivery Timeline</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {order.deliverySteps.map((s, idx) => (
                      <div key={idx} style={{ fontSize: '0.84rem', display: 'flex', gap: 8 }}>
                        <span>{s.status === 'done' ? '✓' : s.status === 'failed' ? '✕' : '⏳'}</span>
                        <span>
                          <strong>{s.step}</strong>{' '}
                          <span style={{ color: 'var(--text-muted)' }}>{s.timestamp}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {isFailed && (
                <div>
                  <Link to="/queries" className="neu-btn">
                    Need help? Submit Support Ticket →
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
