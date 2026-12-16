import { useCallback, useEffect, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';
import { TableRowsSkeleton } from '../../components/Skeleton';

export default function AdminCouponsTab({ onUnauthorized }) {
  const { showToast } = useToast();
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);

  const [form, setForm] = useState({
    code: '',
    title: '',
    discountType: 'percent',
    discountValue: '10',
    minSpend: '0.00',
    usageLimit: '100',
    expiryDate: '',
  });

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminRequest('/api/admin/coupons', {}, { onUnauthorized });
      if (res.success && res.coupons) setCoupons(res.coupons);
    } catch (err) {
      if (err.message !== 'Unauthorized') showToast('Failed to load coupons', 'error');
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized, showToast]);

  useEffect(() => {
    loadCoupons();
  }, [loadCoupons]);

  async function handleCreate(e) {
    e.preventDefault();
    try {
      const res = await adminRequest(
        '/api/admin/coupons',
        {
          method: 'POST',
          body: {
            code: form.code.trim().toUpperCase(),
            title: form.title.trim(),
            discountType: form.discountType,
            discountValue: parseFloat(form.discountValue),
            minSpend: parseFloat(form.minSpend) || 0,
            usageLimit: parseInt(form.usageLimit, 10) || 100,
            expiryDate: form.expiryDate || null,
          },
        },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        setAddOpen(false);
        setForm({ code: '', title: '', discountType: 'percent', discountValue: '10', minSpend: '0.00', usageLimit: '100', expiryDate: '' });
        loadCoupons();
      } else {
        showToast(res.error || 'Failed to create coupon', 'error');
      }
    } catch {
      showToast('Network error creating coupon', 'error');
    }
  }

  async function handleToggle(code) {
    try {
      const res = await adminRequest(`/api/admin/coupons/${encodeURIComponent(code)}/toggle`, { method: 'PATCH' }, { onUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        loadCoupons();
      } else {
        showToast(res.error || 'Failed to toggle coupon', 'error');
      }
    } catch {
      showToast('Network error toggling coupon', 'error');
    }
  }

  async function handleDelete(code) {
    if (!window.confirm(`Delete coupon "${code}"?`)) return;
    try {
      const res = await adminRequest(`/api/admin/coupons/${encodeURIComponent(code)}`, { method: 'DELETE' }, { onUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        loadCoupons();
      } else {
        showToast(res.error || 'Failed to delete coupon', 'error');
      }
    } catch {
      showToast('Network error deleting coupon', 'error');
    }
  }

  return (
    <div className="admin-card">
      <div className="admin-card-head">
        <h3>🎟️ Coupons &amp; Promotional Codes</h3>
        <button type="button" className="neu-btn pink-btn" onClick={() => setAddOpen(true)}>
          ➕ Create Promo Coupon
        </button>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Title</th>
              <th>Discount</th>
              <th>Min Spend</th>
              <th>Used</th>
              <th>Expiry</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <TableRowsSkeleton cols={8} rows={4} />
            ) : coupons.length === 0 ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>No promotional coupons created yet.</td></tr>
            ) : (
              coupons.map((c) => (
                <tr key={c.code}>
                  <td>
                    <span
                      className="copy-chip"
                      onClick={() => {
                        navigator.clipboard.writeText(c.code);
                        showToast('Coupon code copied!', 'pink');
                      }}
                    >
                      {c.code}
                    </span>
                  </td>
                  <td><strong>{c.title || 'Promotional Campaign'}</strong></td>
                  <td>
                    <span className="status-badge">
                      {c.discountType === 'percent' ? `${c.discountValue}% OFF` : `${Number(c.discountValue).toFixed(2)} USDT OFF`}
                    </span>
                  </td>
                  <td>{Number(c.minSpend || 0).toFixed(2)} USDT</td>
                  <td><strong>{c.usedCount || 0}</strong> / {c.usageLimit || '∞'}</td>
                  <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {c.expiryDate ? new Date(c.expiryDate).toLocaleDateString() : 'No Expiry'}
                  </td>
                  <td>
                    <span className={`status-badge ${c.isActive !== false ? '' : 'status-Cancelled'}`}>
                      {c.isActive !== false ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="action-btn-sm" onClick={() => handleToggle(c.code)}>
                        {c.isActive !== false ? '⏸️ Pause' : '▶️ Activate'}
                      </button>
                      <button type="button" className="action-btn-sm" style={{ color: '#DC2626' }} onClick={() => handleDelete(c.code)}>
                        🗑️
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {addOpen && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setAddOpen(false)}>
          <div className="modal-card neu-convex auth-modal-card">
            <button type="button" className="modal-close-btn" onClick={() => setAddOpen(false)}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.9rem' }}>🎟️ Create Promo Coupon</h3>
            <form className="subpage-form" onSubmit={handleCreate}>
              <div>
                <label>Coupon Code</label>
                <input className="subpage-input" style={{ textTransform: 'uppercase' }} placeholder="e.g. BONUS10" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
              </div>
              <div>
                <label>Campaign Title</label>
                <input className="subpage-input" placeholder="e.g. Weekend Discount" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
              </div>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <div style={{ flex: 1 }}>
                  <label>Type</label>
                  <select className="subpage-select" value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value })}>
                    <option value="percent">Percent (%)</option>
                    <option value="fixed">Fixed (USDT)</option>
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label>Value</label>
                  <input type="number" step="0.01" className="subpage-input" value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} required />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <div style={{ flex: 1 }}>
                  <label>Min Spend (USDT)</label>
                  <input type="number" step="0.01" className="subpage-input" value={form.minSpend} onChange={(e) => setForm({ ...form, minSpend: e.target.value })} />
                </div>
                <div style={{ flex: 1 }}>
                  <label>Usage Limit</label>
                  <input type="number" className="subpage-input" value={form.usageLimit} onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} />
                </div>
              </div>
              <div>
                <label>Expiry Date (optional)</label>
                <input type="date" className="subpage-input" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
              </div>
              <button type="submit" className="neu-btn pink-btn full-width">Create Coupon</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
