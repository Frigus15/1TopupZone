import { useCallback, useEffect, useState } from 'react';
import { adminRequest, getAdminToken } from '../../api/admin';
import { useToast } from '../../context/ToastContext';
import { TableRowsSkeleton } from '../../components/Skeleton';

const ORDER_STATUSES = ['all', 'Completed', 'Processing', 'Pending', 'Failed', 'Refunded'];

export default function AdminOrdersTab({
  onUnauthorized,
  onOrderChanged,
  inspectedOrderDetail,
  onInspectOrder,
  onCloseInspect,
  statusModalOrderId,
  onOpenStatusModal,
  onCloseStatusModal,
  onRefundOrder,
}) {
  const { showToast } = useToast();
  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);

  const [voucherPin, setVoucherPin] = useState('');
  const [voucherSn, setVoucherSn] = useState('');
  const [newStatus, setNewStatus] = useState('Completed');
  const [statusNote, setStatusNote] = useState('');

  const loadOrders = useCallback(async (st = statusFilter, q = search) => {
    setLoading(true);
    try {
      let url = '/api/admin/orders?limit=100';
      if (st !== 'all') url += `&status=${encodeURIComponent(st)}`;
      if (q.trim()) url += `&search=${encodeURIComponent(q.trim())}`;
      const data = await adminRequest(url, {}, { onUnauthorized });
      if (data?.success) setOrders(data.orders || []);
    } catch (err) {
      if (err.message !== 'Unauthorized') showToast('Error loading orders', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, onUnauthorized, showToast]);

  useEffect(() => {
    loadOrders(statusFilter, search);
  }, [statusFilter, search, loadOrders]);

  useEffect(() => {
    if (inspectedOrderDetail?.order) {
      setVoucherPin(inspectedOrderDetail.order.voucher || '');
      setVoucherSn(inspectedOrderDetail.order.sn || '');
    }
  }, [inspectedOrderDetail]);

  function copyText(text, msg = 'Copied to clipboard!') {
    navigator.clipboard.writeText(text);
    showToast(msg, 'pink');
  }

  function toggleOne(oid) {
    setSelectedIds((prev) => (prev.includes(oid) ? prev.filter((x) => x !== oid) : [...prev, oid]));
  }

  function toggleAll(checked) {
    setSelectedIds(checked ? orders.map((o) => o.orderId) : []);
  }

  async function executeBulkStatus(status) {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Change ${selectedIds.length} order(s) to "${status}"?`)) return;
    try {
      const res = await adminRequest(
        '/api/admin/orders/bulk-status',
        {
          method: 'POST',
          body: { orderIds: selectedIds, status, adminNote: `Bulk updated by Admin to ${status}` },
        },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        setSelectedIds([]);
        loadOrders();
        onOrderChanged?.();
      } else {
        showToast(res.error || 'Bulk update failed', 'error');
      }
    } catch {
      showToast('Network error in bulk update', 'error');
    }
  }

  function exportSelectedCsv() {
    if (selectedIds.length === 0) return;
    const picked = orders.filter((o) => selectedIds.includes(o.orderId));
    const headers = ['Order ID', 'Date', 'Game', 'Package', 'Player ID', 'Zone ID', 'IGN', 'Amount (USDT)', 'Status', 'Voucher PIN', 'Serial Number'];
    const rows = picked.map((o) => [
      `"${o.orderId || ''}"`,
      `"${new Date(o.createdAt).toISOString()}"`,
      `"${(o.gameName || '').replace(/"/g, '""')}"`,
      `"${(o.packageTitle || '').replace(/"/g, '""')}"`,
      `"${o.playerId || ''}"`,
      `"${o.zoneId || ''}"`,
      `"${(o.ign || '').replace(/"/g, '""')}"`,
      Number(o.amount || 0).toFixed(2),
      `"${o.status || ''}"`,
      `"${o.voucher || ''}"`,
      `"${o.sn || ''}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Selected_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast(`✓ Exported ${picked.length} orders to CSV!`, 'pink');
  }

  async function exportAll(format = 'csv') {
    showToast(`Preparing ${format.toUpperCase()} export...`, 'pink');
    let url = `/api/admin/orders/export?format=${format}`;
    if (statusFilter !== 'all') url += `&status=${encodeURIComponent(statusFilter)}`;
    if (search.trim()) url += `&search=${encodeURIComponent(search.trim())}`;
    try {
      const res = await fetch(url, {
        credentials: 'same-origin',
        headers: { Authorization: `Bearer ${getAdminToken()}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `1Topupzone_Orders_${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(`✓ Exported orders as ${format.toUpperCase()}!`, 'pink');
    } catch (err) {
      showToast('Export failed: ' + err.message, 'error');
    }
  }

  async function retryOrder(orderId) {
    try {
      showToast(`Re-dispatching ${orderId} to Topix...`, 'pink');
      const res = await adminRequest(`/api/admin/orders/${orderId}/retry`, { method: 'POST' }, { onUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        loadOrders();
        onOrderChanged?.();
      } else {
        showToast(res.error || 'Retry failed', 'error');
      }
    } catch {
      showToast('Retry error', 'error');
    }
  }

  async function handleVoucherSave(e) {
    e.preventDefault();
    const orderId = inspectedOrderDetail?.order?.orderId;
    if (!orderId) return;
    try {
      const res = await adminRequest(
        `/api/admin/orders/${orderId}`,
        { method: 'PUT', body: { voucher: voucherPin.trim(), sn: voucherSn.trim() } },
        { onUnauthorized }
      );
      if (res.success) {
        showToast('✓ Voucher PIN & Serial saved!', 'pink');
        onInspectOrder(orderId);
        loadOrders();
      } else {
        showToast(res.error || 'Failed to save voucher', 'error');
      }
    } catch {
      showToast('Network error saving voucher codes', 'error');
    }
  }

  function autoGenPin() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const seg = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    setVoucherPin(`1TOP-${seg()}-${seg()}-${seg()}`);
    setVoucherSn(`SN-${Date.now().toString().slice(-8)}`);
    showToast('Generated fresh voucher PIN & SN!', 'pink');
  }

  async function handleStatusSubmit(e) {
    e.preventDefault();
    if (!statusModalOrderId) return;
    try {
      const res = await adminRequest(
        `/api/admin/orders/${statusModalOrderId}/status`,
        { method: 'PATCH', body: { status: newStatus, note: statusNote.trim() } },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(`Order status updated to ${newStatus}`, 'pink');
        setStatusNote('');
        onCloseStatusModal();
        loadOrders();
        onOrderChanged?.();
      }
    } catch {
      showToast('Status update failed', 'error');
    }
  }

  const inspectedOrder = inspectedOrderDetail?.order;
  const inspectedUser = inspectedOrderDetail?.user;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="admin-card">
        <div className="admin-card-head">
          <div className="filter-pills-row">
            {ORDER_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                className={`filter-pill ${statusFilter === st ? 'active' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {st === 'all' ? 'All Orders' : st}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="subpage-input"
              style={{ width: 220, padding: '0.48rem 0.75rem', fontSize: '0.82rem' }}
              placeholder="Search Order ID, Player ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="button" className="action-btn-sm" onClick={() => exportAll('csv')}>
              📥 CSV
            </button>
            <button type="button" className="action-btn-sm" onClick={() => exportAll('json')}>
              📥 JSON
            </button>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.5rem',
              padding: '0.65rem 0.9rem',
              marginBottom: '0.9rem',
              borderRadius: 10,
              background: 'rgba(20, 66, 52, 0.08)',
            }}
          >
            <strong style={{ fontSize: '0.84rem', color: 'var(--forest-green)' }}>
              {selectedIds.length} order{selectedIds.length > 1 ? 's' : ''} selected
            </strong>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button type="button" className="action-btn-sm" onClick={() => executeBulkStatus('Completed')}>
                ✅ Mark Completed
              </button>
              <button type="button" className="action-btn-sm" onClick={() => executeBulkStatus('Failed')}>
                ❌ Mark Failed
              </button>
              <button type="button" className="action-btn-sm" onClick={exportSelectedCsv}>
                📤 Export Selected CSV
              </button>
              <button type="button" className="action-btn-sm" onClick={() => setSelectedIds([])}>
                Clear
              </button>
            </div>
          </div>
        )}

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={orders.length > 0 && selectedIds.length === orders.length}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                </th>
                <th>Order ID</th>
                <th>Date</th>
                <th>Game &amp; Pack</th>
                <th>Player</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Voucher PIN</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableRowsSkeleton cols={9} rows={6} />
              ) : orders.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                    No matching orders found.
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const trackUrl = `${window.location.origin}/track-order?orderId=${encodeURIComponent(o.orderId)}`;
                  const waMsg = encodeURIComponent(
                    `Hello ${o.ign || 'Customer'}! 🎮 Your 1TopupZone order #${o.orderId} for ${o.gameName} (${o.packageTitle}) has been updated. Status: ${o.status}.${o.voucher ? ` Voucher PIN: ${o.voucher}` : ''} Track live: ${trackUrl}`
                  );
                  return (
                    <tr key={o.orderId}>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(o.orderId)}
                          onChange={() => toggleOne(o.orderId)}
                        />
                      </td>
                      <td>
                        <span className="copy-chip" onClick={() => copyText(o.orderId, 'Order ID copied!')}>
                          {o.orderId}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {new Date(o.createdAt).toLocaleDateString()}{' '}
                        {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td>
                        <strong>{o.gameName}</strong>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{o.packageTitle}</div>
                      </td>
                      <td>
                        <span className="copy-chip" onClick={() => copyText(o.playerId, 'Player ID copied!')}>
                          {o.playerId}
                        </span>
                        {o.zoneId && <small> ({o.zoneId})</small>}
                        <div style={{ fontSize: '0.74rem', color: 'var(--forest-green)', fontWeight: 700 }}>
                          {o.ign || 'Player'}
                        </div>
                      </td>
                      <td><strong>{Number(o.amount).toFixed(2)} USDT</strong></td>
                      <td><span className={`status-badge status-${o.status}`}>{o.status}</span></td>
                      <td>
                        {o.voucher ? (
                          <span
                            className="copy-chip"
                            style={{ color: 'var(--forest-green)' }}
                            onClick={() => copyText(o.voucher, 'Voucher PIN copied!')}
                          >
                            {o.voucher}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem' }}>None</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <button type="button" className="action-btn-sm" onClick={() => onInspectOrder(o.orderId)}>
                            👁️ Inspect
                          </button>
                          <a href={`https://wa.me/?text=${waMsg}`} target="_blank" rel="noopener noreferrer" className="action-btn-sm">
                            💬
                          </a>
                          <button type="button" className="action-btn-sm" onClick={() => copyText(trackUrl, 'Tracking link copied!')}>
                            📋
                          </button>
                          <button type="button" className="action-btn-sm" onClick={() => onOpenStatusModal(o.orderId)}>
                            ✏️
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspect Order Modal */}
      {inspectedOrder && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseInspect();
          }}
        >
          <div className="modal-card neu-convex" style={{ maxWidth: 680, padding: '1.5rem' }}>
            <button type="button" className="modal-close-btn" onClick={onCloseInspect}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', fontWeight: 800 }}>
              Order #{inspectedOrder.orderId}
            </h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
              Created: {new Date(inspectedOrder.createdAt).toLocaleString()} • Status:{' '}
              <span className={`status-badge status-${inspectedOrder.status}`}>{inspectedOrder.status}</span>
            </p>

            <div className="subpage-grid-2" style={{ marginBottom: '1rem' }}>
              <div className="stat-tile">
                <span className="stat-tile-label">Player &amp; Game</span>
                <div><strong>{inspectedOrder.gameName}</strong> — {inspectedOrder.packageTitle}</div>
                <div style={{ fontSize: '0.84rem' }}>Player ID: {inspectedOrder.playerId} {inspectedOrder.zoneId ? `(${inspectedOrder.zoneId})` : ''}</div>
                <div style={{ fontSize: '0.84rem' }}>IGN: {inspectedOrder.ign || '-'}</div>
              </div>
              <div className="stat-tile">
                <span className="stat-tile-label">Payment &amp; Gateway</span>
                <div><strong>{Number(inspectedOrder.amount).toFixed(2)} USDT</strong></div>
                <div style={{ fontSize: '0.82rem' }}>Ref: <code className="mono">{inspectedOrder.reference || '-'}</code></div>
                <div style={{ fontSize: '0.82rem' }}>Customer: {inspectedUser?.username || 'Member'} ({inspectedUser?.id || inspectedOrder.userId})</div>
                {(inspectedUser?.email || inspectedUser?.phone) && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    {inspectedUser?.phone ? `Phone: ${inspectedUser.phone}` : ''}
                    {inspectedUser?.phone && inspectedUser?.email ? ' • ' : ''}
                    {inspectedUser?.email || ''}
                  </div>
                )}
              </div>
            </div>

            <form className="subpage-form" onSubmit={handleVoucherSave} style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ margin: 0 }}>Voucher PIN &amp; Serial Number</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="action-btn-sm" onClick={autoGenPin}>🎲 Auto Generate</button>
                  <button
                    type="button"
                    className="action-btn-sm"
                    onClick={() => {
                      if (!voucherPin.trim()) return showToast('Enter or generate a PIN first', 'error');
                      copyText(
                        `🎮 1TOPUPZONE ORDER FULFILLMENT\nOrder: ${inspectedOrder.orderId}\nVoucher PIN: ${voucherPin}\n${voucherSn ? `Serial: ${voucherSn}\n` : ''}Track: https://1topupzone.com/track-order?orderId=${inspectedOrder.orderId}`,
                        '✓ Voucher card copied!'
                      );
                    }}
                  >
                    📋 Copy Card
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="subpage-input"
                  style={{ flex: 1 }}
                  placeholder="Voucher PIN"
                  value={voucherPin}
                  onChange={(e) => setVoucherPin(e.target.value)}
                />
                <input
                  type="text"
                  className="subpage-input"
                  style={{ flex: 1 }}
                  placeholder="Serial No"
                  value={voucherSn}
                  onChange={(e) => setVoucherSn(e.target.value)}
                />
                <button type="submit" className="neu-btn pink-btn">Save PIN</button>
              </div>
            </form>

            {(inspectedOrder.deliverySteps || []).length > 0 && (
              <div style={{ marginBottom: '1rem' }}>
                <strong style={{ fontSize: '0.84rem', color: 'var(--forest-green)' }}>Delivery Timeline</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                  {inspectedOrder.deliverySteps.map((s, idx) => (
                    <div key={idx} style={{ fontSize: '0.82rem', display: 'flex', gap: 8 }}>
                      <span>{s.status === 'done' ? '✅' : s.status === 'failed' ? '❌' : '⏳'}</span>
                      <span>
                        <strong>{s.step}</strong>{' '}
                        <span style={{ color: 'var(--text-muted)' }}>{s.timestamp}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="neu-btn"
                onClick={() => {
                  onCloseInspect();
                  onOpenStatusModal(inspectedOrder.orderId);
                }}
              >
                ✏️ Change Status
              </button>
              <button type="button" className="neu-btn primary-btn" onClick={() => retryOrder(inspectedOrder.orderId)}>
                🔄 Retry Topix
              </button>
              {inspectedOrder.status !== 'Refunded' && (
                <button
                  type="button"
                  className="neu-btn"
                  style={{ color: '#DC2626' }}
                  onClick={() => onRefundOrder(inspectedOrder.orderId)}
                >
                  💸 Refund to Wallet
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Status Change Modal */}
      {statusModalOrderId && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseStatusModal();
          }}
        >
          <div className="modal-card neu-convex auth-modal-card">
            <button type="button" className="modal-close-btn" onClick={onCloseStatusModal}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.75rem' }}>
              Update Status • {statusModalOrderId}
            </h3>
            <form className="subpage-form" onSubmit={handleStatusSubmit}>
              <div>
                <label>New Status</label>
                <select className="subpage-select" value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                  <option value="Completed">Completed</option>
                  <option value="Processing">Processing</option>
                  <option value="Pending">Pending</option>
                  <option value="Failed">Failed</option>
                  <option value="Refunded">Refunded</option>
                </select>
              </div>
              <div>
                <label>Admin Note (optional)</label>
                <input
                  type="text"
                  className="subpage-input"
                  placeholder="Optional note..."
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                />
              </div>
              <button type="submit" className="neu-btn pink-btn full-width">Update Status</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
