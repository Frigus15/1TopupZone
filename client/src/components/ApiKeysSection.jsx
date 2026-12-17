import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useToast } from '../context/ToastContext';
import { CardListSkeleton } from './Skeleton';

/**
 * Developer & Reseller API Key Manager rendered inside DashboardPage.
 * Allows any authenticated user to create, configure IP allowlists, set webhooks,
 * rotate secrets, pause, or revoke up to 5 API keys.
 */
export default function ApiKeysSection() {
  const { showToast } = useToast();
  const [keys, setKeys] = useState([]);
  const [baseUrl, setBaseUrl] = useState('/api/v1');
  const [loading, setLoading] = useState(true);

  const [label, setLabel] = useState('');
  const [allowedIps, setAllowedIps] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [creating, setCreating] = useState(false);

  const [revealedSecret, setRevealedSecret] = useState(null);
  const [editingKey, setEditingKey] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/user/api-keys');
      if (res?.success) {
        setKeys(Array.isArray(res.keys) ? res.keys : []);
        if (res.baseUrl) setBaseUrl(res.baseUrl);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  async function handleCreateKey(e) {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiRequest('/api/user/api-keys', {
        method: 'POST',
        body: {
          label: label.trim() || 'Production API Key',
          allowedIps,
          webhookUrl: webhookUrl.trim(),
        },
      });
      if (res?.success) {
        setRevealedSecret({
          apiKey: res.apiKey,
          webhookSecret: res.keyMeta?.webhookSecret || '',
          label: res.keyMeta?.label || 'API Key',
        });
        setLabel('');
        setAllowedIps('');
        setWebhookUrl('');
        showToast('API key generated! Copy it now.', 'pink');
        await loadKeys();
      } else {
        showToast(res?.error || 'Could not create API key', 'error');
      }
    } catch (err) {
      showToast(err?.message || 'Error creating API key', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editingKey) return;
    setSavingEdit(true);
    try {
      const res = await apiRequest(`/api/user/api-keys/${encodeURIComponent(editingKey.id)}`, {
        method: 'PUT',
        body: {
          label: editingKey.label,
          allowedIps: editingKey.allowedIpsText,
          webhookUrl: editingKey.webhookUrl,
        },
      });
      if (res?.success) {
        showToast('API key settings updated!', 'pink');
        setEditingKey(null);
        await loadKeys();
      } else {
        showToast(res?.error || 'Failed to update API key', 'error');
      }
    } catch (err) {
      showToast(err?.message || 'Error updating API key', 'error');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleToggleActive(keyItem) {
    try {
      const res = await apiRequest(`/api/user/api-keys/${encodeURIComponent(keyItem.id)}`, {
        method: 'PUT',
        body: { isActive: !keyItem.isActive },
      });
      if (res?.success) {
        showToast(`Key ${keyItem.isActive ? 'paused' : 'activated'}!`, 'pink');
        await loadKeys();
      }
    } catch (err) {
      showToast(err?.message || 'Failed to toggle key', 'error');
    }
  }

  async function handleRegenerate(keyItem) {
    if (!window.confirm(`Regenerate "${keyItem.label}"? Your old key will stop working immediately.`)) return;
    try {
      const res = await apiRequest(`/api/user/api-keys/${encodeURIComponent(keyItem.id)}`, {
        method: 'PUT',
        body: { regenerateKey: true },
      });
      if (res?.success) {
        setRevealedSecret({
          apiKey: res.apiKey,
          webhookSecret: res.keyMeta?.webhookSecret || '',
          label: res.keyMeta?.label || keyItem.label,
        });
        showToast('New API key issued! Update your client right away.', 'pink');
        await loadKeys();
      }
    } catch (err) {
      showToast(err?.message || 'Failed to regenerate key', 'error');
    }
  }

  async function handleRevoke(keyItem) {
    if (!window.confirm(`Permanently revoke "${keyItem.label}" (${keyItem.keyPrefix})?`)) return;
    try {
      const res = await apiRequest(`/api/user/api-keys/${encodeURIComponent(keyItem.id)}`, {
        method: 'DELETE',
      });
      if (res?.success) {
        showToast('API key revoked.', 'pink');
        await loadKeys();
      }
    } catch (err) {
      showToast(err?.message || 'Failed to revoke key', 'error');
    }
  }

  async function copyText(val, desc) {
    try {
      await navigator.clipboard.writeText(val);
      showToast(`${desc} copied!`, 'success');
    } catch {
      showToast('Copy failed — please select and copy manually.', 'warning');
    }
  }

  return (
    <div className="page-card">
      <div className="dash-card-head">
        <div>
          <h2>Your API Keys &amp; Webhooks</h2>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>
            Endpoint: <code className="mono">{baseUrl}</code> • Generate keys, configure IP allowlists, and set webhook URLs
          </p>
        </div>
      </div>

      {revealedSecret && (
        <div
          style={{
            padding: '0.95rem 1.05rem',
            borderRadius: 14,
            marginBottom: '1rem',
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1.5px solid rgba(5, 150, 105, 0.4)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <strong style={{ color: '#065f46', fontSize: '0.86rem' }}>
              New Key Ready ({revealedSecret.label}) — stays visible in your list below until revoked
            </strong>
            <button
              type="button"
              className="action-btn-sm"
              onClick={() => setRevealedSecret(null)}
            >
              Dismiss
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <code className="mono" style={{ fontSize: '0.8rem', wordBreak: 'break-all', flex: 1 }}>
              {revealedSecret.apiKey}
            </code>
            <button
              type="button"
              className="neu-btn pink-btn"
              style={{ padding: '0.35rem 0.8rem', fontSize: '0.78rem' }}
              onClick={() => copyText(revealedSecret.apiKey, 'API Key')}
            >
              Copy API Key
            </button>
          </div>
          {revealedSecret.webhookSecret && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: '0.76rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Webhook Signing Secret:</span>
              <code className="mono">{revealedSecret.webhookSecret}</code>
              <button
                type="button"
                className="action-btn-sm"
                onClick={() => copyText(revealedSecret.webhookSecret, 'Webhook Secret')}
              >
                Copy Secret
              </button>
            </div>
          )}
        </div>
      )}

      {/* Create Key Form */}
      <form
        onSubmit={handleCreateKey}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '0.75rem',
          alignItems: 'end',
          marginBottom: '1rem',
        }}
      >
        <div>
          <label style={{ fontSize: '0.75rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>Key Label</label>
          <input
            className="subpage-input"
            placeholder="e.g. Storefront Bot"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={60}
          />
        </div>
        <div>
          <label style={{ fontSize: '0.75rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>
            IP Whitelist (optional)
          </label>
          <input
            className="subpage-input"
            placeholder="e.g. 203.0.113.10, 10.0.0.0/24"
            value={allowedIps}
            onChange={(e) => setAllowedIps(e.target.value)}
          />
        </div>
        <div>
          <label style={{ fontSize: '0.75rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>
            Webhook URL (optional)
          </label>
          <input
            type="url"
            className="subpage-input"
            placeholder="https://yoursite.com/webhook/topup"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
          />
        </div>
        <button type="submit" className="neu-btn pink-btn" disabled={creating || keys.length >= 5}>
          {creating ? 'Generating...' : keys.length >= 5 ? 'Max 5 Keys Reached' : '+ Generate API Key'}
        </button>
      </form>

      {loading ? (
        <CardListSkeleton rows={2} />
      ) : keys.length === 0 ? (
        <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
          No API keys created yet. Generate one above to integrate your site or automation scripts.
        </p>
      ) : (
        <div className="orders-list-wrap">
          {keys.map((k) => (
            <div
              key={k.id}
              className="order-row-card"
              style={{ flexDirection: 'column', alignItems: 'stretch', gap: '0.6rem', padding: '0.9rem 1rem' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div>
                  <strong style={{ fontSize: '0.92rem' }}>{k.label}</strong>
                  <span
                    className={`status-badge ${k.isActive !== false ? '' : 'status-Cancelled'}`}
                    style={{ marginLeft: 8, fontSize: '0.7rem' }}
                  >
                    {k.isActive !== false ? 'Active' : 'Paused'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="action-btn-sm"
                    onClick={() => copyText(k.rawKey || k.keyPrefix, 'API Key')}
                  >
                    Copy Key
                  </button>
                  <button
                    type="button"
                    className="action-btn-sm"
                    onClick={() =>
                      setEditingKey({
                        id: k.id,
                        label: k.label || '',
                        allowedIpsText: (k.allowedIps || []).join(', '),
                        webhookUrl: k.webhookUrl || '',
                      })
                    }
                  >
                    Edit
                  </button>
                  <button type="button" className="action-btn-sm" onClick={() => handleToggleActive(k)}>
                    {k.isActive !== false ? 'Pause' : 'Enable'}
                  </button>
                  <button type="button" className="action-btn-sm" onClick={() => handleRegenerate(k)}>
                    Rotate Key
                  </button>
                  <button
                    type="button"
                    className="action-btn-sm"
                    style={{ color: '#DC2626' }}
                    onClick={() => handleRevoke(k)}
                  >
                    Revoke
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  padding: '0.45rem 0.65rem',
                  borderRadius: 10,
                  background: 'rgba(24, 24, 27, 0.05)',
                  border: '1px solid rgba(24, 24, 27, 0.08)',
                }}
              >
                <code className="mono" style={{ fontSize: '0.78rem', wordBreak: 'break-all', flex: 1 }}>
                  {k.rawKey || k.keyPrefix}
                </code>
              </div>

              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                <span>Requests: <strong>{k.requestCount || 0}</strong></span>
                <span>
                  IPs: <strong>{(k.allowedIps || []).length > 0 ? k.allowedIps.join(', ') : 'Any IP'}</strong>
                </span>
                <span>
                  Webhook: <strong>{k.webhookUrl || 'Not configured'}</strong>
                </span>
                {k.webhookSecret && (
                  <button
                    type="button"
                    className="action-btn-sm"
                    style={{ padding: '2px 8px', fontSize: '0.7rem' }}
                    onClick={() => copyText(k.webhookSecret, 'Webhook Secret')}
                  >
                    Copy Webhook Secret
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {editingKey && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setEditingKey(null)}>
          <div className="modal-card neu-convex auth-modal-card">
            <button type="button" className="modal-close-btn" onClick={() => setEditingKey(null)}>✕</button>
            <h3 style={{ marginBottom: '0.85rem' }}>Edit API Key Settings</h3>
            <form className="subpage-form" onSubmit={handleSaveEdit}>
              <div>
                <label>Label</label>
                <input
                  className="subpage-input"
                  value={editingKey.label}
                  onChange={(e) => setEditingKey({ ...editingKey, label: e.target.value })}
                  required
                />
              </div>
              <div>
                <label>Allowed IPv4 / CIDR List (leave blank for any IP)</label>
                <input
                  className="subpage-input"
                  placeholder="203.0.113.10, 198.51.100.0/24"
                  value={editingKey.allowedIpsText}
                  onChange={(e) => setEditingKey({ ...editingKey, allowedIpsText: e.target.value })}
                />
              </div>
              <div>
                <label>Webhook Callback URL</label>
                <input
                  type="url"
                  className="subpage-input"
                  placeholder="https://yoursite.com/webhook/topup"
                  value={editingKey.webhookUrl}
                  onChange={(e) => setEditingKey({ ...editingKey, webhookUrl: e.target.value })}
                />
              </div>
              <button type="submit" className="neu-btn pink-btn full-width" disabled={savingEdit}>
                {savingEdit ? 'Saving...' : 'Save API Key Settings'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
