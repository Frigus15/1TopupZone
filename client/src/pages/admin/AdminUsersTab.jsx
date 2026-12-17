import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';
import { TableRowsSkeleton } from '../../components/Skeleton';

export default function AdminUsersTab({ onUnauthorized, onUserChanged }) {
  const { showToast } = useToast();
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showPhone, setShowPhone] = useState(() => {
    try {
      return localStorage.getItem('1topup_admin_show_phone') !== 'false';
    } catch {
      return true;
    }
  });

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    username: '',
    email: '',
    phone: '',
    password: '',
    walletBalance: '0.00',
    role: 'Customer',
    sellingVolume: '',
    notes: '',
  });

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustType, setAdjustType] = useState('Credit');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [apiKeys, setApiKeys] = useState([]);
  const [loadingKeys, setLoadingKeys] = useState(true);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setLoadingKeys(true);
    try {
      const [res, keysRes] = await Promise.all([
        adminRequest('/api/admin/users', {}, { onUnauthorized }),
        adminRequest('/api/admin/api-keys', {}, { onUnauthorized }).catch(() => null),
      ]);
      if (res.success && res.users) setUsers(res.users);
      if (keysRes?.success && Array.isArray(keysRes.keys)) setApiKeys(keysRes.keys);
    } catch (err) {
      if (err.message !== 'Unauthorized') showToast('Error loading customers', 'error');
    } finally {
      setLoading(false);
      setLoadingKeys(false);
    }
  }, [onUnauthorized, showToast]);

  async function handleToggleApiKey(k) {
    try {
      const res = await adminRequest(
        `/api/admin/api-keys/${encodeURIComponent(k.id)}`,
        { method: 'PATCH', body: { isActive: k.isActive === false } },
        { onUnauthorized }
      );
      if (res?.success) {
        showToast(`API key ${k.isActive === false ? 'enabled' : 'paused'}!`, 'pink');
        await loadUsers();
      }
    } catch {
      showToast('Error updating API key', 'error');
    }
  }

  async function handleRevokeApiKey(k) {
    if (!window.confirm(`Revoke API key "${k.label}" owned by ${k.username}?`)) return;
    try {
      const res = await adminRequest(
        `/api/admin/api-keys/${encodeURIComponent(k.id)}`,
        { method: 'DELETE' },
        { onUnauthorized }
      );
      if (res?.success) {
        showToast('API key revoked!', 'pink');
        await loadUsers();
      }
    } catch {
      showToast('Error revoking API key', 'error');
    }
  }

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  function toggleShowPhone() {
    setShowPhone((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('1topup_admin_show_phone', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  async function copyPhone(phone) {
    if (!phone) return;
    try {
      await navigator.clipboard.writeText(phone);
      showToast('Phone number copied!', 'pink');
    } catch {
      showToast('Could not copy phone number', 'error');
    }
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.id && u.id.toLowerCase().includes(q)) ||
        (u.username && u.username.toLowerCase().includes(q)) ||
        (u.email && u.email.toLowerCase().includes(q)) ||
        (u.phone && u.phone.toLowerCase().includes(q)) ||
        (u.role && u.role.toLowerCase().includes(q)) ||
        (u.status && u.status.toLowerCase().includes(q))
    );
  }, [users, search]);

  async function handleCreateUser(e) {
    e.preventDefault();
    try {
      const res = await adminRequest(
        '/api/admin/users',
        {
          method: 'POST',
          body: {
            ...newUser,
            walletBalance: parseFloat(newUser.walletBalance) || 0,
            sellingVolume: parseFloat(newUser.sellingVolume) || 0,
          },
        },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message || 'Customer created successfully', 'pink');
        setAddModalOpen(false);
        setNewUser({ username: '', email: '', phone: '', password: '', walletBalance: '0.00', role: 'Customer', sellingVolume: '', notes: '' });
        loadUsers();
        onUserChanged?.();
      } else {
        showToast(res.error || 'Failed to create customer', 'error');
      }
    } catch {
      showToast('Network error creating customer', 'error');
    }
  }

  async function handleAdjustSubmit(e) {
    e.preventDefault();
    if (!adjustTarget) return;
    try {
      const res = await adminRequest(
        `/api/admin/users/${encodeURIComponent(adjustTarget.id)}/adjust-wallet`,
        {
          method: 'POST',
          body: { type: adjustType, amount: parseFloat(adjustAmount), reason: adjustReason.trim() },
        },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        setAdjustTarget(null);
        setAdjustAmount('');
        setAdjustReason('');
        loadUsers();
        onUserChanged?.();
      } else {
        showToast(res.error || 'Adjustment failed', 'error');
      }
    } catch {
      showToast('Adjustment error', 'error');
    }
  }

  async function handleResetPass(u) {
    const newPassword = window.prompt(`Enter new password (6+ chars) for ${u.username || u.id}:`);
    if (!newPassword) return;
    if (newPassword.length < 6) return showToast('Password must be at least 6 characters', 'error');
    try {
      const res = await adminRequest(
        `/api/admin/users/${encodeURIComponent(u.id)}/reset-password`,
        { method: 'POST', body: { newPassword } },
        { onUnauthorized }
      );
      showToast(res.success ? res.message || 'Password updated' : res.error || 'Failed', res.success ? 'pink' : 'error');
    } catch {
      showToast('Network error updating password', 'error');
    }
  }

  async function handleChangeRole(u, nextRole) {
    try {
      const res = await adminRequest(
        `/api/admin/users/${encodeURIComponent(u.id)}/role`,
        { method: 'PATCH', body: { role: nextRole } },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message || `Tier updated to ${nextRole}`, 'pink');
        loadUsers();
        onUserChanged?.();
      } else {
        showToast(res.error || 'Failed to update role', 'error');
      }
    } catch {
      showToast('Network error updating user tier', 'error');
    }
  }

  async function handleToggleStatus(u) {
    const isSusp = (u.status || '').toLowerCase() === 'suspended';
    const next = isSusp ? 'Active' : 'Suspended';
    if (!window.confirm(`Change user ${u.id} status to ${next}?`)) return;
    try {
      const res = await adminRequest(
        `/api/admin/users/${encodeURIComponent(u.id)}/status`,
        { method: 'PATCH', body: { status: next } },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message || `Status updated to ${next}`, 'pink');
        loadUsers();
      } else {
        showToast(res.error || 'Failed to update status', 'error');
      }
    } catch {
      showToast('Network error updating user status', 'error');
    }
  }

  async function openHistory(uid) {
    setHistoryLoading(true);
    setHistoryData({ user: { id: uid, username: uid }, transactions: [], stats: {} });
    try {
      const res = await adminRequest(`/api/admin/users/${encodeURIComponent(uid)}/transactions`, {}, { onUnauthorized });
      if (res.success && res.user) setHistoryData(res);
      else showToast(res.error || 'User not found', 'error');
    } catch {
      showToast('Error loading customer ledger', 'error');
    } finally {
      setHistoryLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="admin-card">
        <div className="admin-card-head">
          <h3>👥 Customers &amp; Wallets ({filtered.length})</h3>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="subpage-input"
              style={{ width: 240, padding: '0.48rem 0.75rem', fontSize: '0.82rem' }}
              placeholder="Search ID, username, email, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="action-btn-sm"
              onClick={toggleShowPhone}
              title={showPhone ? 'Hide customer phone column' : 'Show customer phone column'}
            >
              {showPhone ? '🙈 Hide Phone' : '📱 Show Phone'}
            </button>
            <button type="button" className="neu-btn pink-btn" onClick={() => setAddModalOpen(true)}>
              ➕ Add Customer
            </button>
          </div>
        </div>

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Username</th>
                <th>Email</th>
                {showPhone && <th>Phone</th>}
                <th>Wallet Balance</th>
                <th>Status</th>
                <th>Tier</th>
                <th>Joined</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableRowsSkeleton cols={showPhone ? 9 : 8} rows={6} />
              ) : filtered.length === 0 ? (
                <tr><td colSpan={showPhone ? 9 : 8} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>No customers found.</td></tr>
              ) : (
                filtered.map((u) => {
                  const isSusp = (u.status || '').toLowerCase() === 'suspended';
                  return (
                    <tr key={u.id}>
                      <td><code className="mono" style={{ fontSize: '0.76rem' }}>{u.id}</code></td>
                      <td><strong>{u.username}</strong></td>
                      <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{u.email || '—'}</td>
                      {showPhone && (
                        <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                          {u.phone ? (
                            <span
                              className="copy-chip"
                              title="Click to copy phone number"
                              onClick={() => copyPhone(u.phone)}
                            >
                              {u.phone}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          )}
                        </td>
                      )}
                      <td><strong>{Number(u.walletBalance || 0).toFixed(2)} USDT</strong></td>
                      <td>
                        <span className={`status-badge ${isSusp ? 'status-Cancelled' : ''}`}>{u.status || 'Active'}</span>
                      </td>
                      <td>
                        <select
                          className="action-btn-sm"
                          style={{ fontWeight: 700 }}
                          value={u.role || 'Customer'}
                          onChange={(e) => handleChangeRole(u, e.target.value)}
                          title="Assign Customer vs Reseller Tier"
                        >
                          <option value="Customer">Customer</option>
                          <option value="Reseller">Reseller</option>
                          <option value="VIP">VIP</option>
                        </select>
                      </td>
                      <td style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                        {new Date(u.createdAt || Date.now()).toLocaleDateString()}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <button type="button" className="action-btn-sm" onClick={() => setAdjustTarget(u)}>⚙️ Adjust</button>
                          <button type="button" className="action-btn-sm" onClick={() => openHistory(u.id)}>📜 History</button>
                          <button type="button" className="action-btn-sm" onClick={() => handleResetPass(u)}>🔑 Pass</button>
                          <button
                            type="button"
                            className="action-btn-sm"
                            style={{ color: isSusp ? '#059669' : '#DC2626' }}
                            onClick={() => handleToggleStatus(u)}
                          >
                            {isSusp ? '🔓 Unsuspend' : '🔒 Suspend'}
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

      {/* Partner & Reseller API Keys Overview */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h3>🔑 Partner API Keys ({apiKeys.length})</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Monitor usage, IP allowlists, webhooks, and toggle or revoke API access
            </span>
          </div>
          <button type="button" className="action-btn-sm" onClick={loadUsers}>
            🔄 Refresh
          </button>
        </div>

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Owner</th>
                <th>Label &amp; Key</th>
                <th>Allowed IPs</th>
                <th>Webhook</th>
                <th>Requests</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loadingKeys ? (
                <TableRowsSkeleton cols={7} rows={3} />
              ) : apiKeys.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '1.25rem', color: 'var(--text-muted)' }}>
                    No customer or reseller API keys have been created yet.
                  </td>
                </tr>
              ) : (
                apiKeys.map((k) => {
                  const active = k.isActive !== false;
                  return (
                    <tr key={k.id}>
                      <td>
                        <strong>{k.username}</strong>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {k.role || 'Customer'} • {Number(k.walletBalance || 0).toFixed(2)} USDT
                        </div>
                      </td>
                      <td>
                        <strong>{k.label}</strong>
                        <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {k.keyPrefix}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: '0.74rem' }}>
                        {(k.allowedIps || []).length > 0 ? k.allowedIps.join(', ') : 'Any IP'}
                      </td>
                      <td style={{ fontSize: '0.74rem', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {k.webhookUrl || '—'}
                      </td>
                      <td>
                        <strong>{k.requestCount || 0}</strong>
                        {k.lastIp && (
                          <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                            {k.lastIp}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`status-badge ${active ? '' : 'status-Cancelled'}`}>
                          {active ? 'Active' : 'Paused'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button type="button" className="action-btn-sm" onClick={() => handleToggleApiKey(k)}>
                            {active ? 'Pause' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            className="action-btn-sm"
                            style={{ color: '#DC2626' }}
                            onClick={() => handleRevokeApiKey(k)}
                          >
                            Revoke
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

      {/* Add User Modal */}
      {addModalOpen && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setAddModalOpen(false)}>
          <div className="modal-card neu-convex auth-modal-card">
            <button type="button" className="modal-close-btn" onClick={() => setAddModalOpen(false)}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.9rem' }}>➕ Create Customer</h3>
            <form className="subpage-form" onSubmit={handleCreateUser}>
              <div>
                <label>Username</label>
                <input className="subpage-input" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} required />
              </div>
              <div>
                <label>Email</label>
                <input type="email" className="subpage-input" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} required />
              </div>
              <div>
                <label>Phone Number (Optional)</label>
                <input type="tel" className="subpage-input" placeholder="e.g. +919876543210" value={newUser.phone} onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })} />
              </div>
              <div>
                <label>Password (6+ chars)</label>
                <input type="password" className="subpage-input" minLength={6} value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} required />
              </div>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <div style={{ flex: 1 }}>
                  <label>Initial Balance (USDT)</label>
                  <input type="number" step="0.01" className="subpage-input" value={newUser.walletBalance} onChange={(e) => setNewUser({ ...newUser, walletBalance: e.target.value })} />
                </div>
                <div style={{ flex: 1 }}>
                  <label>Role</label>
                  <select className="subpage-select" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
                    <option value="Customer">Customer (Bronze Tier)</option>
                    <option value="Reseller">Reseller (Silver Tier)</option>
                    <option value="VIP">VIP (Golden Tier · Min $9,999 Vol)</option>
                  </select>
                </div>
              </div>
              {newUser.role === 'VIP' && (
                <div>
                  <label>Verified Selling Volume (USD · Min $9,999)</label>
                  <input
                    type="number"
                    min="9999"
                    step="0.01"
                    className="subpage-input"
                    placeholder="9999.00"
                    value={newUser.sellingVolume}
                    onChange={(e) => setNewUser({ ...newUser, sellingVolume: e.target.value })}
                    required
                  />
                </div>
              )}
              <button type="submit" className="neu-btn pink-btn full-width">Create Customer</button>
            </form>
          </div>
        </div>
      )}

      {/* Adjust Wallet Modal */}
      {adjustTarget && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setAdjustTarget(null)}>
          <div className="modal-card neu-convex auth-modal-card">
            <button type="button" className="modal-close-btn" onClick={() => setAdjustTarget(null)}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.5rem' }}>
              Adjust Wallet • {adjustTarget.username}
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.9rem' }}>
              Current Balance: <strong>{Number(adjustTarget.walletBalance || 0).toFixed(2)} USDT</strong>
            </p>
            <form className="subpage-form" onSubmit={handleAdjustSubmit}>
              <div>
                <label>Adjustment Type</label>
                <select className="subpage-select" value={adjustType} onChange={(e) => setAdjustType(e.target.value)}>
                  <option value="Credit">➕ Credit (Add USDT)</option>
                  <option value="Debit">➖ Debit (Deduct USDT)</option>
                </select>
              </div>
              <div>
                <label>Amount (USDT)</label>
                <input type="number" step="0.01" min="0.01" className="subpage-input" value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} required />
              </div>
              <div>
                <label>Reason / Note</label>
                <input type="text" className="subpage-input" placeholder="e.g. Manual USDT deposit" value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} required />
              </div>
              <button type="submit" className="neu-btn pink-btn full-width">Apply Adjustment</button>
            </form>
          </div>
        </div>
      )}

      {/* User Ledger History Modal */}
      {historyData && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setHistoryData(null)}>
          <div className="modal-card neu-convex" style={{ maxWidth: 680, padding: '1.5rem' }}>
            <button type="button" className="modal-close-btn" onClick={() => setHistoryData(null)}>✕</button>
            <h3 style={{ color: 'var(--forest-green)' }}>
              {historyData.user.username} ({historyData.user.id})
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.9rem' }}>
              Wallet: <strong>{Number(historyData.user.walletBalance || 0).toFixed(2)} USDT</strong> • Orders:{' '}
              <strong>{historyData.stats?.orderCount || 0}</strong> • Spent:{' '}
              <strong>{Number(historyData.stats?.totalSpent || 0).toFixed(2)} USDT</strong>
              {showPhone && (
                <>
                  {' '}• Phone: <strong>{historyData.user.phone || 'Not provided'}</strong>
                </>
              )}
            </p>
            <div className="admin-table-wrap" style={{ maxHeight: 340, overflowY: 'auto' }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Date</th>
                    <th>Description</th>
                    <th>Type</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {historyLoading ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', padding: '1rem' }}>Loading...</td></tr>
                  ) : (historyData.transactions || []).length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', padding: '1rem', color: 'var(--text-muted)' }}>No ledger entries found.</td></tr>
                  ) : (
                    historyData.transactions.map((t) => (
                      <tr key={t.id || t._id}>
                        <td className="mono" style={{ fontSize: '0.76rem' }}>{t.id || t._id}</td>
                        <td style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{new Date(t.createdAt || t.timestamp).toLocaleString()}</td>
                        <td>{t.title || t.description}</td>
                        <td>{t.type}</td>
                        <td>
                          <strong style={{ color: t.type === 'Credit' ? '#059669' : '#DC2626' }}>
                            {t.type === 'Credit' ? '+' : '-'}{Number(t.amount).toFixed(2)} USDT
                          </strong>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
