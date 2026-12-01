import { useCallback, useEffect, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';

export default function AdminSettingsTab({ onUnauthorized }) {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  const [announceActive, setAnnounceActive] = useState(false);
  const [announceMsg, setAnnounceMsg] = useState('');
  const [announceType, setAnnounceType] = useState('info');

  const [whatsapp, setWhatsapp] = useState('');
  const [telegram, setTelegram] = useState('');
  const [discord, setDiscord] = useState('');
  const [email, setEmail] = useState('');

  const [manualEnabled, setManualEnabled] = useState(true);
  const [manualInstructions, setManualInstructions] = useState('');

  const [maintActive, setMaintActive] = useState(false);
  const [maintMsg, setMaintMsg] = useState('');
  const [orderPrefix, setOrderPrefix] = useState('1TOPUPZONE');

  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');

  const loadSettings = useCallback(async () => {
    try {
      const res = await adminRequest('/api/admin/settings', {}, { onUnauthorized });
      if (res.success && res.settings) {
        const s = res.settings;
        if (s.storefront_announcement) {
          setAnnounceActive(Boolean(s.storefront_announcement.active));
          setAnnounceMsg(s.storefront_announcement.message || '');
          setAnnounceType(s.storefront_announcement.type || 'info');
        }
        if (s.support_contacts) {
          setWhatsapp(s.support_contacts.whatsapp || '');
          setTelegram(s.support_contacts.telegram || '');
          setDiscord(s.support_contacts.discord || '');
          setEmail(s.support_contacts.email || '');
        }
        if (s.manual_topup_config) {
          setManualEnabled(s.manual_topup_config.enabled !== false);
          setManualInstructions(s.manual_topup_config.instructions || '');
        }
        if (s.maintenance_mode) {
          setMaintActive(Boolean(s.maintenance_mode.active));
          setMaintMsg(s.maintenance_mode.message || '');
        }
        if (s.order_prefix) setOrderPrefix(s.order_prefix);
      }
    } catch {
      // Non-fatal
    }
  }, [onUnauthorized]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleSaveAll() {
    setSaving(true);
    try {
      const res = await adminRequest(
        '/api/admin/settings',
        {
          method: 'PUT',
          body: {
            storefront_announcement: { active: announceActive, message: announceMsg.trim(), type: announceType },
            support_contacts: {
              whatsapp: whatsapp.trim(),
              telegram: telegram.trim(),
              discord: discord.trim(),
              email: email.trim(),
            },
            manual_topup_config: { enabled: manualEnabled, instructions: manualInstructions.trim() },
            maintenance_mode: { active: maintActive, message: maintMsg.trim() },
            order_prefix: orderPrefix.trim() || '1TOPUPZONE',
          },
        },
        { onUnauthorized }
      );
      showToast(res.success ? res.message || 'Platform settings saved!' : res.error || 'Failed to save', res.success ? 'pink' : 'error');
    } catch {
      showToast('Network error saving settings', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    if (newPass.length < 6) return showToast('New password must be at least 6 characters long', 'error');
    try {
      const res = await adminRequest(
        '/api/admin/settings/change-password',
        { method: 'POST', body: { currentPassword: currPass, newPassword: newPass } },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        setCurrPass('');
        setNewPass('');
      } else {
        showToast(res.error || 'Failed to change password', 'error');
      }
    } catch {
      showToast('Network error changing password', 'error');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="subpage-grid-2">
        <div className="admin-card">
          <div className="admin-card-head">
            <h3>📢 Storefront Announcement &amp; Maintenance</h3>
          </div>
          <div className="subpage-form">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={announceActive} onChange={(e) => setAnnounceActive(e.target.checked)} />
              Show Storefront Announcement Banner
            </label>
            <input className="subpage-input" placeholder="Announcement message..." value={announceMsg} onChange={(e) => setAnnounceMsg(e.target.value)} />
            <select className="subpage-select" value={announceType} onChange={(e) => setAnnounceType(e.target.value)}>
              <option value="info">Info (Blue)</option>
              <option value="promo">Promo (Pink)</option>
              <option value="alert">Alert (Amber)</option>
              <option value="success">Success (Green)</option>
            </select>

            <hr style={{ border: 0, borderTop: '1px dashed var(--butter-cream-border)' }} />

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#DC2626' }}>
              <input type="checkbox" checked={maintActive} onChange={(e) => setMaintActive(e.target.checked)} />
              Enable Maintenance Mode (Pauses Checkout)
            </label>
            <input className="subpage-input" placeholder="Maintenance notice..." value={maintMsg} onChange={(e) => setMaintMsg(e.target.value)} />

            <div>
              <label>Order Reference Prefix</label>
              <input className="subpage-input" value={orderPrefix} onChange={(e) => setOrderPrefix(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="admin-card">
          <div className="admin-card-head">
            <h3>🎧 Support Contacts &amp; Wallet Instructions</h3>
          </div>
          <div className="subpage-form">
            <input className="subpage-input" placeholder="WhatsApp Number" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
            <input className="subpage-input" placeholder="Telegram (@handle)" value={telegram} onChange={(e) => setTelegram(e.target.value)} />
            <input className="subpage-input" placeholder="Discord Invite URL" value={discord} onChange={(e) => setDiscord(e.target.value)} />
            <input className="subpage-input" placeholder="Support Email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={manualEnabled} onChange={(e) => setManualEnabled(e.target.checked)} />
              Show Manual Wallet Top-Up Instructions
            </label>
            <textarea rows={3} className="subpage-textarea" placeholder="Wallet recharge instructions..." value={manualInstructions} onChange={(e) => setManualInstructions(e.target.value)} />
          </div>
        </div>
      </div>

      <div>
        <button type="button" className="neu-btn pink-btn" disabled={saving} onClick={handleSaveAll}>
          {saving ? 'Saving Settings...' : '💾 Save All Settings to Database'}
        </button>
      </div>

      <div className="admin-card" style={{ maxWidth: 460 }}>
        <div className="admin-card-head">
          <h3>🔒 Change Admin Password</h3>
        </div>
        <form className="subpage-form" onSubmit={handleChangePassword}>
          <input type="password" className="subpage-input" placeholder="Current password" value={currPass} onChange={(e) => setCurrPass(e.target.value)} required />
          <input type="password" className="subpage-input" placeholder="New password (6+ chars)" minLength={6} value={newPass} onChange={(e) => setNewPass(e.target.value)} required />
          <button type="submit" className="neu-btn primary-btn">Update Admin Password</button>
        </form>
      </div>
    </div>
  );
}
