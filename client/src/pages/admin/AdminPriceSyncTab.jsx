import { useCallback, useEffect, useRef, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';
import { calcFloorCentUsdt } from '../../utils/pricing';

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
  const [priceSyncMonitor, setPriceSyncMonitor] = useState(null);
  const [syncProgress, setSyncProgress] = useState(null);
  const [fetchDetails, setFetchDetails] = useState([]);
  const [unsuccessfulGames, setUnsuccessfulGames] = useState([]);
  const [showSyncDetails, setShowSyncDetails] = useState(false);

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
          { timeoutMs: live ? 300000 : 25000, onUnauthorized }
        );
        if (res.success && res.preview) {
          if (res.priceSyncMonitor) setPriceSyncMonitor(res.priceSyncMonitor);
          if (res.priceSyncProgress) setSyncProgress(res.priceSyncProgress);
          if (live && Array.isArray(res.fetchDetails)) setFetchDetails(res.fetchDetails);
          if (live && Array.isArray(res.unsuccessfulGames)) setUnsuccessfulGames(res.unsuccessfulGames);
          setPreviewItems(res.preview);
          setPreviewMetaNote(
            live
              ? `${res.liveMatchedCount || 0} matched live (${res.rawChangedCount || 0} raw changes) • Customer +${m}% / Reseller +${Number.isFinite(rm) && rm >= 0 ? rm : m}%`
              : `Previewing ${res.preview.length} item(s) at Customer +${m}% / Reseller +${Number.isFinite(rm) && rm >= 0 ? rm : m}%${Number(sr) > 0 ? ` • 1 SC = ${sr} USDT` : ''}`
          );
          const issues = res.unsuccessfulGames || res.failedDetails || [];
          if (live && (issues.length > 0 || res.rateLimited)) {
            const first = issues[0];
            setAlertBox({
              ok: false,
              title: res.rateLimited ? 'Topix Rate Limit Detected During Fetch' : `${issues.length} Game(s) Did Not Sync Fully`,
              text: first
                ? `${first.gameName || first.code}: ${first.message}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}`
                : `${(res.failedCodes || []).join(', ')} failed`,
            });
          } else if (live) {
            setAlertBox({
              ok: true,
              title: 'Live Topix Fetch Complete',
              text: `Fetched ${res.topixGamesFetched || 0} Topix game(s), matched ${res.liveMatchedCount || 0} packages.`,
            });
          }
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
          const summary = settingsRes.autoSync.lastSummary || {};
          if (Array.isArray(summary.fetchDetails)) {
            setFetchDetails(summary.fetchDetails);
          }
          const summaryIssues = Array.isArray(summary.unsuccessfulGames) && summary.unsuccessfulGames.length > 0
            ? summary.unsuccessfulGames
            : (Array.isArray(summary.failedDetails) ? summary.failedDetails : []);
          if (summaryIssues.length > 0) {
            setUnsuccessfulGames(summaryIssues);
          }
          lastRunRef.current = settingsRes.autoSync.lastRunAt || null;
        }
        if (settingsRes.priceSyncMonitor) {
          setPriceSyncMonitor(settingsRes.priceSyncMonitor);
        }
        if (settingsRes.priceSyncProgress) {
          setSyncProgress(settingsRes.priceSyncProgress);
          const progIssues = Array.isArray(settingsRes.priceSyncProgress.unsuccessfulGames)
            ? settingsRes.priceSyncProgress.unsuccessfulGames
            : [];
          if (progIssues.length > 0) {
            setUnsuccessfulGames(progIssues);
          }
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

  const refreshLivePriceSyncStatus = useCallback(async () => {
    try {
      const res = await adminRequest('/api/admin/price-sync/live-status', {}, { onUnauthorized });
      if (res?.success) {
        if (res.monitor) setPriceSyncMonitor(res.monitor);
        if (res.progress) {
          setSyncProgress(res.progress);
          if (Array.isArray(res.progress.fetchDetails) && res.progress.fetchDetails.length > 0) {
            setFetchDetails(res.progress.fetchDetails);
          }
          if (!res.progress.running && Array.isArray(res.progress.unsuccessfulGames)) {
            setUnsuccessfulGames(res.progress.unsuccessfulGames);
          }
        }
      }
    } catch {
      // Ignore silent poll errors
    }
  }, [onUnauthorized]);

  // Poll scheduler status every 20s while tab is open
  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const res = await adminRequest('/api/admin/price-sync/settings', {}, { onUnauthorized });
        if (res?.priceSyncMonitor) setPriceSyncMonitor(res.priceSyncMonitor);
        if (res?.priceSyncProgress) setSyncProgress(res.priceSyncProgress);
        if (res?.success && res.autoSync) {
          const changed = res.autoSync.lastRunAt && res.autoSync.lastRunAt !== lastRunRef.current;
          lastRunRef.current = res.autoSync.lastRunAt || null;
          setAutoSyncMeta(res.autoSync);
          const summary = res.autoSync.lastSummary || {};
          if (Array.isArray(summary.fetchDetails)) {
            setFetchDetails(summary.fetchDetails);
          }
          const summaryIssues = Array.isArray(summary.unsuccessfulGames) && summary.unsuccessfulGames.length > 0
            ? summary.unsuccessfulGames
            : (Array.isArray(summary.failedDetails) ? summary.failedDetails : []);
          if (summaryIssues.length > 0) {
            setUnsuccessfulGames(summaryIssues);
          }
          if (changed) loadPreview({ live: false });
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 20000);
    return () => clearInterval(id);
  }, [onUnauthorized, loadPreview]);

  // Fast 1s progress polling while Price Sync / Live Fetch is actively running
  useEffect(() => {
    const isSyncRunning = Boolean(loadingPreview || (syncingAction && syncingAction !== 'smilerate') || syncProgress?.running);
    if (!isSyncRunning) return undefined;
    refreshLivePriceSyncStatus();
    const id = setInterval(() => {
      refreshLivePriceSyncStatus();
    }, 1000);
    return () => clearInterval(id);
  }, [loadingPreview, syncingAction, syncProgress?.running, refreshLivePriceSyncStatus]);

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
        { timeoutMs: runNow ? 300000 : 25000, onUnauthorized }
      );
      if (res.success) {
        if (res.priceSyncMonitor) setPriceSyncMonitor(res.priceSyncMonitor);
        if (res.priceSyncProgress) setSyncProgress(res.priceSyncProgress);
        if (res.defaultProfitPercent !== undefined) setSavedMargin(Number(res.defaultProfitPercent));
        if (res.resellerProfitPercent !== undefined) setSavedResellerMargin(Number(res.resellerProfitPercent));
        if (res.smileCoinRate !== undefined) setSavedSmileCoinRate(Number(res.smileCoinRate));
        if (res.autoSync) {
          lastRunRef.current = res.autoSync.lastRunAt || null;
          setAutoSyncMeta(res.autoSync);
          setAutoEnabled(Boolean(res.autoSync.enabled));
        }
        if (Array.isArray(res.syncResult?.fetchDetails)) {
          setFetchDetails(res.syncResult.fetchDetails);
        }
        if (Array.isArray(res.syncResult?.unsuccessfulGames)) {
          setUnsuccessfulGames(res.syncResult.unsuccessfulGames);
        }
        if (res.syncResult?.preview) {
          setPreviewItems(res.syncResult.preview);
          setPreviewMetaNote(
            `${res.syncResult.liveMatchedCount || 0} matched live (${res.syncResult.rawChangedCount || 0} raw changes) • Calculated from Raw Price`
          );
        }
        const issues = res.syncResult?.unsuccessfulGames || res.syncResult?.failedDetails || [];
        if (issues.length > 0 || res.syncResult?.rateLimited) {
          const first = issues[0];
          setAlertBox({
            ok: false,
            title: res.syncResult.rateLimited ? 'Auto-Sync Hit Topix Rate Limit' : `${issues.length} Game(s) Did Not Sync Fully`,
            text: first
              ? `${first.gameName || first.code}: ${first.message}`
              : (res.autoSync?.lastError || 'Some Topix calls failed'),
          });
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
        { timeoutMs: 300000, onUnauthorized }
      );
      if (res.success) {
        if (res.priceSyncMonitor) setPriceSyncMonitor(res.priceSyncMonitor);
        if (res.priceSyncProgress) setSyncProgress(res.priceSyncProgress);
        if (Array.isArray(res.fetchDetails)) setFetchDetails(res.fetchDetails);
        if (Array.isArray(res.unsuccessfulGames)) setUnsuccessfulGames(res.unsuccessfulGames);
        const issues = res.unsuccessfulGames || res.failedDetails || [];
        const hasFailures = Boolean(res.rateLimited || issues.length > 0);
        showToast(
          hasFailures ? `${issues.length || 'Some'} game(s) did not sync fully (see list below)` : res.message,
          hasFailures ? 'error' : 'pink'
        );
        if (!rawOnly) {
          setSavedMargin(margin);
          setSavedResellerMargin(resellerMargin);
        }
        if (res.smileCoinRate !== undefined) setSavedSmileCoinRate(Number(res.smileCoinRate));
        if (res.autoSync) {
          lastRunRef.current = res.autoSync.lastRunAt || null;
          setAutoSyncMeta(res.autoSync);
        }
        const firstFail = issues[0];
        setAlertBox({
          ok: !hasFailures,
          title: hasFailures
            ? (res.rateLimited ? 'Sync Hit Topix Rate Limit (429)' : `${issues.length} Game(s) Did Not Sync Fully`)
            : (rawOnly ? 'Raw Prices Updated!' : 'Customer & Reseller Rates Synced!'),
          text: hasFailures && firstFail
            ? `${res.topixGamesFetched || 0} fetched, ${issues.length} unsuccessful — ${firstFail.gameName || firstFail.code}: ${firstFail.message}`
            : `${res.message} (${res.liveMatchedCount || 0} live Topix, ${res.rawChangedCount || 0} raw changes)`,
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

      {/* Price Sync Live Progress & Topix API Response (Compact, Isolated from Overview) */}
      <div className="admin-card" style={{ padding: '0.85rem 1.05rem' }}>
        <div className="admin-card-head" style={{ marginBottom: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '0.96rem' }}>⚡ Price Sync Live Progress &amp; Topix Response</h3>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                padding: '0.16rem 0.55rem',
                borderRadius: 9999,
                fontSize: '0.71rem',
                fontWeight: 700,
                background: syncProgress?.running
                  ? 'rgba(5, 150, 105, 0.14)'
                  : priceSyncMonitor?.health === 'rate_limited'
                  ? 'rgba(217, 119, 6, 0.14)'
                  : priceSyncMonitor?.health === 'degraded'
                  ? 'rgba(220, 38, 38, 0.12)'
                  : priceSyncMonitor?.health === 'healthy'
                  ? 'rgba(5, 150, 105, 0.12)'
                  : 'rgba(100, 116, 139, 0.12)',
                color: syncProgress?.running
                  ? '#065F46'
                  : priceSyncMonitor?.health === 'rate_limited'
                  ? '#92400E'
                  : priceSyncMonitor?.health === 'degraded'
                  ? '#991B1B'
                  : priceSyncMonitor?.health === 'healthy'
                  ? '#065F46'
                  : '#475569',
              }}
            >
              {syncProgress?.running
                ? `⏳ Syncing ${syncProgress.percent || 0}%`
                : priceSyncMonitor?.health === 'rate_limited'
                ? '🟠 Rate Limited (429)'
                : priceSyncMonitor?.health === 'degraded'
                ? '🔴 Issue Detected'
                : priceSyncMonitor?.health === 'healthy'
                ? '🟢 Operational'
                : priceSyncMonitor?.health === 'unconfigured'
                ? '🟡 Unconfigured'
                : '⚪ Idle'}
            </span>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              Calls: <strong>{priceSyncMonitor?.counts?.total ?? 0}</strong> (
              <span style={{ color: '#059669' }}>{priceSyncMonitor?.counts?.ok ?? 0} OK</span>
              {(priceSyncMonitor?.counts?.rateLimited || 0) > 0 ? (
                <> • <span style={{ color: '#D97706' }}>{priceSyncMonitor.counts.rateLimited} 429</span></>
              ) : null}
              {(priceSyncMonitor?.counts?.errors || 0) > 0 ? (
                <> • <span style={{ color: '#DC2626' }}>{priceSyncMonitor.counts.errors} Err</span></>
              ) : null}
              ) • 2s pacing
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {fetchDetails.length > 0 && (
              <button
                type="button"
                className="action-btn-sm"
                onClick={() => setShowSyncDetails((v) => !v)}
              >
                {showSyncDetails ? `▲ Hide Games (${fetchDetails.length})` : `▼ Games (${fetchDetails.length})`}
              </button>
            )}
            <button type="button" className="action-btn-sm" onClick={refreshLivePriceSyncStatus}>
              🔄
            </button>
          </div>
        </div>

        {/* Compact Progress Bar */}
        {(syncProgress?.running || (syncProgress?.totalGames || 0) > 0) && (
          <div
            style={{
              padding: '0.5rem 0.7rem',
              borderRadius: 8,
              marginBottom: '0.5rem',
              background: 'rgba(20, 66, 52, 0.04)',
              border: '1px solid rgba(20, 66, 52, 0.1)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: 4, fontSize: '0.76rem' }}>
              <span>
                {syncProgress.running ? (
                  <>
                    <strong>Syncing:</strong>{' '}
                    <span style={{ color: 'var(--forest-green)', fontWeight: 700 }}>
                      {syncProgress.currentGameName || syncProgress.currentGameCode || 'Preparing...'}
                    </span>
                    {syncProgress.currentGameCode ? <code className="mono" style={{ marginLeft: 4 }}>({syncProgress.currentGameCode})</code> : null}
                    {syncProgress.waitNote ? <span style={{ color: 'var(--text-muted)' }}> — {syncProgress.waitNote}</span> : null}
                  </>
                ) : (
                  <>
                    <strong>Last Sync:</strong> {syncProgress.phase === 'error' ? 'Failed' : 'Done'}
                    {syncProgress.waitNote ? <span style={{ color: 'var(--text-muted)' }}> — {syncProgress.waitNote}</span> : null}
                  </>
                )}
              </span>
              <strong style={{ color: 'var(--forest-green)', whiteSpace: 'nowrap' }}>
                {syncProgress.completedGames || 0}/{syncProgress.totalGames || 0} ({syncProgress.percent || 0}%)
              </strong>
            </div>
            <div style={{ width: '100%', height: 6, borderRadius: 9999, background: 'rgba(20, 66, 52, 0.12)', overflow: 'hidden' }}>
              <div
                style={{
                  width: `${Math.min(100, Math.max(0, Number(syncProgress.percent) || 0))}%`,
                  height: '100%',
                  borderRadius: 9999,
                  background: syncProgress.phase === 'error' ? '#DC2626' : syncProgress.running ? 'linear-gradient(90deg, #059669, #EC4899)' : '#059669',
                  transition: 'width 0.35s ease',
                }}
              />
            </div>
          </div>
        )}

        {autoSyncMeta?.lastError && (
          <div
            style={{
              padding: '0.4rem 0.65rem',
              borderRadius: 8,
              marginBottom: '0.5rem',
              background: autoSyncMeta.lastStatus === 'rate_limited' ? 'rgba(217, 119, 6, 0.12)' : 'rgba(220, 38, 38, 0.1)',
              border: `1px solid ${autoSyncMeta.lastStatus === 'rate_limited' ? 'rgba(217, 119, 6, 0.35)' : 'rgba(220, 38, 38, 0.3)'}`,
              color: autoSyncMeta.lastStatus === 'rate_limited' ? '#92400E' : '#991B1B',
              fontSize: '0.75rem',
              fontWeight: 600,
            }}
          >
            ⚠️ {autoSyncMeta.lastError}
          </div>
        )}

        {/* Always show EVERY game that did not get full sync success */}
        {(() => {
          const liveFailedFetch = fetchDetails.filter((d) => d.status !== 'ok');
          const savedFailed = Array.isArray(autoSyncMeta?.lastSummary?.failedDetails)
            ? autoSyncMeta.lastSummary.failedDetails
            : [];
          let nonSuccessList = liveFailedFetch;
          if (!syncProgress?.running) {
            const sourceList = unsuccessfulGames.length > 0
              ? unsuccessfulGames
              : (savedFailed.length >= liveFailedFetch.length ? savedFailed : liveFailedFetch);
            const seen = new Set();
            nonSuccessList = [];
            for (const item of [...sourceList, ...liveFailedFetch]) {
              const key = String(item.gameId || item.code || '').toLowerCase();
              if (!key || seen.has(key)) continue;
              seen.add(key);
              nonSuccessList.push(item);
            }
          }
          if (nonSuccessList.length === 0) return null;
          return (
            <div style={{ marginBottom: '0.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#991B1B', marginBottom: 4 }}>
                ❌ Games Not Synced / Failed ({nonSuccessList.length}):
              </div>
              <div className="admin-table-wrap" style={{ border: '1px solid rgba(220, 38, 38, 0.22)', borderRadius: 8 }}>
                <table className="admin-table" style={{ fontSize: '0.73rem' }}>
                  <thead>
                    <tr>
                      <th style={{ padding: '0.3rem 0.5rem' }}>Game</th>
                      <th style={{ padding: '0.3rem 0.5rem' }}>Code</th>
                      <th style={{ padding: '0.3rem 0.5rem' }}>Issue</th>
                      <th style={{ padding: '0.3rem 0.5rem' }}>HTTP</th>
                      <th style={{ padding: '0.3rem 0.5rem' }}>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nonSuccessList.map((g, idx) => {
                      const isRl = g.status === 'rate_limited' || g.rateLimited;
                      const isPartial = g.status === 'partial_match';
                      const badgeLabel = isRl
                        ? '429 LIMIT'
                        : isPartial
                        ? 'PARTIAL'
                        : g.status === 'no_match'
                        ? 'NO MATCH'
                        : g.status === 'no_packages'
                        ? 'NO PACKS'
                        : 'FAILED';
                      return (
                        <tr key={`${g.gameId || g.code}_${idx}`}>
                          <td style={{ padding: '0.26rem 0.5rem', fontWeight: 600 }}>{g.gameName || g.code}</td>
                          <td style={{ padding: '0.26rem 0.5rem' }}><code className="mono">{g.code}</code></td>
                          <td style={{ padding: '0.26rem 0.5rem' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '0.08rem 0.36rem',
                                borderRadius: 5,
                                fontSize: '0.66rem',
                                fontWeight: 800,
                                background: isRl || isPartial ? 'rgba(217, 119, 6, 0.16)' : 'rgba(220, 38, 38, 0.14)',
                                color: isRl || isPartial ? '#92400E' : '#991B1B',
                              }}
                            >
                              {badgeLabel}
                            </span>
                          </td>
                          <td className="mono" style={{ padding: '0.26rem 0.5rem' }}>{g.httpStatus ?? g.apiCode ?? '—'}</td>
                          <td style={{ padding: '0.26rem 0.5rem', color: isRl || isPartial ? '#92400E' : '#991B1B' }}>
                            {g.message || 'Sync did not succeed'}
                            {g.retryAfterSec ? ` (${g.retryAfterSec}s)` : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {showSyncDetails && fetchDetails.length > 0 && (
          <div className="admin-table-wrap" style={{ marginBottom: '0.5rem' }}>
            <table className="admin-table" style={{ fontSize: '0.74rem' }}>
              <thead>
                <tr>
                  <th style={{ padding: '0.35rem 0.5rem' }}>Game</th>
                  <th style={{ padding: '0.35rem 0.5rem' }}>Code</th>
                  <th style={{ padding: '0.35rem 0.5rem' }}>Status</th>
                  <th style={{ padding: '0.35rem 0.5rem' }}>HTTP</th>
                  <th style={{ padding: '0.35rem 0.5rem' }}>ms</th>
                  <th style={{ padding: '0.35rem 0.5rem' }}>Response</th>
                </tr>
              </thead>
              <tbody>
                {fetchDetails.map((d, idx) => {
                  const isOk = d.status === 'ok';
                  const isRl = d.status === 'rate_limited' || d.rateLimited;
                  return (
                    <tr key={`${d.code}_${idx}`}>
                      <td style={{ padding: '0.28rem 0.5rem', fontWeight: 600 }}>{d.gameName || d.code}</td>
                      <td style={{ padding: '0.28rem 0.5rem' }}><code className="mono">{d.code}</code></td>
                      <td style={{ padding: '0.28rem 0.5rem' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '0.1rem 0.38rem',
                            borderRadius: 5,
                            fontSize: '0.67rem',
                            fontWeight: 800,
                            background: isOk ? 'rgba(5, 150, 105, 0.12)' : isRl ? 'rgba(217, 119, 6, 0.16)' : 'rgba(220, 38, 38, 0.14)',
                            color: isOk ? '#065F46' : isRl ? '#92400E' : '#991B1B',
                          }}
                        >
                          {isOk ? 'OK' : isRl ? '429' : 'ERR'}
                        </span>
                      </td>
                      <td className="mono" style={{ padding: '0.28rem 0.5rem' }}>{d.httpStatus ?? d.apiCode ?? '—'}</td>
                      <td style={{ padding: '0.28rem 0.5rem' }}>{d.latencyMs ?? 0}</td>
                      <td style={{ padding: '0.28rem 0.5rem', color: isOk ? 'var(--text-muted)' : isRl ? '#92400E' : '#991B1B' }}>
                        {d.message || '—'}
                        {d.retryAfterSec ? ` (${d.retryAfterSec}s)` : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {(priceSyncMonitor?.recentCalls || []).length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            {(priceSyncMonitor.recentCalls || []).map((c) => (
              <div
                key={c.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                  padding: '0.24rem 0.55rem',
                  borderRadius: 6,
                  background: c.status === 'ok' ? 'rgba(20, 66, 52, 0.04)' : c.rateLimited ? 'rgba(217, 119, 6, 0.12)' : 'rgba(220, 38, 38, 0.09)',
                }}
              >
                <span>
                  <strong style={{ color: c.status === 'ok' ? '#059669' : c.rateLimited ? '#D97706' : '#DC2626' }}>
                    {c.status.toUpperCase()} {c.httpStatus ?? c.apiCode ?? ''}
                  </strong>{' '}
                  • {c.latencyMs}ms — {c.message}
                </span>
                <span style={{ whiteSpace: 'nowrap' }}>{new Date(c.timestamp).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.76rem', margin: 0 }}>
            Live syncing game, % completed, all failed games, and Topix Price Sync responses appear here when syncing.
          </p>
        )}
      </div>

      {/* Smile.One Coin Rate Card */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h3>🪙 Smile.One Coin Exchange Rate &amp; Calculator</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Saved Rate: <strong style={{ color: 'var(--forest-green)' }}>1 Smile Coin = {savedSmileCoinRate > 0 ? savedSmileCoinRate : 'Not Set'} USDT</strong>{' '}
              • Formula: (Smile Coin Rate × Product Rate) + Profit % (rounded down to 0.01)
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
            const custFinal = baseUsdt > 0 ? calcFloorCentUsdt(baseUsdt, cPct) : 0;
            const resFinal = baseUsdt > 0 ? calcFloorCentUsdt(baseUsdt, rPct) : 0;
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
