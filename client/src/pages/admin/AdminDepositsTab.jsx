import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';

export default function AdminDepositsTab({ onUnauthorized, onCreditApplied }) {
  const { showToast } = useToast();

  const [users, setUsers] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);

  const [userSearch, setUserSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [creditType, setCreditType] = useState('Credit');
  const [creditAmount, setCreditAmount] = useState('');
  const [creditReason, setCreditReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, aRes, tRes] = await Promise.all([
        adminRequest('/api/admin/users', {}, { onUnauthorized }),
        adminRequest('/api/admin/wallet-credits', {}, { onUnauthorized }),
        adminRequest('/api/admin/tickets', {}, { onUnauthorized }),
      ]);
      if (uRes?.success && Array.isArray(uRes.users)) {
        setUsers(uRes.users);
        if (!selectedUserId && uRes.users.length > 0) setSelectedUserId(uRes.users[0].id);
      }
      if (aRes?.success && Array.isArray(aRes.adjustments)) setAdjustments(aRes.adjustments);
      if (tRes?.success && Array.isArray(tRes.tickets)) setTickets(tRes.tickets);
    } catch (err) {
      if (err.message !== 'Unauthorized') showToast('Failed to load credits & tickets', 'error');
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized, selectedUserId, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.toLowerCase().trim();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.username && u.username.toLowerCase().includes(q)) ||
        (u.id && u.id.toLowerCase().includes(q)) ||
        (u.email && u.email.toLowerCase().includes(q))
    );
  }, [users, userSearch]);

  async function handleQuickCredit(e) {
    e.preventDefault();
    if (!selectedUserId) return showToast('Please select a customer first', 'error');
    setSubmitting(true);
    try {
      const res = await adminRequest(
        `/api/admin/users/${encodeURIComponent(selectedUserId)}/adjust-wallet`,
        {
          method: 'POST',
          body: { type: creditType, amount: parseFloat(creditAmount), reason: creditReason.trim() },
        },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        setCreditAmount('');
        setCreditReason('');
        loadAll();
        onCreditApplied?.();
      } else {
        showToast(res.error || 'Adjustment failed', 'error');
      }
    } catch {
      showToast('Network error adjusting wallet balance', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReplyTicket(id) {
    const reply = window.prompt(`Enter reply to customer ticket #${id}:`);
    if (!reply || !reply.trim()) return;
    try {
      const res = await adminRequest(
        `/api/admin/tickets/${encodeURIComponent(id)}/reply`,
        { method: 'PUT', body: { adminReply: reply.trim(), status: 'Resolved' } },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        loadAll();
      } else {
        showToast(res.error || 'Reply failed', 'error');
      }
    } catch {
      showToast('Network error sending reply', 'error');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="subpage-grid-2">
        {/* Quick Manual Credit Desk */}
        <div className="admin-card">
          <div className="admin-card-head">
            <h3>💳 Quick Balance Adjustment</h3>
          </div>
          <form className="subpage-form" onSubmit={handleQuickCredit}>
            <div>
              <label>Find Customer</label>
              <input
                type="text"
                className="subpage-input"
                placeholder="Filter by name, ID, email..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
            </div>
            <div>
              <label>Customer Account</label>
              <select
                className="subpage-select"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
              >
                {filteredUsers.length === 0 ? (
                  <option value="">No matching customers found</option>
                ) : (
                  filteredUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.username} ({u.id}) — {Number(u.walletBalance || 0).toFixed(2)} USDT
                    </option>
                  ))
                )}
              </select>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <div style={{ flex: 1 }}>
                <label>Type</label>
                <select className="subpage-select" value={creditType} onChange={(e) => setCreditType(e.target.value)}>
                  <option value="Credit">➕ Credit</option>
                  <option value="Debit">➖ Debit</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label>Amount (USDT)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="subpage-input"
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <label>Reason / Reference</label>
              <input
                type="text"
                className="subpage-input"
                placeholder="e.g. Verified USDT BEP20 transfer"
                value={creditReason}
                onChange={(e) => setCreditReason(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="neu-btn pink-btn" disabled={submitting}>
              {submitting ? 'Processing...' : '✅ Apply Balance Adjustment'}
            </button>
          </form>
        </div>

        {/* Recent Balance Adjustments */}
        <div className="admin-card">
          <div className="admin-card-head">
            <h3>📒 Recent Wallet Credits &amp; Debits</h3>
          </div>
          <div className="admin-table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Amount</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: '1rem' }}>Loading...</td></tr>
                ) : adjustments.length === 0 ? (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>No adjustments yet.</td></tr>
                ) : (
                  adjustments.map((a, idx) => (
                    <tr key={a.id || idx}>
                      <td style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{new Date(a.createdAt).toLocaleString()}</td>
                      <td>
                        <strong>{a.username || a.userId}</strong>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{a.userId}</div>
                      </td>
                      <td>
                        <strong style={{ color: a.type === 'Credit' ? '#059669' : '#DC2626' }}>
                          {a.type === 'Credit' ? '+' : '-'}{Number(a.amount).toFixed(2)} USDT
                        </strong>
                      </td>
                      <td style={{ fontSize: '0.8rem' }}>{a.reason || a.title}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Support Tickets */}
      <div className="admin-card">
        <div className="admin-card-head">
          <h3>💬 Customer Support Tickets ({tickets.length})</h3>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Customer</th>
                <th>Subject</th>
                <th>Message</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {tickets.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>No support tickets submitted yet.</td></tr>
              ) : (
                tickets.map((t) => (
                  <tr key={t.id}>
                    <td className="mono" style={{ fontWeight: 700 }}>#{t.id}</td>
                    <td>
                      <strong>{t.name || 'Guest'}</strong>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{t.email || t.userId || '-'}</div>
                    </td>
                    <td>
                      <strong>{t.subject}</strong>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{t.category}</div>
                    </td>
                    <td style={{ maxWidth: 280, fontSize: '0.8rem' }}>
                      <div>{t.message}</div>
                      {t.adminReply && <div style={{ marginTop: 4, color: '#059669', fontWeight: 600 }}>Reply: {t.adminReply}</div>}
                    </td>
                    <td>
                      <span className={`status-badge ${t.status === 'Resolved' ? '' : 'status-Pending'}`}>{t.status}</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {t.userId && (
                          <button
                            type="button"
                            className="action-btn-sm"
                            style={{ background: '#059669', color: '#fff', borderColor: '#059669' }}
                            onClick={() => {
                              setSelectedUserId(t.userId);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                          >
                            💳 Select User
                          </button>
                        )}
                        <button type="button" className="action-btn-sm" onClick={() => handleReplyTicket(t.id)}>
                          💬 Reply / Resolve
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
