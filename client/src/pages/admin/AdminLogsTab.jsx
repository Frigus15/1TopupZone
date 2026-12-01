import { useCallback, useEffect, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';

const LOG_CATEGORIES = ['all', 'Orders', 'Wallets', 'Catalog', 'Prices', 'Settings', 'Topix'];

const BADGE_COLORS = {
  Orders: '#059669',
  Wallets: '#2563EB',
  Catalog: '#7C3AED',
  Prices: '#D97706',
  Settings: '#DC2626',
  Topix: '#E11D48',
};

export default function AdminLogsTab({ onUnauthorized }) {
  const { showToast } = useToast();
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async (cat = category, q = search) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (cat && cat !== 'all') params.append('category', cat);
      if (q.trim()) params.append('search', q.trim());
      params.append('limit', '60');
      const res = await adminRequest(`/api/admin/audit-logs?${params.toString()}`, {}, { onUnauthorized });
      setLogs(res?.success && Array.isArray(res.logs) ? res.logs : []);
    } catch (err) {
      if (err.message !== 'Unauthorized') showToast('Failed to load audit logs', 'error');
    } finally {
      setLoading(false);
    }
  }, [category, search, onUnauthorized, showToast]);

  useEffect(() => {
    const tid = setTimeout(() => loadLogs(category, search), 250);
    return () => clearTimeout(tid);
  }, [category, search, loadLogs]);

  return (
    <div className="admin-card">
      <div className="admin-card-head">
        <div className="filter-pills-row">
          {LOG_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              className={`filter-pill ${category === c ? 'active' : ''}`}
              onClick={() => setCategory(c)}
            >
              {c === 'all' ? 'All Events' : c}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <input
            type="text"
            className="subpage-input"
            style={{ width: 210, padding: '0.48rem 0.75rem', fontSize: '0.82rem' }}
            placeholder="Search audit logs..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className="action-btn-sm" onClick={() => loadLogs(category, search)}>
            🔄 Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ padding: '1.5rem', color: 'var(--text-muted)' }}>Querying database audit trail...</div>
      ) : logs.length === 0 ? (
        <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>
          No audit events recorded matching current filters.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {logs.map((log, i) => {
            const cat = log.category || 'System';
            const color = BADGE_COLORS[cat] || '#6B7280';
            const detailsStr = typeof log.details === 'object' ? JSON.stringify(log.details) : log.details || '';
            const metaStr = log.metadata
              ? typeof log.metadata === 'object'
                ? JSON.stringify(log.metadata)
                : log.metadata
              : '';
            return (
              <div
                key={log._id || `${log.createdAt}_${i}`}
                style={{
                  padding: '10px 14px',
                  borderLeft: `3px solid ${color}`,
                  background: 'var(--butter-cream-bg)',
                  borderRadius: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                      [{new Date(log.timestamp || log.createdAt).toLocaleString()}]
                    </span>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 12,
                        color,
                        background: `${color}1f`,
                      }}
                    >
                      {cat}
                    </span>
                    <strong style={{ fontSize: '0.84rem', color: 'var(--forest-green)' }}>
                      {log.action || 'AUDIT_EVENT'}
                    </strong>
                  </div>
                  <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    Actor: {log.actor || 'Admin'}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem' }}>{detailsStr}</div>
                {metaStr && (
                  <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 4, wordBreak: 'break-all' }}>
                    Meta: {metaStr}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
