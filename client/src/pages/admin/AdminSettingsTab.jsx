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

  // Inbuilt USDT BEP20 Auto-Gateway
  const [cryptoEnabled, setCryptoEnabled] = useState(false);
  const [autoCreditVerified, setAutoCreditVerified] = useState(true);
  const [minDepositUSDT, setMinDepositUSDT] = useState('1');
  const [maxAutoCreditUSDT, setMaxAutoCreditUSDT] = useState('2500');
  const [bep20Address, setBep20Address] = useState('');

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
        if (s.deposit_addresses) {
          setBep20Address(s.deposit_addresses.bep20 || '');
        }
        if (s.crypto_gateway_config) {
          setCryptoEnabled(Boolean(s.crypto_gateway_config.enabled));
          setAutoCreditVerified(s.crypto_gateway_config.autoCreditVerified !== false);
          setMinDepositUSDT(String(s.crypto_gateway_config.minDepositUSDT ?? 1));
          setMaxAutoCreditUSDT(String(s.crypto_gateway_config.maxAutoCreditUSDT ?? 2500));
        }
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
            deposit_addresses: {
              trc20: '',
              bep20: bep20Address.trim(),
              polygon: '',
            },
            crypto_gateway_config: {
              enabled: cryptoEnabled,
              autoCreditVerified,
              requireSenderMatch: false,
              minDepositUSDT: parseFloat(minDepositUSDT) || 1,
              maxAutoCreditUSDT: parseFloat(maxAutoCreditUSDT) || 2500,
              intentTtlMinutes: 15,
            },
          },
        },
        { onUnauthorized }
      );
      showToast(
        res.success ? res.message || 'Platform settings saved!' : res.error || 'Failed to save',
        res.success ? 'pink' : 'error'
      );
    } catch (err) {
      showToast(err.message || 'Failed to save settings', 'error');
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
              Enable Maintenance Mode (Shows Full Maintenance Page to Visitors)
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

      {/* Inbuilt USDT (BEP20) Auto-Gateway Configuration */}
      <div className="admin-card">
        <div className="admin-card-head">
          <h3>🛡️ Inbuilt USDT (BEP20) Auto-Verified Crypto Gateway</h3>
          <span className="status-badge">15-Min Timeout • Unique Decimal Tag • Zero TxHash</span>
        </div>
        <div className="subpage-grid-2">
          <div className="subpage-form">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--forest-green)' }}>
              <input type="checkbox" checked={cryptoEnabled} onChange={(e) => setCryptoEnabled(e.target.checked)} />
              Enable Automated USDT (BEP20) Deposit Gateway
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={autoCreditVerified} onChange={(e) => setAutoCreditVerified(e.target.checked)} />
              Auto-Credit Balance Automatically Once 30 BSC Confirmations Complete (Dual-RPC Quorum)
            </label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ flex: 1 }}>
                <label>Minimum Deposit (USDT)</label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  step="0.01"
                  className="subpage-input"
                  value={minDepositUSDT}
                  onChange={(e) => setMinDepositUSDT(e.target.value)}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label>Max Auto-Credit Ceiling (USD)</label>
                <input
                  type="number"
                  min="5"
                  max="50000"
                  step="1"
                  className="subpage-input"
                  value={maxAutoCreditUSDT}
                  onChange={(e) => setMaxAutoCreditUSDT(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="subpage-form">
            <div>
              <label>Merchant USDT (BEP20 / BNB Smart Chain) Receiving Wallet</label>
              <input
                className="subpage-input mono"
                placeholder="0x... (42-character BNB Smart Chain address)"
                value={bep20Address}
                onChange={(e) => setBep20Address(e.target.value)}
              />
              <span style={{ display: 'block', fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 6 }}>
                Senders can pay from any wallet/exchange (no sender address or TxHash required). Each session locks a unique 4-decimal amount for 15 minutes and auto-scans BSC USDT logs without any BscScan API key.
              </span>
            </div>
          </div>
        </div>
      </div>

      <div>
        <button type="button" className="neu-btn pink-btn" disabled={saving} onClick={handleSaveAll}>
          {saving ? 'Validating & Saving...' : '💾 Save All Settings to Database'}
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
