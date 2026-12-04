import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';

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

  const [products, setProducts] = useState([]);
  const [customCategories, setCustomCategories] = useState([]);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncingReqs, setSyncingReqs] = useState(false);

  // Add/Edit Product Modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editMode, setEditMode] = useState('create');
  const [originalId, setOriginalId] = useState('');
  const [prodForm, setProdForm] = useState({
    id: '',
    name: '',
    category: 'Games',
    isTrending: false,
    apiProvider: 'topix',
    smileRegion: 'br',
    publisher: 'Official Publisher',
    type: 'Player ID Top-Up',
    topixGameCode: '',
    currencyName: 'Diamonds 💎',
    badge: 'Popular',
    requiresZone: false,
    image: '',
    coverArt: '',
  });
  const [pkgRows, setPkgRows] = useState([]);
  const [reqMeta, setReqMeta] = useState(null);
  const [smileFetchStatus, setSmileFetchStatus] = useState(null);
  const [fetchingSmilePacks, setFetchingSmilePacks] = useState(false);

  // Add Package Modal
  const [addPkgGame, setAddPkgGame] = useState(null);
  const [newPkg, setNewPkg] = useState({ name: '', denom: '', amount: '', rawPrice: '', price: '', discount: '' });

  // Edit Package Modal
  const [editPkgTarget, setEditPkgTarget] = useState(null);
  const [editPkgForm, setEditPkgForm] = useState({
    name: '',
    denom: '',
    amount: '',
    rawPrice: '',
    profitPercent: '15',
    price: '',
    discount: '',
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
    setEditMode('create');
    setOriginalId('');
    setReqMeta(null);
    setSmileFetchStatus(null);
    setProdForm({
      id: '',
      name: '',
      category: 'Games',
      isTrending: false,
      apiProvider: 'topix',
      smileRegion: 'br',
      publisher: 'Official Publisher',
      type: 'Player ID Top-Up',
      topixGameCode: '',
      currencyName: 'Diamonds 💎',
      badge: 'Popular',
      requiresZone: false,
      image: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=600&q=80',
      coverArt: 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80',
    });
    setPkgRows([
      { name: 'Small Pack', denom: '100', amount: 100, rawPrice: 0.99, price: 0.99, profitPercent: 0 },
      { name: 'Medium Pack', denom: '300', amount: 300, rawPrice: 2.75, price: 2.75, profitPercent: 0 },
    ]);
    setProductModalOpen(true);
  }

  function openEditProduct(g) {
    setEditMode('edit');
    setOriginalId(g.id);
    setSmileFetchStatus(null);
    setReqMeta({
      topixCode: g.topixGameCode || g.id,
      isVoucher: Boolean(g.isVoucher),
      requiresZone: Boolean(g.requiresZone),
      requiresCharname: Boolean(g.requiresCharname),
      requiredFields: g.requiredFields || [],
      inputSchema: g.inputSchema || [],
      fieldNotes: g.fieldNotes || '',
    });
    setProdForm({
      id: g.id,
      name: g.name,
      category: resolveProductCategory(g.category),
      isTrending: Boolean(g.isTrending),
      apiProvider: g.apiProvider || 'topix',
      smileRegion: g.smileRegion || 'br',
      publisher: g.publisher || '',
      type: g.type || 'Player ID Top-Up',
      topixGameCode: g.topixGameCode || '',
      currencyName: g.currencyName || 'Diamonds 💎',
      badge: g.badge || 'Popular',
      requiresZone: Boolean(g.requiresZone),
      image: g.image || '',
      coverArt: g.coverArt || '',
    });
    setPkgRows(
      (g.packages || []).map((p) => ({
        id: p.id,
        name: p.name,
        denom: p.denom || p.amount,
        amount: p.amount,
        rawPrice: p.rawPrice ?? p.basePrice ?? p.price,
        price: p.price,
        profitPercent: p.profitPercent ?? 0,
        discount: p.discount || null,
      }))
    );
    setProductModalOpen(true);
  }

  async function fetchRequirements(code, silent = false) {
    const clean = String(code || '').trim();
    if (!clean) return null;
    try {
      const res = await adminRequest(`/api/admin/topix/requirements/${encodeURIComponent(clean)}`, {}, { onUnauthorized });
      if (res.success && res.requirements) {
        setReqMeta(res.requirements);
        setProdForm((prev) => ({
          ...prev,
          type: res.requirements.flowType || prev.type,
          requiresZone: Boolean(res.requirements.requiresZone),
        }));
        if (!silent) showToast(`Fetched Topix requirements for ${clean}!`, 'pink');
        return res.requirements;
      } else if (!silent) {
        showToast(res.error || `Could not fetch fields for "${clean}"`, 'error');
      }
    } catch {
      if (!silent) showToast('Failed to fetch Topix requirements', 'error');
    }
    return null;
  }

  async function fetchSmileOnePackages(code, region) {
    const clean = String(code || '').trim();
    const targetRegion = region || prodForm.smileRegion || 'br';
    if (!clean) {
      showToast('Enter the Smile.One product code (e.g. mobilelegends) first', 'error');
      return;
    }
    setFetchingSmilePacks(true);
    setSmileFetchStatus({ ok: null, text: `Fetching ${clean} (${targetRegion.toUpperCase()}) packages...` });
    try {
      const res = await adminRequest(
        '/api/admin/smileone/products',
        { method: 'POST', body: { product: clean, region: targetRegion } },
        { onUnauthorized }
      );
      if (res?.success && Array.isArray(res.products) && res.products.length > 0) {
        const margin = Number(prodForm.defaultMargin || 0);
        const mapped = res.products.map((item, idx) => {
          const raw = Number(item.price) > 0 ? Number(item.price) : 0.99;
          const sell = Number((raw * (1 + margin / 100)).toFixed(2));
          return {
            id: `${(prodForm.id || clean).toLowerCase()}-s${idx + 1}`,
            name: item.spu || `Pack #${item.id}`,
            denom: String(item.id),
            amount: parseInt(String(item.spu || '').replace(/[^0-9]/g, ''), 10) || (idx + 1),
            rawPrice: raw,
            price: sell,
            profitPercent: margin,
            discount: null,
          };
        });
        setPkgRows(mapped);
        const msg = `Imported ${mapped.length} packs from Smile.One (${targetRegion.toUpperCase()} / ${clean}). Verify Price (USDT) before saving.`;
        setSmileFetchStatus({ ok: true, text: msg });
        showToast(msg, 'pink');
      } else {
        const errMsg = res?.error || `No Smile.One packs found for "${clean}" (${targetRegion.toUpperCase()})`;
        setSmileFetchStatus({ ok: false, text: errMsg });
        showToast(errMsg, 'error');
      }
    } catch {
      const errMsg = 'Failed to fetch Smile.One product list';
      setSmileFetchStatus({ ok: false, text: errMsg });
      showToast(errMsg, 'error');
    } finally {
      setFetchingSmilePacks(false);
    }
  }

  async function saveProduct(e) {
    e.preventDefault();
    const slug = prodForm.id.trim().toLowerCase();
    const cleanPkgs = pkgRows
      .filter((r) => String(r.name || '').trim() && !isNaN(Number(r.price)))
      .map((r, i) => {
        const price = Number(r.price) || 0.99;
        const raw = Number(r.rawPrice) > 0 ? Number(r.rawPrice) : price;
        return {
          id: r.id || `${slug}-p${i + 1}`,
          name: String(r.name).trim(),
          denom: String(r.denom || r.amount || '100').trim(),
          amount: Number(r.amount) || 100,
          price,
          rawPrice: raw,
          basePrice: raw,
          profitPercent: Number(r.profitPercent ?? (raw > 0 ? (((price - raw) / raw) * 100).toFixed(2) : 0)),
          discount: r.discount || null,
        };
      });

    const topixCode = prodForm.topixGameCode.trim() || null;
    const isSmileOne = String(prodForm.apiProvider || 'topix').toLowerCase() === 'smileone';
    const reqMatch = !isSmileOne && reqMeta && topixCode && reqMeta.topixCode?.toLowerCase() === topixCode.toLowerCase();
    const payload = {
      ...prodForm,
      id: slug,
      topixGameCode: topixCode,
      coverArt: prodForm.coverArt.trim() || prodForm.image.trim(),
      packages: cleanPkgs,
      ...(reqMatch
        ? {
            isVoucher: Boolean(reqMeta.isVoucher),
            requiresCharname: Boolean(reqMeta.requiresCharname),
            requiredFields: reqMeta.requiredFields,
            inputSchema: reqMeta.inputSchema,
            fieldNotes: reqMeta.fieldNotes || '',
          }
        : !isSmileOne && editMode === 'edit' && topixCode
        ? { fetchRequirements: true }
        : {}),
    };

    try {
      const url = editMode === 'edit' ? `/api/admin/games/${originalId}` : '/api/admin/games';
      const res = await adminRequest(url, { method: editMode === 'edit' ? 'PUT' : 'POST', body: payload }, { onUnauthorized });
      if (res.success) {
        showToast(res.message, 'pink');
        setProductModalOpen(false);
        loadProducts();
      } else showToast(res.error || 'Failed to save product', 'error');
    } catch {
      showToast('Error saving product', 'error');
    }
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
            profitPercent,
            price,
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

  async function importOneWithRetry(gameObj, { maxRetries = 4, onRetryWait = null } = {}) {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let waitSec = 6 * (attempt + 1);
      try {
        const res = await adminRequest(
          '/api/admin/topix/auto-import',
          { method: 'POST', body: { gameCode: gameObj.code, name: gameObj.name, image: gameObj.image } },
          { timeoutMs: 75000, onUnauthorized }
        );
        if (res?.success) return res;
        const msg = String(res?.error || '');
        const retryable = Boolean(res?.rateLimited || res?.retryable) || /rate\s*limit|too\s*many|timed out|cooldown/i.test(msg);
        if (!retryable || attempt === maxRetries) return res || { success: false, error: 'Unknown import error' };
        if (Number(res?.retryAfterSeconds) > 0) waitSec = Math.min(65, Math.max(3, Number(res.retryAfterSeconds) + 1));
      } catch (err) {
        if (err.message === 'Unauthorized') throw err;
        if (attempt === maxRetries) return { success: false, error: err.message || 'Network error' };
      }
      onRetryWait?.(waitSec, attempt + 1);
      await new Promise((r) => setTimeout(r, waitSec * 1000));
      if (bulkCancelRef.current) return { success: false, cancelled: true };
    }
    return { success: false, error: 'Failed after retries' };
  }

  async function handleSingleAutoImport(g) {
    setCardStatuses((prev) => ({ ...prev, [g.code]: '⏳ Adding...' }));
    showToast(`Auto-importing all packs for ${g.name}...`, 'pink');
    try {
      const res = await importOneWithRetry(g, {
        maxRetries: 2,
        onRetryWait: (w) => {
          setCardStatuses((prev) => ({ ...prev, [g.code]: `⏳ Cooldown ${w}s` }));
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
    setEditMode('create');
    setOriginalId('');
    setReqMeta(meta);
    setProdForm({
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
    });
    setPkgRows(
      keys.length > 0
        ? keys.map((k) => {
            const raw = Number(denoms[k]) || 1;
            const retail = Math.max(0.01, Number((raw * (1 + margin / 100)).toFixed(2)));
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
        : [{ name: `100 ${curr.name} ${curr.icon}`, denom: '100', amount: 100, rawPrice: 1, price: 1.25, profitPercent: 25 }]
    );
    setProductModalOpen(true);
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
          onRetryWait: (w, att) => {
            setCardStatuses((prev) => ({ ...prev, [item.code]: `⏳ Cooldown ${w}s` }));
            setBulkProgress((p) => ({
              ...p,
              status: `(${i + 1}/${queue.length}) Rate-limited on ${item.name} — cooling down ${w}s (retry ${att}/4)...`,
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
          <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>Fetching catalog...</div>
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
                            <th>Profit</th>
                            <th>Retail</th>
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
                                <td>+{Number(p.profitPercent || 0)}%</td>
                                <td><strong>{Number(p.price).toFixed(2)}</strong></td>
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
                                        profitPercent: String(p.profitPercent ?? 15),
                                        price: String(p.price),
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

      {/* Add/Edit Product Modal */}
      {productModalOpen && (
        <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && setProductModalOpen(false)}>
          <div className="modal-card neu-convex" style={{ maxWidth: 820, padding: '1.5rem' }}>
            <button type="button" className="modal-close-btn" onClick={() => setProductModalOpen(false)}>✕</button>
            <h3 style={{ color: 'var(--forest-green)', marginBottom: '0.9rem' }}>
              {editMode === 'edit' ? `✏️ Edit ${prodForm.name}` : '➕ Add New Game Product'}
            </h3>
            <form className="subpage-form" onSubmit={saveProduct}>
              <div className="subpage-grid-2">
                <div>
                  <label>Game Title</label>
                  <input
                    className="subpage-input"
                    value={prodForm.name}
                    onChange={(e) => {
                      const name = e.target.value;
                      setProdForm((p) => ({
                        ...p,
                        name,
                        ...(editMode === 'create' ? { id: name.toLowerCase().replace(/[^a-z0-9]/g, '') } : {}),
                      }));
                    }}
                    required
                  />
                </div>
                <div>
                  <label>Slug / Game ID</label>
                  <input className="subpage-input" value={prodForm.id} onChange={(e) => setProdForm({ ...prodForm, id: e.target.value })} required />
                </div>
                <div>
                  <label>
                    {prodForm.apiProvider === 'smileone' ? 'Smile.One Product Code' : 'Topix Wholesale Code'}
                  </label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      className="subpage-input"
                      placeholder={prodForm.apiProvider === 'smileone' ? 'e.g. mobilelegends' : ''}
                      value={prodForm.topixGameCode}
                      onChange={(e) => setProdForm({ ...prodForm, topixGameCode: e.target.value })}
                    />
                    {prodForm.apiProvider === 'smileone' ? (
                      <button
                        type="button"
                        className="action-btn-sm"
                        disabled={fetchingSmilePacks}
                        onClick={() => fetchSmileOnePackages(prodForm.topixGameCode || prodForm.id)}
                      >
                        {fetchingSmilePacks ? '⏳ Importing...' : 'Import Packs'}
                      </button>
                    ) : (
                      <button type="button" className="action-btn-sm" onClick={() => fetchRequirements(prodForm.topixGameCode || prodForm.id)}>
                        Fetch Fields
                      </button>
                    )}
                  </div>
                  {prodForm.apiProvider === 'smileone' && (
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      Use Smile.One&apos;s slug (e.g. <strong>mobilelegends</strong>, <strong>freefire</strong>, <strong>pubgm</strong>).
                    </div>
                  )}
                </div>
                <div>
                  <label>Publisher</label>
                  <input className="subpage-input" value={prodForm.publisher} onChange={(e) => setProdForm({ ...prodForm, publisher: e.target.value })} />
                </div>
                <div>
                  <label>Storefront Category</label>
                  <select className="subpage-select" value={prodForm.category} onChange={(e) => setProdForm({ ...prodForm, category: e.target.value })}>
                    <option value="Games">Games (Default)</option>
                    {customCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label>Fulfillment API Provider</label>
                  <select className="subpage-select" value={prodForm.apiProvider} onChange={(e) => setProdForm({ ...prodForm, apiProvider: e.target.value })}>
                    <option value="topix">Topix Reseller API (Active)</option>
                    <option value="smileone">Smile.One Reseller API (smile.one)</option>
                  </select>
                </div>
                {prodForm.apiProvider === 'smileone' && (
                  <div>
                    <label>Smile.One Region (PHP or Brazil)</label>
                    <select
                      className="subpage-select"
                      value={prodForm.smileRegion || 'br'}
                      onChange={(e) => setProdForm({ ...prodForm, smileRegion: e.target.value })}
                    >
                      <option value="br">Brazil (BRL - /br)</option>
                      <option value="ph">Philippines (PHP - /ph)</option>
                    </select>
                  </div>
                )}
                <div>
                  <label>Currency Name</label>
                  <input className="subpage-input" value={prodForm.currencyName} onChange={(e) => setProdForm({ ...prodForm, currencyName: e.target.value })} />
                </div>
                <div>
                  <label>Card Image URL</label>
                  <input className="subpage-input" value={prodForm.image} onChange={(e) => setProdForm({ ...prodForm, image: e.target.value })} required />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', paddingTop: 22 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                    <input type="checkbox" checked={Boolean(prodForm.isTrending)} onChange={(e) => setProdForm({ ...prodForm, isTrending: e.target.checked })} />
                    <span>Flag to Trending Section</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                    <input type="checkbox" checked={prodForm.requiresZone} onChange={(e) => setProdForm({ ...prodForm, requiresZone: e.target.checked })} />
                    <span>Requires Zone / Server ID</span>
                  </label>
                </div>
              </div>

              {prodForm.apiProvider === 'smileone' && smileFetchStatus && (
                <div
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    padding: '0.6rem 0.85rem',
                    borderRadius: 8,
                    background: smileFetchStatus.ok === false ? 'rgba(220,38,38,0.08)' : 'rgba(5,150,105,0.08)',
                    color: smileFetchStatus.ok === false ? '#DC2626' : '#059669',
                  }}
                >
                  {smileFetchStatus.text}
                </div>
              )}

              {reqMeta && (
                <div style={{ fontSize: '0.8rem', padding: '0.6rem 0.85rem', borderRadius: 8, background: 'rgba(20,66,52,0.06)' }}>
                  {reqMeta.isVoucher
                    ? '🎟️ Topix Requirement: Voucher / Gift Card (No Player ID needed)'
                    : `🧩 Topix Fields: ${(reqMeta.inputSchema || []).map((f) => f.label || f.key).join(' + ') || (reqMeta.requiredFields || ['userid']).join(' + ')}`}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                <label style={{ margin: 0 }}>Packages ({pkgRows.length})</label>
                <button
                  type="button"
                  className="action-btn-sm"
                  onClick={() => setPkgRows((r) => [...r, { name: '', denom: '', amount: 100, rawPrice: 0.99, price: 0.99, profitPercent: 0 }])}
                >
                  ➕ Add Row
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                {pkgRows.map((row, idx) => (
                  <div key={idx} className="pkg-row-grid">
                    <input
                      className="subpage-input"
                      placeholder="Title"
                      value={row.name}
                      onChange={(e) => setPkgRows((list) => list.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                    />
                    <input
                      className="subpage-input"
                      placeholder="Denom"
                      value={row.denom}
                      onChange={(e) => setPkgRows((list) => list.map((x, i) => (i === idx ? { ...x, denom: e.target.value } : x)))}
                    />
                    <input
                      type="number"
                      className="subpage-input"
                      placeholder="Qty"
                      value={row.amount}
                      onChange={(e) => setPkgRows((list) => list.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                    />
                    <input
                      type="number"
                      step="0.0001"
                      className="subpage-input"
                      placeholder="Raw $"
                      value={row.rawPrice}
                      onChange={(e) => setPkgRows((list) => list.map((x, i) => (i === idx ? { ...x, rawPrice: e.target.value } : x)))}
                    />
                    <input
                      type="number"
                      step="0.01"
                      className="subpage-input"
                      placeholder="Retail $"
                      value={row.price}
                      onChange={(e) => setPkgRows((list) => list.map((x, i) => (i === idx ? { ...x, price: e.target.value } : x)))}
                    />
                    <button
                      type="button"
                      className="action-btn-sm"
                      style={{ color: '#DC2626' }}
                      onClick={() => setPkgRows((list) => list.filter((_, i) => i !== idx))}
                    >
                      &times;
                    </button>
                  </div>
                ))}
              </div>

              <button type="submit" className="neu-btn pink-btn full-width">💾 Save Product</button>
            </form>
          </div>
        </div>
      )}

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
                  step="0.0001"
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
                        ? { price: String(Math.max(0.01, Number((r * (1 + pct / 100)).toFixed(2)))) }
                        : {}),
                    });
                  }}
                />
                <input
                  type="number"
                  step="0.5"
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
                        ? { price: String(Math.max(0.01, Number((r * (1 + pct / 100)).toFixed(2)))) }
                        : {}),
                    });
                  }}
                />
              </div>
              <input type="number" step="0.01" className="subpage-input" placeholder="Retail Price" value={editPkgForm.price} onChange={(e) => setEditPkgForm({ ...editPkgForm, price: e.target.value })} required />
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
    </div>
  );
}
