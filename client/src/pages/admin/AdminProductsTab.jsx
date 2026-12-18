import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';
import { AdminCardsSkeleton } from '../../components/Skeleton';
import { calcFloorCentUsdt } from '../../utils/pricing';

const FALLBACK_IMG = 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=200';

function sortAlpha(list) {
  return [...(list || [])].sort((a, b) => {
    const cmp = String(a?.name || '').trim().localeCompare(String(b?.name || '').trim(), undefined, { sensitivity: 'base' });
    return cmp !== 0 ? cmp : String(a?.id || '').localeCompare(String(b?.id || ''));
  });
}

function isIncompleteDummyProduct(g) {
  if (!g) return false;
  const pkgs = Array.isArray(g.packages) ? g.packages : [];
  if (pkgs.length === 0) return true;
  if (pkgs.length === 1) {
    const p = pkgs[0];
    return String(p.denom || '') === '100' && Number(p.price) === 1.25 && Number(p.rawPrice) === 1;
  }
  return false;
}

function getGameCurrencyInfo(code, gameName) {
  const c = String(code || '').toLowerCase();
  const n = String(gameName || '').toLowerCase();
  if (c.includes('freefire') || n.includes('free fire')) return { name: 'Diamonds', icon: '💎' };
  if (c.includes('pubg') || n.includes('pubg')) return { name: 'UC', icon: '🟡' };
  if (c.includes('mlbb') || n.includes('mobile legends')) return { name: 'Diamonds', icon: '💎' };
  if (c.includes('roblox') || n.includes('roblox')) return { name: 'Robux', icon: '🪙' };
  if (c.includes('genshin') || n.includes('genshin')) return { name: 'Genesis Crystals', icon: '✨' };
  if (c.includes('bloodstrike') || n.includes('blood strike')) return { name: 'Gold', icon: '🪙' };
  if (c.includes('hok') || n.includes('honor of kings')) return { name: 'Tokens', icon: '💠' };
  if (c.includes('codm') || n.includes('call of duty')) return { name: 'CP', icon: '🟡' };
  if (c.includes('valorant') || n.includes('valorant')) return { name: 'VP', icon: '🎯' };
  return { name: 'Coins', icon: '🪙' };
}

export default function AdminProductsTab({ onUnauthorized, onOpenPriceSync }) {
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [products, setProducts] = useState([]);
  const [customCategories, setCustomCategories] = useState([]);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncingReqs, setSyncingReqs] = useState(false);

  // Add Package Modal
  const [addPkgGame, setAddPkgGame] = useState(null);
  const [newPkg, setNewPkg] = useState({ name: '', denom: '', amount: '', rawPrice: '', price: '', resellerPrice: '', discount: '' });

  // Edit Package Modal
  const [editPkgTarget, setEditPkgTarget] = useState(null);
  const [editPkgForm, setEditPkgForm] = useState({
    name: '',
    denom: '',
    amount: '',
    rawPrice: '',
    profitPercent: '1.5',
    price: '',
    resellerPrice: '',
    discount: '',
  });

  // Scan & Fix Product/Denom Changes Modal
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanScope, setScanScope] = useState('all');
  const [scanData, setScanData] = useState(null);
  const [scanningCatalog, setScanningCatalog] = useState(false);
  const [fixingCatalog, setFixingCatalog] = useState(false);
  const [fixingGameId, setFixingGameId] = useState('');
  const [scanFilterIssuesOnly, setScanFilterIssuesOnly] = useState(true);
  const [codeOverrides, setCodeOverrides] = useState({});
  const [fixOptions, setFixOptions] = useState({
    addNewDenoms: true,
    removeMissingDenoms: true,
    fixDenomKeys: true,
    updatePrices: true,
    remapMovedGames: true,
    deactivateMissingGames: false,
  });

  // Topix 1-Click Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [availableGames, setAvailableGames] = useState([]);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState('');
  const [importSearch, setImportSearch] = useState('');
  const [skipComplete, setSkipComplete] = useState(true);
  const [cardStatuses, setCardStatuses] = useState({}); // code -> text
  const [bulkRunning, setBulkRunning] = useState(false);
  const bulkCancelRef = useRef(false);
  const [bulkProgress, setBulkProgress] = useState({ active: false, pct: 0, status: '', stats: '' });

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminRequest('/api/admin/games', {}, { onUnauthorized });
      if (res.success && Array.isArray(res.games)) setProducts(sortAlpha(res.games));
      if (res.success && Array.isArray(res.categories)) {
        setCustomCategories(res.categories.map((c) => String(c || '').trim()).filter(Boolean));
      }
    } catch (err) {
      if (err.message !== 'Unauthorized') showToast('Error loading products', 'error');
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized, showToast]);

  const resolveProductCategory = useCallback(
    (rawCat) => {
      const clean = String(rawCat || '').trim();
      const hit = customCategories.find((c) => c.toLowerCase() === clean.toLowerCase());
      return hit || 'Games';
    },
    [customCategories]
  );

  async function handleCreateCategory(e) {
    e.preventDefault();
    const clean = newCategoryName.trim();
    if (!clean) return;
    try {
      const res = await adminRequest('/api/admin/categories', { method: 'POST', body: { name: clean } }, { onUnauthorized });
      if (res.success) {
        setCustomCategories(res.categories || []);
        setNewCategoryName('');
        showToast(res.message || `Category "${clean}" created!`, 'pink');
      } else {
        showToast(res.error || 'Could not create category', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Network error creating category', 'error');
    }
  }

  async function handleDeleteCategory(catName) {
    if (!window.confirm(`Delete custom category "${catName}"? Products inside it will revert to "Games".`)) return;
    try {
      const res = await adminRequest(
        `/api/admin/categories/${encodeURIComponent(catName)}`,
        { method: 'DELETE' },
        { onUnauthorized }
      );
      if (res.success) {
        setCustomCategories(res.categories || []);
        loadProducts();
        showToast(res.message || 'Category deleted', 'pink');
      } else {
        showToast(res.error || 'Could not delete category', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Network error deleting category', 'error');
    }
  }

  async function toggleTrending(g) {
    const nextTrending = !Boolean(g.isTrending);
    try {
      const res = await adminRequest(
        `/api/admin/games/${encodeURIComponent(g.id)}`,
        { method: 'PUT', body: { isTrending: nextTrending } },
        { onUnauthorized }
      );
      if (res.success) {
        setProducts((list) => list.map((item) => (item.id === g.id ? { ...item, isTrending: nextTrending } : item)));
        showToast(nextTrending ? `"${g.name}" flagged as Trending!` : `Removed Trending from "${g.name}"`, 'pink');
      } else {
        showToast(res.error || 'Failed to update Trending flag', 'error');
      }
    } catch {
      showToast('Network error updating Trending status', 'error');
    }
  }

  async function changeProductCategory(g, nextCategory) {
    try {
      const res = await adminRequest(
        `/api/admin/games/${encodeURIComponent(g.id)}`,
        { method: 'PUT', body: { category: nextCategory } },
        { onUnauthorized }
      );
      if (res.success) {
        setProducts((list) => list.map((item) => (item.id === g.id ? { ...item, category: nextCategory } : item)));
        showToast(`"${g.name}" moved to ${nextCategory}`, 'pink');
      } else {
        showToast(res.error || 'Failed to update category', 'error');
      }
    } catch {
      showToast('Network error updating category', 'error');
    }
  }

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return products;
    return products.filter(
      (g) =>
        g.name?.toLowerCase().includes(q) ||
        g.id?.toLowerCase().includes(q) ||
        g.publisher?.toLowerCase().includes(q) ||
        g.topixGameCode?.toLowerCase().includes(q)
    );
  }, [products, search]);

  const importedMap = useMemo(() => {
    const map = new Map();
    products.forEach((g) => {
      const st = { incomplete: isIncompleteDummyProduct(g), count: (g.packages || []).length };
      if (g.topixGameCode) map.set(String(g.topixGameCode).trim().toLowerCase(), st);
      if (g.id) map.set(String(g.id).trim().toLowerCase(), st);
    });
    return map;
  }, [products]);

  const filteredTopixGames = useMemo(() => {
    const q = importSearch.toLowerCase().trim();
    if (!q) return availableGames;
    return availableGames.filter((g) => g.name.toLowerCase().includes(q) || g.code.toLowerCase().includes(q));
  }, [availableGames, importSearch]);

  const importSummary = useMemo(() => {
    let complete = 0;
    let incomplete = 0;
    let unadded = 0;
    availableGames.forEach((g) => {
      const st = importedMap.get(String(g.code).trim().toLowerCase());
      if (!st) unadded++;
      else if (st.incomplete) incomplete++;
      else complete++;
    });
    return { complete, incomplete, unadded, needed: unadded + incomplete, total: availableGames.length };
  }, [availableGames, importedMap]);

  async function toggleActive(id) {
    try {
      const res = await adminRequest(`/api/admin/games/${id}/toggle-active`, { method: 'PATCH' }, { onUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        loadProducts();
      } else showToast(res.error || 'Failed to toggle status', 'error');
    } catch {
      showToast('Network error toggling game status', 'error');
    }
  }

  async function syncAllRequirements() {
    setSyncingReqs(true);
    try {
      const res = await adminRequest(
        '/api/admin/games/sync-requirements',
        { method: 'POST', body: { gameId: 'all' } },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message || 'Synced Topix requirements!', 'pink');
        loadProducts();
      } else showToast(res.error || 'Failed to sync requirements', 'error');
    } catch {
      showToast('Network error syncing Topix requirements', 'error');
    } finally {
      setSyncingReqs(false);
    }
  }

  function openCreateProduct() {
    navigate('/admin/products/new');
  }

  function openEditProduct(g) {
    navigate(`/admin/products/${encodeURIComponent(g.id)}`);
  }

  async function deleteProduct(g) {
    if (!window.confirm(`Delete "${g.name || g.id}" from your storefront?`)) return;
    try {
      const res = await adminRequest(`/api/admin/games/${g.id}`, { method: 'DELETE' }, { onUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        loadProducts();
      } else showToast(res.error || 'Failed to delete game', 'error');
    } catch {
      showToast('Network error deleting game', 'error');
    }
  }

  async function handleAddPackage(e) {
    e.preventDefault();
    if (!addPkgGame) return;
    const price = Number(newPkg.price);
    const raw = Number(newPkg.rawPrice) > 0 ? Number(newPkg.rawPrice) : price;
    const profitPercent = raw > 0 ? Number((((price - raw) / raw) * 100).toFixed(2)) : 0;
    try {
      const res = await adminRequest(
        `/api/admin/games/${addPkgGame.id}/packages`,
        {
          method: 'POST',
          body: {
            name: newPkg.name.trim(),
            denom: newPkg.denom.trim(),
            amount: Number(newPkg.amount) || 100,
            price,
            rawPrice: raw,
            basePrice: raw,
            profitPercent,
            discount: newPkg.discount.trim() || null,
          },
        },
        { onUnauthorized }
      );
      if (res.success) {
        showToast(res.message, 'pink');
        setAddPkgGame(null);
        setNewPkg({ name: '', denom: '', amount: '', rawPrice: '', price: '', discount: '' });
        loadProducts();
      } else showToast(res.error || 'Failed to add package', 'error');
    } catch {
      showToast('Error adding package', 'error');
    }
  }

  async function handleEditPackage(e) {
    e.preventDefault();
    if (!editPkgTarget) return;
    const rawPrice = Number(editPkgForm.rawPrice);
    const profitPercent = Number(editPkgForm.profitPercent);
    const price = Number(editPkgForm.price);
    try {
      const res = await adminRequest(
        `/api/admin/games/${editPkgTarget.gameId}/packages/${editPkgTarget.pkgId}`,
        {
          method: 'PUT',
          body: {
            name: editPkgForm.name.trim(),
            denom: editPkgForm.denom.trim(),
            amount: Number(editPkgForm.amount) || 100,
            rawPrice,
            basePrice: rawPrice,
            profitPercent: Number(editPkgForm.profitPercent),
            price: Number(editPkgForm.price),
            resellerPrice: Number(editPkgForm.resellerPrice || editPkgForm.price),
            discount: editPkgForm.discount.trim() || null,
          },
        },
        { onUnauthorized }
      );
      if (res.success) {
        showToast('✓ Package updated successfully!', 'pink');
        setEditPkgTarget(null);
        loadProducts();
      } else showToast(res.error || 'Failed to update package', 'error');
    } catch {
      showToast('Error updating package', 'error');
    }
  }

  async function deletePackage(gameId, pkgId) {
    if (!window.confirm(`Delete package ${pkgId}?`)) return;
    try {
      const res = await adminRequest(`/api/admin/games/${gameId}/packages/${pkgId}`, { method: 'DELETE' }, { onUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        loadProducts();
      } else showToast(res.error || 'Failed to delete package', 'error');
    } catch {
      showToast('Network error deleting package', 'error');
    }
  }

  async function openScanModal(defaultScope = 'all') {
    setScanScope(defaultScope);
    setScanModalOpen(true);
    try {
      const res = await adminRequest('/api/admin/catalog/scan-status', {}, { onUnauthorized });
      if (res?.success && res.scan) {
        setScanData(res.scan);
        if (res.scan.running) setScanningCatalog(true);
      }
    } catch {
      // Ignore initial status fetch errors
    }
  }

  const pollScanStatus = useCallback(async () => {
    try {
      const res = await adminRequest('/api/admin/catalog/scan-status', {}, { onUnauthorized });
      if (res?.success && res.scan) {
        setScanData(res.scan);
        if (!res.scan.running) setScanningCatalog(false);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [onUnauthorized]);

  useEffect(() => {
    if (!scanModalOpen || !scanningCatalog) return undefined;
    const id = setInterval(() => {
      pollScanStatus();
    }, 1000);
    return () => clearInterval(id);
  }, [scanModalOpen, scanningCatalog, pollScanStatus]);

  async function handleStartCatalogScan() {
    if (scanningCatalog || fixingCatalog) return;
    setScanningCatalog(true);
    try {
      const res = await adminRequest(
        '/api/admin/catalog/scan',
        { method: 'POST', body: { gameId: scanScope } },
        { timeoutMs: 0, onUnauthorized }
      );
      if (res?.success && res.scan) {
        setScanData(res.scan);
        const s = res.scan.summary || {};
        const issueCount = (s.changedGamesCount || 0) + (s.missingGamesCount || 0);
        showToast(
          issueCount > 0
            ? `Scan found ${issueCount} product(s) with product/denom changes.`
            : 'Scan complete — all scanned products & denoms match!',
          issueCount > 0 ? 'error' : 'pink'
        );
      } else {
        showToast(res?.error || 'Catalog scan failed', 'error');
      }
    } catch (err) {
      showToast(err?.message || 'Network error running catalog scan', 'error');
    } finally {
      setScanningCatalog(false);
    }
  }

  async function handleFixCatalog(gameIds = null) {
    if (scanningCatalog || fixingCatalog) return;
    const isSingle = Array.isArray(gameIds) && gameIds.length === 1;
    if (!isSingle && !window.confirm('Apply selected fixes to all detected product & denom issues?')) {
      return;
    }
    setFixingCatalog(true);
    setFixingGameId(isSingle ? gameIds[0] : 'all');
    try {
      const overridesPayload = {};
      Object.entries(codeOverrides).forEach(([gid, codeVal]) => {
        if (String(codeVal || '').trim()) {
          overridesPayload[gid] = { suggestedCode: String(codeVal).trim() };
        }
      });
      const res = await adminRequest(
        '/api/admin/catalog/fix',
        {
          method: 'POST',
          body: {
            gameIds: gameIds || 'all',
            options: fixOptions,
            overrides: overridesPayload,
          },
        },
        { timeoutMs: 0, onUnauthorized }
      );
      if (res?.success) {
        if (res.scan) setScanData(res.scan);
        showToast(res.message || 'Catalog fixes applied!', res.fixedGamesCount > 0 ? 'pink' : 'error');
        await loadProducts();
      } else {
        showToast(res?.error || 'Failed to apply catalog fixes', 'error');
      }
    } catch (err) {
      showToast(err?.message || 'Network error applying catalog fixes', 'error');
    } finally {
      setFixingCatalog(false);
      setFixingGameId('');
    }
  }

  // ==================== 1-CLICK TOPIX IMPORT ====================
  async function openImportModal() {
    setImportOpen(true);
    setImportSearch('');
    setImportError('');
    setImportLoading(true);
    setCardStatuses({});
    try {
      const res = await adminRequest('/api/admin/topix/available-games', {}, { timeoutMs: 45000, onUnauthorized });
      if (res.success && Array.isArray(res.games)) {
        setAvailableGames(sortAlpha(res.games));
      } else {
        setImportError(res.error || 'Failed to query Topix catalog');
      }
    } catch (err) {
      setImportError(err.name === 'AbortError' ? 'Timed out loading Topix games — retry.' : 'Network error connecting to Topix');
    } finally {
      setImportLoading(false);
    }
  }

  async function importOneWithRetry(gameObj, { maxRetries = 4, maxRateLimitRetries = 30, onRetryWait = null } = {}) {
    let rlAttempts = 0;
    let errAttempts = 0;
    while (true) {
      let waitSec = 6 * (errAttempts + 1);
      let isRateLimit = false;
      try {
        const res = await adminRequest(
          '/api/admin/topix/auto-import',
          { method: 'POST', body: { gameCode: gameObj.code, name: gameObj.name, image: gameObj.image } },
          { timeoutMs: 75000, onUnauthorized }
        );
        if (res?.success) return res;
        const msg = String(res?.error || '');
        isRateLimit = Boolean(res?.rateLimited) || /rate\s*limit|too\s*many|throttle|cooldown/i.test(msg);
        if (isRateLimit) {
          if (rlAttempts >= maxRateLimitRetries) return res || { success: false, error: 'Rate limit persisted after retries' };
          rlAttempts += 1;
          waitSec = 20;
        } else {
          const retryable = Boolean(res?.retryable) || /timed out/i.test(msg);
          if (!retryable || errAttempts >= maxRetries) return res || { success: false, error: 'Unknown import error' };
          errAttempts += 1;
        }
      } catch (err) {
        if (err.message === 'Unauthorized') throw err;
        if (errAttempts >= maxRetries) return { success: false, error: err.message || 'Network error' };
        errAttempts += 1;
      }

      const attemptNum = isRateLimit ? rlAttempts : errAttempts;
      for (let rem = waitSec; rem > 0; rem--) {
        if (bulkCancelRef.current) return { success: false, cancelled: true };
        onRetryWait?.(rem, attemptNum, isRateLimit);
        await new Promise((r) => setTimeout(r, 1000));
      }
      if (bulkCancelRef.current) return { success: false, cancelled: true };
    }
  }

  async function handleSingleAutoImport(g) {
    setCardStatuses((prev) => ({ ...prev, [g.code]: '⏳ Adding...' }));
    showToast(`Auto-importing all packs for ${g.name}...`, 'pink');
    try {
      const res = await importOneWithRetry(g, {
        maxRetries: 2,
        maxRateLimitRetries: 30,
        onRetryWait: (w) => {
          setCardStatuses((prev) => ({ ...prev, [g.code]: `⏳ Rate limit ${w}s` }));
        },
      });
      if (res.success) {
        showToast(`✓ ${res.message}`, 'pink');
        setCardStatuses((prev) => ({ ...prev, [g.code]: `✓ Added (${res.packagesCount || 0} packs)` }));
        await loadProducts();
      } else {
        showToast(res.error || 'Auto-import failed', 'error');
        setCardStatuses((prev) => ({ ...prev, [g.code]: '⚠️ Failed' }));
      }
    } catch {
      setCardStatuses((prev) => ({ ...prev, [g.code]: '⚠️ Failed' }));
    }
  }

  async function handleReviewImport(g) {
    showToast(`Loading packs & requirements for ${g.name}...`, 'pink');
    setImportOpen(false);
    let denoms = {};
    let meta = null;
    try {
      const [catRes, reqRes] = await Promise.all([
        adminRequest(`/api/admin/topix/catalog/${g.code}`, {}, { timeoutMs: 45000, onUnauthorized }),
        adminRequest(`/api/admin/topix/requirements/${g.code}`, {}, { timeoutMs: 35000, onUnauthorized }).catch(() => null),
      ]);
      if (catRes?.success && catRes.denominations) denoms = catRes.denominations;
      if (reqRes?.success && reqRes.requirements) meta = reqRes.requirements;
    } catch {
      // Fall back to editable blank rows
    }

    const curr = getGameCurrencyInfo(g.code, g.name);
    const margin = 15;
    const keys = Object.keys(denoms);
    setImportOpen(false);
    navigate('/admin/products/new', {
      state: {
        prefill: {
          reqMeta: meta,
          prodForm: {
            id: g.code.toLowerCase().replace(/[^a-z0-9]/g, ''),
            name: g.name,
            category: 'Games',
            isTrending: false,
            apiProvider: 'topix',
            smileRegion: 'br',
            publisher: 'Official Publisher',
            type: meta?.flowType || (meta?.requiresZone ? 'Player ID + Zone ID' : 'Player ID Top-Up'),
            topixGameCode: g.code,
            currencyName: `${curr.name} ${curr.icon}`,
            badge: 'Popular',
            requiresZone: Boolean(meta?.requiresZone),
            image: g.image || FALLBACK_IMG,
            coverArt: g.image || FALLBACK_IMG,
          },
          pkgRows:
            keys.length > 0
              ? keys.map((k) => {
                  const raw = Number(denoms[k]) || 1;
                  const retail = calcFloorCentUsdt(raw, margin);
                  const numMatch = String(k).match(/(\d+)/);
                  return {
                    name: /[a-zA-Z]/.test(k) ? k : `${k} ${curr.name} ${curr.icon}`,
                    denom: k,
                    amount: numMatch ? parseInt(numMatch[1], 10) : 1,
                    rawPrice: raw,
                    price: retail,
                    profitPercent: margin,
                  };
                })
              : [{ name: `100 ${curr.name} ${curr.icon}`, denom: '100', amount: 100, rawPrice: 1, price: 1.25, profitPercent: 25 }],
        },
      },
    });
  }

  async function handleBulkImport() {
    if (bulkRunning || availableGames.length === 0) return;
    const queue = skipComplete
      ? availableGames.filter((g) => {
          const st = importedMap.get(String(g.code).trim().toLowerCase());
          return !st || st.incomplete;
        })
      : availableGames;
    if (queue.length === 0) return showToast('All Topix products already have full packs!', 'pink');
    if (
      !window.confirm(
        `Import / fix ${queue.length} Topix products sequentially (A–Z)? Pauses ~2.2s between products and waits out Topix rate-limit cooldowns automatically.`
      )
    ) {
      return;
    }

    setBulkRunning(true);
    bulkCancelRef.current = false;
    setBulkProgress({ active: true, pct: 0, status: 'Starting sequential import...', stats: '' });

    let added = 0;
    let failed = 0;
    try {
      for (let i = 0; i < queue.length; i++) {
        if (bulkCancelRef.current) break;
        const item = queue[i];
        setCardStatuses((prev) => ({ ...prev, [item.code]: '⏳ Importing...' }));
        setBulkProgress({
          active: true,
          pct: Math.round((i / queue.length) * 100),
          status: `(${i + 1}/${queue.length}) Adding ${item.name} (${item.code})...`,
          stats: `Added: ${added} • Failed: ${failed}`,
        });

        const res = await importOneWithRetry(item, {
          maxRetries: 4,
          maxRateLimitRetries: 30,
          onRetryWait: (w, att, isRl) => {
            setCardStatuses((prev) => ({ ...prev, [item.code]: `⏳ Retry ${w}s` }));
            setBulkProgress((p) => ({
              ...p,
              status: isRl
                ? `(${i + 1}/${queue.length}) Rate limit on ${item.name} — retrying in ${w}s (attempt ${att})...`
                : `(${i + 1}/${queue.length}) Error on ${item.name} — retrying in ${w}s (attempt ${att})...`,
            }));
          },
        });

        if (res?.success) {
          added++;
          setCardStatuses((prev) => ({ ...prev, [item.code]: `✓ Added (${res.packagesCount || 0} packs)` }));
        } else {
          failed++;
          setCardStatuses((prev) => ({ ...prev, [item.code]: '⚠️ Failed' }));
        }

        const pct = Math.round(((i + 1) / queue.length) * 100);
        setBulkProgress((p) => ({ ...p, pct, stats: `Added: ${added} • Failed: ${failed} (${pct}%)` }));
        if (i < queue.length - 1 && !bulkCancelRef.current) {
          await new Promise((r) => setTimeout(r, 2200));
        }
      }
    } finally {
      setBulkRunning(false);
      setBulkProgress((p) => ({
        ...p,
        status: bulkCancelRef.current
          ? `Stopped cleanly — ${added} added, ${failed} failed.`
          : `✅ Completed! Added ${added} products (${failed} failed).`,
      }));
      await loadProducts();
      showToast(`Import finished: ${added} added${failed ? `, ${failed} failed` : ''}`, failed ? 'error' : 'pink');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="admin-card">
        <div className="admin-card-head">
          <h3>🎮 Products &amp; Catalog ({filteredProducts.length})</h3>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="subpage-input"
              style={{ width: 210, padding: '0.48rem 0.75rem', fontSize: '0.82rem' }}
              placeholder="Filter products..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="button" className="neu-btn" disabled={syncingReqs} onClick={syncAllRequirements}>
              {syncingReqs ? '⏳ Syncing Fields...' : '🧩 Sync Topix Fields'}
            </button>
            <button type="button" className="neu-btn" onClick={() => openScanModal('all')}>
              🔍 Scan &amp; Fix Changes
            </button>
            <button type="button" className="neu-btn" onClick={() => onOpenPriceSync('all')}>
              🔄 Price Sync
            </button>
            <button type="button" className="neu-btn primary-btn" onClick={openImportModal}>
              1-Click Import from Topix
            </button>
            <button type="button" className="neu-btn pink-btn" onClick={openCreateProduct}>
              ➕ Add New Product
            </button>
          </div>
        </div>

        {/* Storefront Category Manager Strip */}
        <div
          style={{
            marginBottom: '1rem',
            padding: '0.8rem 0.95rem',
            borderRadius: 12,
            background: 'rgba(20,66,52,0.04)',
            border: '1px solid rgba(20,66,52,0.12)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: '0.8rem' }}>
            <strong style={{ color: 'var(--forest-green)' }}>Sections:</strong>
            <span className="status-badge" style={{ background: 'rgba(255,26,117,0.14)', color: 'var(--hot-pink)' }}>
              Trending (Top Section)
            </span>
            <span className="status-badge">Games (Default)</span>
            {customCategories.map((cat) => (
              <span
                key={cat}
                className="action-btn-sm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
              >
                {cat}
                <button
                  type="button"
                  title={`Delete ${cat}`}
                  style={{ border: 0, background: 'transparent', color: '#DC2626', cursor: 'pointer', fontWeight: 800 }}
                  onClick={() => handleDeleteCategory(cat)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <form onSubmit={handleCreateCategory} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="text"
              className="subpage-input"
              style={{ width: 175, padding: '0.38rem 0.65rem', fontSize: '0.8rem' }}
              placeholder="New category (e.g. Vouchers)"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
            />
            <button type="submit" className="neu-btn pink-btn" style={{ padding: '0.4rem 0.85rem', fontSize: '0.78rem' }}>
              + Add Category
            </button>
          </form>
        </div>

        {loading ? (
          <AdminCardsSkeleton count={6} />
        ) : filteredProducts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
            No products found. Click &quot;➕ Add New Product&quot; or &quot;1-Click Import from Topix&quot;.
          </div>
        ) : (
          <div className="admin-products-grid">
            {filteredProducts.map((g) => {
              const pkgs = g.packages || [];
              return (
                <div key={g.id} className="product-admin-card" style={{ opacity: g.isActive !== false ? 1 : 0.65 }}>
                  <div className="product-card-top">
                    <img
                      src={g.image || FALLBACK_IMG}
                      alt={g.name}
                      className="product-card-thumb"
                      onError={(e) => {
                        e.currentTarget.src = FALLBACK_IMG;
                      }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                        <h4 style={{ color: 'var(--forest-green)', fontSize: '1rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {g.name}
                        </h4>
                        <label className="switch-toggle">
                          <input type="checkbox" checked={g.isActive !== false} onChange={() => toggleActive(g.id)} />
                          <span className="switch-slider" />
                        </label>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {g.publisher || 'Official'} • <code className="mono">{g.id}</code>
                      </div>
                      <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        {g.topixGameCode ? (
                          <span className="wholesale-tag">API: {g.apiProvider || 'topix'} ({g.topixGameCode})</span>
                        ) : (
                          <span className="action-btn-sm">📦 Manual</span>
                        )}
                        <span className="action-btn-sm">{g.isVoucher ? '🎟️ Voucher' : g.requiresZone ? '🧩 ID + Zone' : '🆔 User ID'}</span>
                      </div>
                      <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="action-btn-sm"
                          style={
                            g.isTrending
                              ? { background: '#FF1A75', color: '#fff', borderColor: '#FF1A75', fontWeight: 700 }
                              : { fontWeight: 600 }
                          }
                          onClick={() => toggleTrending(g)}
                        >
                          {g.isTrending ? '★ Trending' : '☆ Flag Trending'}
                        </button>
                        <select
                          className="action-btn-sm"
                          value={resolveProductCategory(g.category)}
                          onChange={(e) => changeProductCategory(g, e.target.value)}
                          title="Assign Storefront Category"
                        >
                          <option value="Games">Category: Games</option>
                          {customCategories.map((cat) => (
                            <option key={cat} value={cat}>
                              Category: {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 700, color: 'var(--forest-green)' }}>
                    <span>{pkgs.length} Packages</span>
                    <span>From {Number(g.startingPrice || 0.99).toFixed(2)} USDT</span>
                  </div>

                  <div className="packages-container-admin">
                    {pkgs.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '0.8rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        No packages yet. Click &quot;➕ Pack&quot;.
                      </div>
                    ) : (
                      <table className="admin-packs-table">
                        <thead>
                          <tr>
                            <th>Pack</th>
                            <th>Raw</th>
                            <th>Customer</th>
                            <th>Reseller</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {pkgs.map((p) => {
                            const raw = p.rawPrice ?? p.basePrice;
                            return (
                              <tr key={p.id}>
                                <td>
                                  <strong>{p.name}</strong>
                                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>Key: {p.denom || '-'}</div>
                                </td>
                                <td className="mono" style={{ color: '#059669' }}>{raw ? Number(raw).toFixed(4) : '--'}</td>
                                <td><strong>{Number(p.price).toFixed(2)}</strong></td>
                                <td style={{ color: '#0F766E', fontWeight: 700 }}>
                                  {Number(p.resellerPrice || p.price).toFixed(2)}
                                </td>
                                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                  <button
                                    type="button"
                                    className="action-btn-sm"
                                    style={{ padding: '2px 6px', marginRight: 4 }}
                                    onClick={() => {
                                      setEditPkgTarget({ gameId: g.id, gameName: g.name, pkgId: p.id });
                                      setEditPkgForm({
                                        name: p.name,
                                        denom: String(p.denom || p.amount || ''),
                                        amount: String(p.amount || ''),
                                        rawPrice: String(p.rawPrice ?? p.basePrice ?? p.price),
                                        profitPercent: String(p.profitPercent ?? 1.5),
                                        price: String(p.price),
                                        resellerPrice: String(p.resellerPrice ?? p.price),
                                        discount: p.discount || '',
                                      });
                                    }}
                                  >
                                    ✏️
                                  </button>
                                  <button
                                    type="button"
                                    className="action-btn-sm"
                                    style={{ padding: '2px 6px', color: '#DC2626' }}
                                    onClick={() => deletePackage(g.id, p.id)}
                                  >
                                    &times;
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
                    <button type="button" className="action-btn-sm" style={{ flex: 1 }} onClick={() => setAddPkgGame(g)}>
                      ➕ Pack
                    </button>
                    <button type="button" className="action-btn-sm" style={{ color: '#059669' }} onClick={() => onOpenPriceSync(g.id)}>
                      🔄 Price Sync
                    </button>
                    <button type="button" className="action-btn-sm" onClick={() => openEditProduct(g)}>
                      ✏️
                    </button>
                    <button type="button" className="action-btn-sm" style={{ color: '#DC2626' }} onClick={() => deleteProduct(g)}>
                      🗑️
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Package Modal */}
      {addPkgGame && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setAddPkgGame(null)}>
          <div className="modal-card neu-convex auth-modal-card">
            <button type="button" className="modal-close-btn" onClick={() => setAddPkgGame(null)}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.85rem' }}>➕ Add Package • {addPkgGame.name}</h3>
            <form className="subpage-form" onSubmit={handleAddPackage}>
              <input className="subpage-input" placeholder="Package Name (e.g. 100 Diamonds)" value={newPkg.name} onChange={(e) => setNewPkg({ ...newPkg, name: e.target.value })} required />
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="subpage-input" placeholder="Denom Key" value={newPkg.denom} onChange={(e) => setNewPkg({ ...newPkg, denom: e.target.value })} required />
                <input type="number" className="subpage-input" placeholder="Amount" value={newPkg.amount} onChange={(e) => setNewPkg({ ...newPkg, amount: e.target.value })} required />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input type="number" step="0.0001" className="subpage-input" placeholder="Raw Price" value={newPkg.rawPrice} onChange={(e) => setNewPkg({ ...newPkg, rawPrice: e.target.value })} />
                <input type="number" step="0.01" className="subpage-input" placeholder="Retail Price" value={newPkg.price} onChange={(e) => setNewPkg({ ...newPkg, price: e.target.value })} required />
              </div>
              <input className="subpage-input" placeholder="Badge / Discount (optional)" value={newPkg.discount} onChange={(e) => setNewPkg({ ...newPkg, discount: e.target.value })} />
              <button type="submit" className="neu-btn pink-btn full-width">Add Package</button>
            </form>
          </div>
        </div>
      )}

      {/* Edit Package Modal */}
      {editPkgTarget && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setEditPkgTarget(null)}>
          <div className="modal-card neu-convex auth-modal-card">
            <button type="button" className="modal-close-btn" onClick={() => setEditPkgTarget(null)}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.85rem' }}>✏️ Edit Package • {editPkgTarget.gameName}</h3>
            <form className="subpage-form" onSubmit={handleEditPackage}>
              <input className="subpage-input" placeholder="Package Name" value={editPkgForm.name} onChange={(e) => setEditPkgForm({ ...editPkgForm, name: e.target.value })} required />
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="subpage-input" placeholder="Denom Key" value={editPkgForm.denom} onChange={(e) => setEditPkgForm({ ...editPkgForm, denom: e.target.value })} required />
                <input type="number" className="subpage-input" placeholder="Amount" value={editPkgForm.amount} onChange={(e) => setEditPkgForm({ ...editPkgForm, amount: e.target.value })} required />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="number"
                  step="any"
                  className="subpage-input"
                  placeholder="Raw Rate"
                  value={editPkgForm.rawPrice}
                  onChange={(e) => {
                    const r = Number(e.target.value);
                    const pct = Number(editPkgForm.profitPercent);
                    setEditPkgForm({
                      ...editPkgForm,
                      rawPrice: e.target.value,
                      ...(Number.isFinite(r) && r > 0 && Number.isFinite(pct)
                        ? { price: String(calcFloorCentUsdt(r, pct)) }
                        : {}),
                    });
                  }}
                />
                <input
                  type="number"
                  step="any"
                  className="subpage-input"
                  placeholder="Profit %"
                  value={editPkgForm.profitPercent}
                  onChange={(e) => {
                    const r = Number(editPkgForm.rawPrice);
                    const pct = Number(e.target.value);
                    setEditPkgForm({
                      ...editPkgForm,
                      profitPercent: e.target.value,
                      ...(Number.isFinite(r) && r > 0 && Number.isFinite(pct)
                        ? { price: String(calcFloorCentUsdt(r, pct)) }
                        : {}),
                    });
                  }}
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '0.75rem' }}>Customer Price (USDT)</label>
                  <input type="number" step="0.01" className="subpage-input" placeholder="Customer Price" value={editPkgForm.price} onChange={(e) => setEditPkgForm({ ...editPkgForm, price: e.target.value })} required />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ fontSize: '0.75rem' }}>Reseller Price (USDT)</label>
                  <input type="number" step="0.01" className="subpage-input" placeholder="Reseller Price" value={editPkgForm.resellerPrice} onChange={(e) => setEditPkgForm({ ...editPkgForm, resellerPrice: e.target.value })} required />
                </div>
              </div>
              <input className="subpage-input" placeholder="Badge / Discount (optional)" value={editPkgForm.discount} onChange={(e) => setEditPkgForm({ ...editPkgForm, discount: e.target.value })} />
              <button type="submit" className="neu-btn pink-btn full-width">Update Package</button>
            </form>
          </div>
        </div>
      )}

      {/* 1-Click Topix Import Modal */}
      {importOpen && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !bulkRunning) setImportOpen(false);
          }}
        >
          <div className="modal-card neu-convex" style={{ maxWidth: 920, padding: '1.5rem' }}>
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => {
                if (bulkRunning) {
                  if (!window.confirm('Sequential import is running. Stop and close?')) return;
                  bulkCancelRef.current = true;
                }
                setImportOpen(false);
              }}
            >
              ✕
            </button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.25rem' }}>1-Click Import from Topix</h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.85rem' }}>
              {importSummary.total > 0
                ? `Showing ${filteredTopixGames.length} of ${importSummary.total} games (A–Z) • ${importSummary.complete} complete, ${importSummary.incomplete} 1-pack fallback, ${importSummary.unadded} not added`
                : 'Browse all live games enabled on your Topix Reseller account (A–Z)'}
            </p>

            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.85rem' }}>
              <input
                type="text"
                className="subpage-input"
                style={{ flex: 1, minWidth: 200 }}
                placeholder="Search Topix games..."
                value={importSearch}
                onChange={(e) => setImportSearch(e.target.value)}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  disabled={bulkRunning}
                  checked={skipComplete}
                  onChange={(e) => setSkipComplete(e.target.checked)}
                />
                Skip complete (fix 1-pack)
              </label>
              <button
                type="button"
                className="neu-btn pink-btn"
                disabled={bulkRunning || importSummary.total === 0 || (skipComplete && importSummary.needed === 0)}
                onClick={handleBulkImport}
              >
                {bulkRunning
                  ? '⏳ Importing One-by-One...'
                  : skipComplete
                  ? importSummary.needed > 0
                    ? `Import Missing / Fix 1-Pack (${importSummary.needed})`
                    : '✓ All Products Complete'
                  : `Re-Import All (${importSummary.total})`}
              </button>
              {bulkRunning && (
                <button
                  type="button"
                  className="neu-btn"
                  style={{ color: '#DC2626' }}
                  onClick={() => {
                    bulkCancelRef.current = true;
                  }}
                >
                  ⏹ Stop
                </button>
              )}
            </div>

            {bulkProgress.active && (
              <div style={{ padding: '0.75rem', borderRadius: 10, background: 'var(--butter-cream-surface)', marginBottom: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 700, marginBottom: 6 }}>
                  <span>{bulkProgress.status}</span>
                  <span>{bulkProgress.stats}</span>
                </div>
                <div style={{ height: 8, background: 'rgba(20,66,52,0.12)', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${bulkProgress.pct}%`, background: 'var(--hot-pink)', transition: 'width 0.3s ease' }} />
                </div>
              </div>
            )}

            {importLoading ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                Fetching all live games from Topix API...
              </div>
            ) : importError ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: '#DC2626' }}>{importError}</div>
            ) : (
              <div className="topix-import-grid">
                {filteredTopixGames.map((g) => {
                  const st = importedMap.get(String(g.code).trim().toLowerCase());
                  const liveStatus = cardStatuses[g.code];
                  const badgeText =
                    liveStatus ||
                    (st?.incomplete ? '⚠️ 1-pack fallback' : st ? `✓ Added (${st.count} packs)` : '');
                  const badgeColor =
                    badgeText.startsWith('⚠️')
                      ? '#D97706'
                      : badgeText.startsWith('✓')
                      ? '#059669'
                      : 'var(--text-muted)';
                  return (
                    <div
                      key={g.code}
                      style={{
                        background: 'var(--butter-cream-surface)',
                        border: '1px solid rgba(20,66,52,0.1)',
                        borderRadius: 12,
                        padding: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <img
                          src={g.image || FALLBACK_IMG}
                          alt={g.name}
                          loading="lazy"
                          style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'cover' }}
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_IMG;
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong style={{ fontSize: '0.82rem', color: 'var(--forest-green)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {g.name}
                          </strong>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <code className="mono" style={{ fontSize: '0.68rem', color: 'var(--hot-pink)' }}>{g.code}</code>
                            {badgeText && <span style={{ fontSize: '0.66rem', fontWeight: 700, color: badgeColor }}>{badgeText}</span>}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="neu-btn primary-btn"
                          style={{ flex: 1, padding: '6px 8px', fontSize: '0.74rem' }}
                          disabled={bulkRunning}
                          onClick={() => handleSingleAutoImport(g)}
                        >
                          {st?.incomplete ? '🔧 Fix Missing' : st ? '🔄 Re-Import' : 'Auto-Import'}
                        </button>
                        <button
                          type="button"
                          className="action-btn-sm"
                          disabled={bulkRunning}
                          onClick={() => handleReviewImport(g)}
                        >
                          ✏️ Review
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Scan & Fix Product / Denom Changes Modal */}
      {scanModalOpen && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !scanningCatalog && !fixingCatalog) setScanModalOpen(false);
          }}
        >
          <div className="modal-card neu-convex" style={{ maxWidth: 960, padding: '1.35rem', maxHeight: '90vh', overflowY: 'auto' }}>
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => !scanningCatalog && !fixingCatalog && setScanModalOpen(false)}
            >
              ✕
            </button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.3rem' }}>
              🔍 Scan &amp; Fix Product &amp; Denom Changes
            </h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.85rem' }}>
              Compares your local catalog against live Topix &amp; Smile.One APIs (added/removed denoms, changed denom keys, price/coin rate changes, or moved/deleted games) and repairs them safely.
            </p>

            {/* Controls bar */}
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.8rem' }}>
              <select
                className="subpage-select"
                style={{ minWidth: 210, flex: 1, padding: '0.45rem 0.7rem' }}
                value={scanScope}
                disabled={scanningCatalog || fixingCatalog}
                onChange={(e) => setScanScope(e.target.value)}
              >
                <option value="all">🌐 All Products ({products.length})</option>
                {products.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.topixGameCode || g.id})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="neu-btn primary-btn"
                disabled={scanningCatalog || fixingCatalog}
                onClick={handleStartCatalogScan}
              >
                {scanningCatalog ? '⏳ Scanning Catalog...' : '🔍 Start Scan'}
              </button>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={scanFilterIssuesOnly}
                  onChange={(e) => setScanFilterIssuesOnly(e.target.checked)}
                />
                Show Changes/Issues Only
              </label>
            </div>

            {/* Live Progress Bar */}
            {(scanningCatalog || scanData?.running || (scanData?.totalGames || 0) > 0) && (
              <div
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: 10,
                  marginBottom: '0.8rem',
                  background: 'rgba(20, 66, 52, 0.05)',
                  border: '1px solid rgba(20, 66, 52, 0.12)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 4, gap: 8, flexWrap: 'wrap' }}>
                  <span>
                    {scanData?.running ? (
                      <>
                        <strong>Scanning:</strong>{' '}
                        <span style={{ color: 'var(--forest-green)', fontWeight: 700 }}>
                          {scanData.currentGameName || scanData.currentGameCode || 'Initializing...'}
                        </span>{' '}
                        {scanData.waitNote ? <span style={{ color: 'var(--text-muted)' }}>— {scanData.waitNote}</span> : null}
                      </>
                    ) : (
                      <span>{scanData?.waitNote || 'Ready'}</span>
                    )}
                  </span>
                  <strong style={{ color: 'var(--forest-green)' }}>
                    {scanData?.completedGames || 0}/{scanData?.totalGames || 0} ({scanData?.percent || 0}%)
                  </strong>
                </div>
                <div style={{ height: 7, background: 'rgba(20, 66, 52, 0.12)', borderRadius: 999, overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.min(100, Math.max(0, Number(scanData?.percent) || 0))}%`,
                      background: scanData?.running ? 'linear-gradient(90deg, #059669, #EC4899)' : '#059669',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Fix Options + Summary */}
            {scanData?.summary && (
              <>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.7rem', fontSize: '0.74rem' }}>
                  <span className="admin-pill">Scanned: {scanData.summary.totalScanned}</span>
                  <span className="admin-pill" style={{ color: '#065F46' }}>✓ Healthy: {scanData.summary.healthyCount}</span>
                  <span className="admin-pill" style={{ color: '#92400E' }}>
                    Denom/Rate Changes: {scanData.summary.changedGamesCount} (+{scanData.summary.totalAddedDenoms} / -{scanData.summary.totalRemovedDenoms})
                  </span>
                  <span className="admin-pill" style={{ color: '#991B1B' }}>Missing/Moved: {scanData.summary.missingGamesCount}</span>
                  {scanData.summary.fixedCount > 0 && (
                    <span className="admin-pill" style={{ color: '#059669' }}>🔧 Fixed: {scanData.summary.fixedCount}</span>
                  )}
                </div>

                <div
                  style={{
                    display: 'flex',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                    padding: '0.6rem 0.75rem',
                    borderRadius: 10,
                    background: 'var(--butter-cream-surface)',
                    border: '1px solid rgba(20, 66, 52, 0.1)',
                    marginBottom: '0.8rem',
                    fontSize: '0.76rem',
                    alignItems: 'center',
                  }}
                >
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={fixOptions.addNewDenoms}
                      onChange={(e) => setFixOptions((o) => ({ ...o, addNewDenoms: e.target.checked }))}
                    />
                    Add new denoms
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={fixOptions.removeMissingDenoms}
                      onChange={(e) => setFixOptions((o) => ({ ...o, removeMissingDenoms: e.target.checked }))}
                    />
                    Remove discontinued denoms
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={fixOptions.fixDenomKeys}
                      onChange={(e) => setFixOptions((o) => ({ ...o, fixDenomKeys: e.target.checked }))}
                    />
                    Fix denom keys &amp; rates
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={fixOptions.remapMovedGames}
                      onChange={(e) => setFixOptions((o) => ({ ...o, remapMovedGames: e.target.checked }))}
                    />
                    Remap moved codes
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={fixOptions.deactivateMissingGames}
                      onChange={(e) => setFixOptions((o) => ({ ...o, deactivateMissingGames: e.target.checked }))}
                    />
                    Deactivate missing games
                  </label>

                  {(() => {
                    const fixableCount = (scanData.items || []).filter(
                      (x) => x.status === 'changes_found' || x.status === 'game_missing'
                    ).length;
                    return fixableCount > 0 ? (
                      <button
                        type="button"
                        className="neu-btn pink-btn"
                        style={{ marginLeft: 'auto', padding: '0.42rem 0.9rem', fontSize: '0.78rem' }}
                        disabled={scanningCatalog || fixingCatalog}
                        onClick={() => handleFixCatalog(null)}
                      >
                        {fixingCatalog && fixingGameId === 'all' ? '⏳ Fixing All...' : `✨ Fix All Issues (${fixableCount})`}
                      </button>
                    ) : null;
                  })()}
                </div>
              </>
            )}

            {/* Scan Results Table */}
            {(() => {
              const allItems = scanData?.items || [];
              const visibleItems = scanFilterIssuesOnly
                ? allItems.filter((x) => x.status !== 'ok')
                : allItems;

              if (allItems.length === 0) {
                return (
                  <div style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                    {scanningCatalog ? 'Scanning products & denominations...' : 'Click "🔍 Start Scan" to detect product or denomination changes.'}
                  </div>
                );
              }
              if (visibleItems.length === 0) {
                return (
                  <div style={{ textAlign: 'center', padding: '1.5rem', color: '#065F46', fontWeight: 700, fontSize: '0.86rem' }}>
                    ✅ Everything is clean — all {allItems.length} scanned products and denoms match live upstream APIs!
                  </div>
                );
              }

              return (
                <div className="admin-table-wrap">
                  <table className="admin-table" style={{ fontSize: '0.76rem' }}>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Code</th>
                        <th>Status</th>
                        <th>Detected Product / Denom Changes</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleItems.map((it) => {
                        const isFixingThis = fixingCatalog && (fixingGameId === it.gameId || fixingGameId === 'all');
                        const badgeBg =
                          it.status === 'fixed' || it.status === 'ok'
                            ? 'rgba(5, 150, 105, 0.12)'
                            : it.status === 'changes_found'
                            ? 'rgba(217, 119, 6, 0.16)'
                            : 'rgba(220, 38, 38, 0.14)';
                        const badgeCol =
                          it.status === 'fixed' || it.status === 'ok'
                            ? '#065F46'
                            : it.status === 'changes_found'
                            ? '#92400E'
                            : '#991B1B';
                        const badgeLabel =
                          it.status === 'ok'
                            ? 'OK'
                            : it.status === 'fixed'
                            ? 'FIXED'
                            : it.status === 'changes_found'
                            ? 'CHANGES'
                            : it.status === 'game_missing'
                            ? 'NOT FOUND'
                            : 'ERROR';

                        return (
                          <tr key={it.gameId}>
                            <td>
                              <strong style={{ color: 'var(--forest-green)' }}>{it.gameName}</strong>
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                                {it.provider} • {it.isActive ? 'Active' : 'Hidden'}
                              </div>
                            </td>
                            <td>
                              <code className="mono">{it.code}</code>
                            </td>
                            <td>
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '0.14rem 0.45rem',
                                  borderRadius: 6,
                                  fontSize: '0.68rem',
                                  fontWeight: 800,
                                  background: badgeBg,
                                  color: badgeCol,
                                }}
                              >
                                {badgeLabel}
                              </span>
                            </td>
                            <td style={{ maxWidth: 380 }}>
                              <div style={{ color: badgeCol, fontWeight: it.status === 'ok' ? 400 : 600 }}>{it.message}</div>
                              {(it.addedDenoms || []).length > 0 && (
                                <div style={{ fontSize: '0.7rem', color: '#065F46', marginTop: 2 }}>
                                  + Added: {it.addedDenoms.slice(0, 6).map((d) => d.denom).join(', ')}
                                  {it.addedDenoms.length > 6 ? ` (+${it.addedDenoms.length - 6} more)` : ''}
                                </div>
                              )}
                              {(it.removedDenoms || []).length > 0 && (
                                <div style={{ fontSize: '0.7rem', color: '#991B1B', marginTop: 2 }}>
                                  - Removed: {it.removedDenoms.slice(0, 6).map((d) => d.denom || d.name).join(', ')}
                                  {it.removedDenoms.length > 6 ? ` (+${it.removedDenoms.length - 6} more)` : ''}
                                </div>
                              )}
                              {(it.denomDrifts || []).length > 0 && (
                                <div style={{ fontSize: '0.7rem', color: '#92400E', marginTop: 2 }}>
                                  ~ Key Fix: {it.denomDrifts.slice(0, 4).map((d) => `${d.oldDenom} → ${d.newDenom}`).join(', ')}
                                </div>
                              )}
                              {it.status === 'game_missing' && (
                                <div style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                  <input
                                    type="text"
                                    className="subpage-input"
                                    style={{ width: 170, padding: '0.24rem 0.45rem', fontSize: '0.72rem' }}
                                    placeholder={it.suggestedCode || 'Enter new Topix code'}
                                    value={codeOverrides[it.gameId] ?? (it.suggestedCode || '')}
                                    onChange={(e) => setCodeOverrides((prev) => ({ ...prev, [it.gameId]: e.target.value }))}
                                  />
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                {(it.status === 'changes_found' || it.status === 'game_missing') && (
                                  <button
                                    type="button"
                                    className="action-btn-sm"
                                    style={{ fontWeight: 700, color: 'var(--forest-green)' }}
                                    disabled={scanningCatalog || fixingCatalog}
                                    onClick={() => handleFixCatalog([it.gameId])}
                                  >
                                    {isFixingThis ? '⏳' : '🔧 Fix'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="action-btn-sm"
                                  onClick={() => {
                                    setScanModalOpen(false);
                                    navigate(`/admin/products/${encodeURIComponent(it.gameId)}`);
                                  }}
                                >
                                  ✏️ Edit
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
