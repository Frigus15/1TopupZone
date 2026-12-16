import { useCallback, useEffect, useRef, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';

const PRESET_MARGINS = [1.5, 3, 5, 10, 15, 20];
const INTERVAL_OPTIONS = [
  { value: 5, label: 'Every 5 Mins' },
  { value: 15, label: 'Every 15 Mins' },
  { value: 30, label: 'Every 30 Mins' },
  { value: 60, label: 'Every 1 Hour' },
  { value: 180, label: 'Every 3 Hours' },
  { value: 360, label: 'Every 6 Hours' },
  { value: 1440, label: 'Every 24 Hours' },
];

function calcNextTenthUsdt(raw, pct = 0) {
  const r = Number(raw);
  const p = Number(pct);
  if (!Number.isFinite(r) || r <= 0) return 0.1;
  const m = Number.isFinite(p) ? p : 0;
  const exact = Number((r * (1 + m / 100)).toFixed(6));
  const tenths = Math.ceil(Number((exact * 10).toFixed(6)));
  return Math.max(0.1, Number((tenths / 10).toFixed(2)));
}

export default function AdminPriceSyncTab({
  onUnauthorized,
  initialScope = 'all',
  onProductsUpdated,
}) {
  const { showToast } = useToast();

  const [games, setGames] = useState([]);
  const [scope, setScope] = useState(initialScope || 'all');
  const [profitInput, setProfitInput] = useState('1.5');
  const [savedMargin, setSavedMargin] = useState(1.5);
  const [resellerProfitInput, setResellerProfitInput] = useState('1.5');
  const [savedResellerMargin, setSavedResellerMargin] = useState(1.5);
  const [smileCoinRateInput, setSmileCoinRateInput] = useState('0');
  const [savedSmileCoinRate, setSavedSmileCoinRate] = useState(0);
  const [calcUsdtPaid, setCalcUsdtPaid] = useState('');
  const [calcCoinsGot, setCalcCoinsGot] = useState('');
  const [calcTestSc, setCalcTestSc] = useState('45.2');

  const [autoEnabled, setAutoEnabled] = useState(false);
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [autoSyncMeta, setAutoSyncMeta] = useState(null);
  const lastRunRef = useRef(null);

  const [previewItems, setPreviewItems] = useState([]);
  const [previewMetaNote, setPreviewMetaNote] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [syncingAction, setSyncingAction] = useState(''); // '' | 'raw' | 'live' | 'schedule' | 'smilerate'
  const [alertBox, setAlertBox] = useState(null);

  useEffect(() => {
    if (initialScope) setScope(initialScope);
  }, [initialScope]);

  const loadPreview = useCallback(
    async ({ live = false, customMargin = null, customResellerMargin = null, customSmileRate = null, customScope = null } = {}) => {
      const parsedM = customMargin !== null ? Number(customMargin) : parseFloat(profitInput);
      const m = Number.isFinite(parsedM) && parsedM >= 0 ? parsedM : savedMargin;
      const rm = customResellerMargin !== null ? Number(customResellerMargin) : parseFloat(resellerProfitInput);
      const sr = customSmileRate !== null ? customSmileRate : smileCoinRateInput;
      const sc = customScope !== null ? customScope : scope;

      setLoadingPreview(true);
      try {
        const res = await adminRequest(
          `/api/admin/price-sync/preview?profitPercent=${m}&resellerProfitPercent=${Number.isFinite(rm) && rm >= 0 ? rm : m}&smileCoinRate=${encodeURIComponent(sr || '')}&gameId=${encodeURIComponent(sc)}&live=${live ? '1' : '0'}`,
          {},
          { timeoutMs: live ? 95000 : 25000, onUnauthorized }
        );
        if (res.success && res.preview) {
          setPreviewItems(res.preview);
          setPreviewMetaNote(
            live
              ? `${res.liveMatchedCount || 0} matched live (${res.rawChangedCount || 0} raw changes) • Customer +${m}% / Reseller +${Number.isFinite(rm) && rm >= 0 ? rm : m}%`
              : `Previewing ${res.preview.length} item(s) at Customer +${m}% / Reseller +${Number.isFinite(rm) && rm >= 0 ? rm : m}%${Number(sr) > 0 ? ` • 1 SC = ${sr} USDT` : ''}`
          );
        }
      } catch (err) {
        if (err.message !== 'Unauthorized') showToast('Error loading preview rates', 'error');
      } finally {
        setLoadingPreview(false);
      }
    },
    [profitInput, resellerProfitInput, smileCoinRateInput, scope, savedMargin, onUnauthorized, showToast]
  );

  const loadInitial = useCallback(async () => {
    try {
      const [settingsRes, gamesRes] = await Promise.all([
        adminRequest('/api/admin/price-sync/settings', {}, { onUnauthorized }),
        adminRequest('/api/admin/games', {}, { onUnauthorized }),
      ]);

      let activeMargin = 1.5;
      let activeResellerMargin = 1.5;
      let activeSmileRate = 0;
      if (settingsRes?.success) {
        if (settingsRes.defaultProfitPercent !== undefined) {
          activeMargin = Number(settingsRes.defaultProfitPercent);
          setSavedMargin(activeMargin);
          setProfitInput(String(activeMargin));
        }
        if (settingsRes.resellerProfitPercent !== undefined) {
          activeResellerMargin = Number(settingsRes.resellerProfitPercent);
          setSavedResellerMargin(activeResellerMargin);
          setResellerProfitInput(String(activeResellerMargin));
        } else {
          setSavedResellerMargin(activeMargin);
          setResellerProfitInput(String(activeMargin));
        }
        if (settingsRes.smileCoinRate !== undefined) {
          activeSmileRate = Number(settingsRes.smileCoinRate);
          setSavedSmileCoinRate(activeSmileRate);
          setSmileCoinRateInput(String(activeSmileRate));
        }
        if (settingsRes.autoSync) {
          setAutoSyncMeta(settingsRes.autoSync);
          setAutoEnabled(Boolean(settingsRes.autoSync.enabled));
          if (settingsRes.autoSync.intervalMinutes) setIntervalMinutes(Number(settingsRes.autoSync.intervalMinutes));
          lastRunRef.current = settingsRes.autoSync.lastRunAt || null;
        }
      }

      if (gamesRes?.success && Array.isArray(gamesRes.games)) {
        const sorted = [...gamesRes.games].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        setGames(sorted);
      }

      await loadPreview({
        live: false,
        customMargin: activeMargin,
        customResellerMargin: activeResellerMargin,
        customSmileRate: activeSmileRate,
        customScope: initialScope || 'all',
      });
    } catch {
      // Handled upstream
    }
  }, [onUnauthorized, initialScope]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  // Poll scheduler status every 20s while tab is open
  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const res = await adminRequest('/api/admin/price-sync/settings', {}, { onUnauthorized });
        if (res?.success && res.autoSync) {
          const changed = res.autoSync.lastRunAt && res.autoSync.lastRunAt !== lastRunRef.current;
          lastRunRef.current = res.autoSync.lastRunAt || null;
          setAutoSyncMeta(res.autoSync);
          if (changed) loadPreview({ live: false });
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 20000);
    return () => clearInterval(id);
  }, [onUnauthorized, loadPreview]);

  async function saveAutoSchedule({ nextEnabled = autoEnabled, nextInterval = intervalMinutes, runNow = false } = {}) {
    setSyncingAction('schedule');
    try {
      const m = parseFloat(profitInput);
      const rm = parseFloat(resellerProfitInput);
      const sr = parseFloat(smileCoinRateInput);
      const payload = { enabled: nextEnabled, intervalMinutes: Number(nextInterval) || 60, runNow };
      if (!isNaN(m) && m >= 0 && m <= 500) payload.profitPercent = m;
      if (!isNaN(rm) && rm >= 0 && rm <= 500) payload.resellerProfitPercent = rm;
      if (!isNaN(sr) && sr >= 0) payload.smileCoinRate = sr;

      const res = await adminRequest(
        '/api/admin/price-sync/auto-config',
        { method: 'POST', body: payload },
        { timeoutMs: runNow ? 95000 : 25000, onUnauthorized }
      );
      if (res.success) {
        if (res.defaultProfitPercent !== undefined) setSavedMargin(Number(res.defaultProfitPercent));
        if (res.resellerProfitPercent !== undefined) setSavedResellerMargin(Number(res.resellerProfitPercent));
        if (res.smileCoinRate !== undefined) setSavedSmileCoinRate(Number(res.smileCoinRate));
        if (res.autoSync) {
          lastRunRef.current = res.autoSync.lastRunAt || null;
          setAutoSyncMeta(res.autoSync);
          setAutoEnabled(Boolean(res.autoSync.enabled));
        }
        if (res.syncResult?.preview) {
          setPreviewItems(res.syncResult.preview);
          setPreviewMetaNote(
            `${res.syncResult.liveMatchedCount || 0} matched live (${res.syncResult.rawChangedCount || 0} raw changes) • Calculated from Raw Price`
          );
        }
        showToast(res.message, 'pink');
      } else {
        showToast(res.error || 'Failed to save schedule', 'error');
      }
    } catch {
      showToast('Error saving auto-sync schedule', 'error');
    } finally {
      setSyncingAction('');
    }
  }

  async function handleSaveMargin() {
    const val = parseFloat(profitInput);
    const resVal = parseFloat(resellerProfitInput);
    if (isNaN(val) || val < 0) return showToast('Enter a valid customer profit percentage', 'error');
    if (isNaN(resVal) || resVal < 0) return showToast('Enter a valid reseller profit percentage', 'error');
    try {
      const res = await adminRequest(
        '/api/admin/price-sync/save-margin',
        {
          method: 'POST',
          body: {
            profitPercent: val,
            resellerProfitPercent: resVal,
            smileCoinRate: smileCoinRateInput !== '' ? parseFloat(smileCoinRateInput) : undefined,
          },
        },
        { onUnauthorized }
      );
      if (res.success) {
        setSavedMargin(val);
        setSavedResellerMargin(resVal);
        if (res.smileCoinRate !== undefined) setSavedSmileCoinRate(Number(res.smileCoinRate));
        showToast(res.message || `✓ Margins saved!`, 'pink');
        loadPreview({ live: false, customMargin: val, customResellerMargin: resVal });
      } else {
        showToast(res.error || 'Failed to save margins', 'error');
      }
    } catch {
      showToast('Error saving profit margins', 'error');
    }
  }

  async function handleSaveSmileCoinRate() {
    const rateNum = parseFloat(smileCoinRateInput);
    if (isNaN(rateNum) || rateNum <= 0) {
      return showToast('Enter a valid Smile Coin rate (USDT per 1 Smile Coin)', 'error');
    }
    const custMargin = parseFloat(profitInput);
    const resMargin = parseFloat(resellerProfitInput);
    setSyncingAction('smilerate');
    try {
      const res = await adminRequest(
        '/api/admin/price-sync/smile-rate',
        {
          method: 'POST',
          body: {
            smileCoinRate: rateNum,
            profitPercent: Number.isFinite(custMargin) && custMargin >= 0 ? custMargin : 1.5,
            resellerProfitPercent: Number.isFinite(resMargin) && resMargin >= 0 ? resMargin : (Number.isFinite(custMargin) && custMargin >= 0 ? custMargin : 1.5),
            applyNow: true,
          },
        },
        { onUnauthorized }
      );
      if (res.success) {
        setSavedSmileCoinRate(Number(res.smileCoinRate));
        setSmileCoinRateInput(String(res.smileCoinRate));
        showToast(res.message || 'Smile Coin rate applied!', 'pink');
        const currentGame = games.find((g) => g.id === scope);
        const smileScope = currentGame && String(currentGame.apiProvider || '').toLowerCase() === 'smileone' ? scope : 'smileone';
        setScope(smileScope);
        await loadPreview({ live: false, customSmileRate: res.smileCoinRate, customScope: smileScope });
        onProductsUpdated?.();
      } else {
        showToast(res.error || 'Failed to save Smile Coin rate', 'error');
      }
    } catch {
      showToast('Error applying Smile Coin rate', 'error');
    } finally {
      setSyncingAction('');
    }
  }

  async function handleExecuteSync({ rawOnly }) {
    const margin = parseFloat(profitInput);
    const resellerMargin = parseFloat(resellerProfitInput);
    const scRate = smileCoinRateInput !== '' ? parseFloat(smileCoinRateInput) : undefined;
    if (!rawOnly && (isNaN(margin) || margin < 0)) {
      return showToast('Please enter a valid customer profit percentage', 'error');
    }
    if (!rawOnly && (isNaN(resellerMargin) || resellerMargin < 0)) {
      return showToast('Please enter a valid reseller profit percentage', 'error');
    }
    const scopeName = scope === 'all' ? 'All Products' : games.find((g) => g.id === scope)?.name || scope;
    const msg = rawOnly
      ? `Fetch live Topix / Smile Coin base rates and update only Raw Price for ${scopeName}?`
      : `Sync base rates AND apply Customer +${margin}% / Reseller +${resellerMargin}% to ${scopeName}?`;
    if (!window.confirm(msg)) return;

    setSyncingAction(rawOnly ? 'raw' : 'live');
    setAlertBox(null);
    try {
      const res = await adminRequest(
        '/api/admin/price-sync',
        {
          method: 'POST',
          body: {
            profitPercent: rawOnly ? undefined : margin,
            resellerProfitPercent: rawOnly ? undefined : resellerMargin,
            smileCoinRate: !isNaN(scRate) ? scRate : undefined,
            gameId: scope,
            rawOnly,
            live: true,
          },
        },
        { timeoutMs: 95000, onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        if (!rawOnly) {
          setSavedMargin(margin);
          setSavedResellerMargin(resellerMargin);
        }
        if (res.smileCoinRate !== undefined) setSavedSmileCoinRate(Number(res.smileCoinRate));
        if (res.autoSync) {
          lastRunRef.current = res.autoSync.lastRunAt || null;
          setAutoSyncMeta(res.autoSync);
        }
        setAlertBox({
          ok: true,
          title: rawOnly ? 'Raw Prices Updated!' : 'Customer & Reseller Rates Synced!',
          text: `${res.message} (${res.liveMatchedCount || 0} live Topix, ${res.rawChangedCount || 0} raw changes)`,
        });
        if (Array.isArray(res.preview)) {
          setPreviewItems(res.preview);
          setPreviewMetaNote(`Customer +${margin}% • Reseller +${resellerMargin}% (${res.rawChangedCount || 0} base changes)`);
        } else {
          loadPreview({ live: false });
        }
        onProductsUpdated?.();
      } else {
        setAlertBox({ ok: false, title: 'Sync Error', text: res.error || 'Failed to sync rates' });
        showToast(res.error || 'Failed to sync rates', 'error');
      }
    } catch {
      showToast('Network error executing rate sync', 'error');
    } finally {
      setSyncingAction('');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Auto-Rate Scheduler Card */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h3>⏱️ Auto-Rate Scheduler</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Last update:{' '}
              {autoSyncMeta?.lastRunAt ? new Date(autoSyncMeta.lastRunAt).toLocaleString() : 'Not synced yet'}
              {autoSyncMeta?.lastSummary
                ? ` • ${autoSyncMeta.lastSummary.liveMatchedCount || 0} live (${autoSyncMeta.lastSummary.rawChangedCount || 0} changed) at +${autoSyncMeta.lastSummary.profitPercent || 0}%`
                : ''}
              {autoSyncMeta?.enabled && autoSyncMeta?.nextRunAt
                ? ` • Next: ${new Date(autoSyncMeta.nextRunAt).toLocaleTimeString()}`
                : ''}
              {autoSyncMeta?.lastError ? ` • ⚠️ ${autoSyncMeta.lastError}` : ''}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <span className={`status-badge ${autoEnabled ? (autoSyncMeta?.lastStatus === 'rate_limited' ? 'status-Processing' : '') : 'status-Cancelled'}`}>
              {autoEnabled
                ? autoSyncMeta?.lastStatus === 'rate_limited'
                  ? 'Active • Rate-Limit Retry'
                  : `Active • Every ${intervalMinutes}m`
                : 'Manual Only'}
            </span>
            <label className="switch-toggle">
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAutoEnabled(next);
                  saveAutoSchedule({ nextEnabled: next, runNow: false });
                }}
              />
              <span className="switch-slider" />
            </label>
            <select
              className="subpage-select"
              style={{ width: 'auto', minWidth: 140, padding: '0.45rem 0.7rem' }}
              value={intervalMinutes}
              onChange={(e) => {
                const nextInt = Number(e.target.value);
                setIntervalMinutes(nextInt);
                if (autoEnabled) saveAutoSchedule({ nextInterval: nextInt, runNow: false });
              }}
            >
              {INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
            <button
              type="button"
              className="neu-btn pink-btn"
              disabled={syncingAction === 'schedule'}
              onClick={() => saveAutoSchedule({ runNow: true })}
            >
              {syncingAction === 'schedule' ? '⏳ Syncing...' : '💾 Save & Run Now'}
            </button>
          </div>
        </div>
      </div>

      {/* Smile.One Coin Rate Card */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h3>🪙 Smile.One Coin Exchange Rate &amp; Calculator</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Saved Rate: <strong style={{ color: 'var(--forest-green)' }}>1 Smile Coin = {savedSmileCoinRate > 0 ? savedSmileCoinRate : 'Not Set'} USDT</strong>{' '}
              • Formula: (Smile Coin Rate × Product Rate) + Profit % (rounded up to 0.1)
            </span>
          </div>
        </div>

        {/* Quick USDT / Smile Coins Converter */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '0.75rem',
            padding: '0.85rem',
            borderRadius: 12,
            background: 'rgba(20, 66, 52, 0.04)',
            border: '1px solid rgba(20, 66, 52, 0.1)',
            marginBottom: '0.9rem',
            alignItems: 'end',
          }}
        >
          <div>
            <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>
              USDT Paid (optional)
            </label>
            <input
              type="number"
              step="any"
              min="0"
              className="subpage-input"
              placeholder="e.g. 100"
              value={calcUsdtPaid}
              onChange={(e) => {
                const usdtVal = e.target.value;
                setCalcUsdtPaid(usdtVal);
                const u = parseFloat(usdtVal);
                const c = parseFloat(calcCoinsGot);
                if (u > 0 && c > 0) setSmileCoinRateInput(String(Number((u / c).toFixed(6))));
              }}
            />
          </div>
          <div>
            <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>
              Smile Coins Received (optional)
            </label>
            <input
              type="number"
              step="any"
              min="0"
              className="subpage-input"
              placeholder="e.g. 5917"
              value={calcCoinsGot}
              onChange={(e) => {
                const coinsVal = e.target.value;
                setCalcCoinsGot(coinsVal);
                const u = parseFloat(calcUsdtPaid);
                const c = parseFloat(coinsVal);
                if (u > 0 && c > 0) setSmileCoinRateInput(String(Number((u / c).toFixed(6))));
              }}
            />
          </div>
          <div>
            <label style={{ fontSize: '0.74rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>
              Test Product Rate (SC)
            </label>
            <input
              type="number"
              step="any"
              min="0"
              className="subpage-input"
              placeholder="e.g. 45.2"
              value={calcTestSc}
              onChange={(e) => setCalcTestSc(e.target.value)}
            />
          </div>
          {(() => {
            const scRate = parseFloat(smileCoinRateInput) || 0;
            const testSc = parseFloat(calcTestSc) || 0;
            const baseUsdt = scRate > 0 && testSc > 0 ? scRate * testSc : 0;
            const cPct = Number.isFinite(parseFloat(profitInput)) ? parseFloat(profitInput) : 1.5;
            const rPct = Number.isFinite(parseFloat(resellerProfitInput)) ? parseFloat(resellerProfitInput) : cPct;
            const custFinal = baseUsdt > 0 ? calcNextTenthUsdt(baseUsdt, cPct) : 0;
            const resFinal = baseUsdt > 0 ? calcNextTenthUsdt(baseUsdt, rPct) : 0;
            return (
              <div style={{ fontSize: '0.78rem', lineHeight: 1.45 }}>
                <div style={{ color: 'var(--text-muted)' }}>Live Test Output:</div>
                {baseUsdt > 0 ? (
                  <div>
                    Base: <strong>{baseUsdt.toFixed(4)}</strong> • Cust: <strong style={{ color: '#059669' }}>{custFinal.toFixed(2)}</strong> • Res: <strong style={{ color: '#0F766E' }}>{resFinal.toFixed(2)}</strong> USDT
                  </div>
                ) : (
                  <div style={{ color: 'var(--text-muted)' }}>Enter rate &amp; SC to preview</div>
                )}
              </div>
            );
          })()}
        </div>

        <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ minWidth: 220, flex: 1 }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>
              Rate for 1 Smile Coin (USDT)
            </label>
            <input
              type="number"
              step="any"
              min="0"
              className="subpage-input"
              placeholder="e.g. 0.0169"
              value={smileCoinRateInput}
              onChange={(e) => setSmileCoinRateInput(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="neu-btn"
            disabled={loadingPreview}
            onClick={() => {
              const rateNum = parseFloat(smileCoinRateInput);
              if (isNaN(rateNum) || rateNum <= 0) {
                return showToast('Enter a valid positive Smile Coin rate first', 'error');
              }
              const currentGame = games.find((g) => g.id === scope);
              const smileScope = currentGame && String(currentGame.apiProvider || '').toLowerCase() === 'smileone' ? scope : 'smileone';
              setScope(smileScope);
              loadPreview({ live: false, customSmileRate: rateNum, customScope: smileScope });
            }}
          >
            {loadingPreview ? '⏳ Previewing...' : 'Preview Smile.One Formula'}
          </button>
          <button
            type="button"
            className="neu-btn pink-btn"
            disabled={syncingAction === 'smilerate'}
            onClick={handleSaveSmileCoinRate}
          >
            {syncingAction === 'smilerate' ? '⏳ Updating...' : '💾 Save & Apply Smile Coin Rate'}
          </button>
        </div>
      </div>

      {/* Profit Margin & Sync Actions */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h3>💹 Customer &amp; Reseller Margins</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Customer: <strong style={{ color: 'var(--forest-green)' }}>+{savedMargin}%</strong> • Reseller:{' '}
              <strong style={{ color: '#0F766E' }}>+{savedResellerMargin}%</strong>
            </span>
          </div>
          <span className="admin-pill">{previewItems.length} items</span>
        </div>

        <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: '0.9rem' }}>
          <div style={{ minWidth: 200, flex: 1 }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>Target Scope</label>
            <select
              className="subpage-select"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                loadPreview({ live: false, customScope: e.target.value });
              }}
            >
              <option value="all">🌐 All Products (Entire Storefront)</option>
              <option value="smileone">🪙 All Smile.One Products Only</option>
              {games.map((g) => (
                <option key={g.id} value={g.id}>🎮 {g.name}</option>
              ))}
            </select>
          </div>

          <div style={{ width: 155 }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>Customer Profit (%)</label>
            <input
              type="number"
              step="any"
              min="0"
              className="subpage-input"
              value={profitInput}
              onChange={(e) => setProfitInput(e.target.value)}
            />
          </div>

          <div style={{ width: 155 }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, display: 'block', marginBottom: 4 }}>Reseller Profit (%)</label>
            <input
              type="number"
              step="any"
              min="0"
              className="subpage-input"
              value={resellerProfitInput}
              onChange={(e) => setResellerProfitInput(e.target.value)}
            />
          </div>

          <button type="button" className="neu-btn" onClick={handleSaveMargin}>💾 Save %</button>
          <button
            type="button"
            className="neu-btn"
            disabled={loadingPreview}
            onClick={() => loadPreview({ live: true })}
          >
            {loadingPreview ? '⏳ Fetching...' : '🔍 Fetch & Preview'}
          </button>
          <button
            type="button"
            className="neu-btn"
            disabled={Boolean(syncingAction)}
            onClick={() => handleExecuteSync({ rawOnly: true })}
          >
            {syncingAction === 'raw' ? '⏳ Syncing...' : '⬇️ Sync Raw Only'}
          </button>
          <button
            type="button"
            className="neu-btn pink-btn"
            disabled={Boolean(syncingAction)}
            onClick={() => handleExecuteSync({ rawOnly: false })}
          >
            {syncingAction === 'live' ? '⏳ Syncing...' : 'Sync & Apply Live'}
          </button>
        </div>

        <div className="filter-pills-row" style={{ marginBottom: '0.9rem' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', marginRight: 4 }}>Customer Presets:</span>
          {PRESET_MARGINS.map((p) => (
            <button
              key={p}
              type="button"
              className={`filter-pill ${Number(profitInput) === p ? 'active' : ''}`}
              onClick={() => {
                setProfitInput(String(p));
                loadPreview({ live: false, customMargin: p });
              }}
            >
              +{p}%
            </button>
          ))}
        </div>

        {alertBox && (
          <div
            style={{
              padding: '0.75rem 1rem',
              borderRadius: 10,
              marginBottom: '0.9rem',
              background: alertBox.ok ? 'rgba(5, 150, 105, 0.12)' : 'rgba(220, 38, 38, 0.1)',
              border: `1.5px solid ${alertBox.ok ? '#059669' : '#DC2626'}`,
              color: alertBox.ok ? '#065F46' : '#991B1B',
              fontSize: '0.84rem',
            }}
          >
            <strong>{alertBox.title}:</strong> {alertBox.text}
          </div>
        )}

        {previewMetaNote && (
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>{previewMetaNote}</p>
        )}

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Game</th>
                <th>Package</th>
                <th>Base Cost (USDT)</th>
                <th>Normal Customer (+{profitInput || 0}%)</th>
                <th>Reseller (+{resellerProfitInput || 0}%)</th>
                <th>Cust Profit</th>
                <th>Diff</th>
              </tr>
            </thead>
            <tbody>
              {previewItems.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                    No products found for this scope.
                  </td>
                </tr>
              ) : (
                previewItems.map((item, idx) => {
                  const rawPrice = Number(item.rawPrice !== undefined ? item.rawPrice : item.basePrice);
                  const diff = Number(item.priceDiff || 0);
                  return (
                    <tr key={`${item.gameId}_${item.denom}_${idx}`}>
                      <td>
                        <strong style={{ color: 'var(--forest-green)' }}>{item.gameName}</strong>
                        <div className="mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {item.gameId} • {item.apiProvider || 'topix'}
                        </div>
                      </td>
                      <td>
                        <strong>{item.packageName}</strong>{' '}
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>({item.denom})</span>
                        {item.coinRate ? (
                          <div style={{ fontSize: '0.7rem', color: '#0F766E' }}>
                            Product Rate: {Number(item.coinRate).toFixed(2)} SC
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <strong className="mono" style={{ color: 'var(--forest-green)' }}>{rawPrice.toFixed(4)}</strong>{' '}
                        <span className="status-badge" style={{ fontSize: '0.65rem' }}>
                          {item.rawSource === 'topix_live' ? 'Live' : item.rawSource === 'smile_coin_formula' ? 'SC×Rate' : 'Stored'}
                        </span>
                      </td>
                      <td><strong>{Number(item.newPrice).toFixed(2)} USDT</strong></td>
                      <td style={{ color: '#0F766E', fontWeight: 700 }}>
                        {Number(item.newResellerPrice ?? item.newPrice).toFixed(2)} USDT
                      </td>
                      <td style={{ color: '#059669', fontWeight: 700 }}>
                        {Number(item.profitAmount) >= 0 ? '+' : ''}{Number(item.profitAmount).toFixed(2)}
                      </td>
                      <td>
                        {diff > 0 ? (
                          <span style={{ color: '#059669', fontWeight: 700 }}>+{diff.toFixed(2)}</span>
                        ) : diff < 0 ? (
                          <span style={{ color: '#DC2626', fontWeight: 700 }}>{diff.toFixed(2)}</span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
