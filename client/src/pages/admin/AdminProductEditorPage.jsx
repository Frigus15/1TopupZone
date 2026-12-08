import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';

const DEFAULT_IMG = 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=600&q=80';
const DEFAULT_COVER = 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80';
const SMILE_QUICK_CODES = ['mobilelegends', 'freefire', 'pubgm', 'hok', 'genshinimpact', 'bloodstrike', 'valorant'];

function inferSmileOneSlug(codeOrId = '', title = '') {
  const raw = `${codeOrId} ${title}`.toLowerCase();
  if (/mlbb|mobile.?legend/i.test(raw)) return 'mobilelegends';
  if (/free.?fire/i.test(raw)) return 'freefire';
  if (/pubg/i.test(raw)) return 'pubgm';
  if (/genshin/i.test(raw)) return 'genshinimpact';
  if (/\bhok\b|honor.?of.?kings/i.test(raw)) return 'hok';
  if (/blood.?strike/i.test(raw)) return 'bloodstrike';
  if (/valorant/i.test(raw)) return 'valorant';
  if (/magic.?chess/i.test(raw)) return 'magicchessgogo';
  return String(codeOrId || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function calcUsdt(baseUsdt, pct) {
  const b = Number(baseUsdt);
  const p = Number(pct);
  if (!Number.isFinite(b) || b <= 0) return 1.0;
  const m = Number.isFinite(p) ? p : 0;
  const exact = Number((b * (1 + m / 100)).toFixed(6));
  const tenths = Math.ceil(Number((exact * 10).toFixed(6)));
  return Math.max(0.1, Number((tenths / 10).toFixed(2)));
}

/**
 * Reads a user-picked image file and resizes it on an offscreen canvas so uploaded logos
 * stay lightweight for database storage while preserving PNG/WebP transparency.
 */
function readImageAsDataUrl(file, maxDim = 600) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type || '').startsWith('image/')) {
      return reject(new Error('Please select a valid image file (PNG, JPG, WebP, SVG).'));
    }
    if (file.size > 8 * 1024 * 1024) {
      return reject(new Error('Image file must be under 8 MB.'));
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      if (file.type === 'image/svg+xml' || (file.type === 'image/png' && file.size <= 220 * 1024)) {
        return resolve(rawUrl);
      }
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const w = img.naturalWidth || maxDim;
        const h = img.naturalHeight || maxDim;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(rawUrl);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outMime = file.type === 'image/png' || file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
        const outUrl = canvas.toDataURL(outMime, 0.86);
        resolve(outUrl.length < rawUrl.length ? outUrl : rawUrl);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export default function AdminProductEditorPage({ mode = 'create', gameId = '', onUnauthorized, onBack, onSaved }) {
  const { showToast } = useToast();
  const location = useLocation();
  const prefill = !gameId ? location.state?.prefill || null : null;
  const isEdit = mode === 'edit' && Boolean(gameId);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [customCategories, setCustomCategories] = useState([]);

  // Pricing formula controls
  const [smileCoinRate, setSmileCoinRate] = useState('0');
  const [customerProfitPct, setCustomerProfitPct] = useState('1.5');
  const [resellerProfitPct, setResellerProfitPct] = useState('1.5');
  const [savingCoinRate, setSavingCoinRate] = useState(false);

  const [reqMeta, setReqMeta] = useState(null);
  const [smileFetchStatus, setSmileFetchStatus] = useState(null);
  const [fetchingSmilePacks, setFetchingSmilePacks] = useState(false);
  const [uploadingImageField, setUploadingImageField] = useState('');

  async function handleLogoFileChange(field, e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImageField(field);
    try {
      const dataUrl = await readImageAsDataUrl(file, field === 'coverArt' ? 1200 : 600);
      setProdForm((p) => ({ ...p, [field]: dataUrl }));
      showToast(`${field === 'coverArt' ? 'Cover art' : 'Card logo'} uploaded!`, 'pink');
    } catch (err) {
      showToast(err?.message || 'Failed to upload image', 'error');
    } finally {
      setUploadingImageField('');
    }
  }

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
    image: DEFAULT_IMG,
    coverArt: DEFAULT_COVER,
  });

  const [pkgRows, setPkgRows] = useState([
    { id: '', name: 'Small Pack', denom: '100', amount: 100, coinRate: '', rawPrice: 0.99, price: 1.0, resellerPrice: 1.0, profitPercent: 1.5, resellerProfitPercent: 1.5 },
  ]);

  const computeRowPricing = useCallback(
    (row, provider, coinRateVal, custPctVal, resPctVal) => {
      const isSmile = String(provider || 'topix').toLowerCase() === 'smileone';
      const scRate = Number(coinRateVal) || 0;
      const cPct = Number(custPctVal);
      const rPct = Number(resPctVal);
      const safeCPct = Number.isFinite(cPct) ? cPct : 1.5;
      const safeRPct = Number.isFinite(rPct) ? rPct : safeCPct;

      if (isSmile) {
        const prodRate = Number(row.coinRate !== '' && row.coinRate !== null && row.coinRate !== undefined ? row.coinRate : row.rawPrice) || 0;
        const baseUsdt = scRate > 0 && prodRate > 0
          ? Number((scRate * prodRate).toFixed(4))
          : (Number(row.rawPrice) > 0 ? Number(row.rawPrice) : 0.99);
        return {
          ...row,
          coinRate: prodRate > 0 ? prodRate : row.coinRate,
          rawPrice: baseUsdt,
          price: calcUsdt(baseUsdt, safeCPct),
          resellerPrice: calcUsdt(baseUsdt, safeRPct),
          profitPercent: safeCPct,
          resellerProfitPercent: safeRPct,
        };
      }

      const raw = Number(row.rawPrice) > 0 ? Number(row.rawPrice) : 0.99;
      return {
        ...row,
        rawPrice: raw,
        price: calcUsdt(raw, safeCPct),
        resellerPrice: calcUsdt(raw, safeRPct),
        profitPercent: safeCPct,
        resellerProfitPercent: safeRPct,
      };
    },
    []
  );

  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      setLoading(true);
      try {
        const [gamesRes, catsRes, syncRes] = await Promise.all([
          adminRequest('/api/admin/games', {}, { onUnauthorized }),
          adminRequest('/api/admin/categories', {}, { onUnauthorized }).catch(() => null),
          adminRequest('/api/admin/price-sync/settings', {}, { onUnauthorized }).catch(() => null),
        ]);

        if (cancelled) return;

        const cats = Array.isArray(catsRes?.categories)
          ? catsRes.categories.map((c) => String(c || '').trim()).filter(Boolean)
          : [];
        setCustomCategories(cats);

        const defCustPct = syncRes?.defaultProfitPercent !== undefined ? Number(syncRes.defaultProfitPercent) : 1.5;
        const defResPct = syncRes?.resellerProfitPercent !== undefined ? Number(syncRes.resellerProfitPercent) : defCustPct;
        const defScRate = syncRes?.smileCoinRate !== undefined ? Number(syncRes.smileCoinRate) : 0;

        setSmileCoinRate(String(defScRate));
        setCustomerProfitPct(String(defCustPct));
        setResellerProfitPct(String(defResPct));

        if (isEdit) {
          const all = gamesRes?.games || [];
          const found = all.find((x) => String(x.id).toLowerCase() === String(gameId).toLowerCase());
          if (!found) {
            showToast(`Product "${gameId}" not found`, 'error');
            onBackRef.current?.();
            return;
          }

          const resolveCat = (raw) => {
            const c = String(raw || '').trim();
            if (!c) return 'Games';
            const match = cats.find((x) => x.toLowerCase() === c.toLowerCase());
            return match || 'Games';
          };

          setReqMeta({
            topixCode: found.topixGameCode || found.id,
            isVoucher: Boolean(found.isVoucher),
            requiresZone: Boolean(found.requiresZone),
            requiresCharname: Boolean(found.requiresCharname),
            requiredFields: found.requiredFields || [],
            inputSchema: found.inputSchema || [],
            fieldNotes: found.fieldNotes || '',
          });

          setProdForm({
            id: found.id,
            name: found.name,
            category: resolveCat(found.category),
            isTrending: Boolean(found.isTrending),
            apiProvider: found.apiProvider || 'topix',
            smileRegion: found.smileRegion || 'br',
            publisher: found.publisher || '',
            type: found.type || 'Player ID Top-Up',
            topixGameCode: found.topixGameCode || '',
            currencyName: found.currencyName || 'Diamonds 💎',
            badge: found.badge || 'Popular',
            requiresZone: Boolean(found.requiresZone),
            image: found.image || DEFAULT_IMG,
            coverArt: found.coverArt || DEFAULT_COVER,
          });

          const firstPkg = (found.packages || [])[0];
          if (firstPkg && firstPkg.profitPercent !== undefined && firstPkg.profitPercent !== null) {
            setCustomerProfitPct(String(firstPkg.profitPercent));
          }
          if (firstPkg && firstPkg.resellerProfitPercent !== undefined && firstPkg.resellerProfitPercent !== null) {
            setResellerProfitPct(String(firstPkg.resellerProfitPercent));
          }

          setPkgRows(
            (found.packages || []).map((p) => {
              const raw = p.rawPrice ?? p.basePrice ?? p.price;
              return {
                id: p.id,
                name: p.name,
                denom: p.denom || p.amount,
                amount: p.amount,
                coinRate: p.coinRate ?? (found.apiProvider === 'smileone' ? raw : ''),
                rawPrice: raw,
                price: p.price,
                resellerPrice: p.resellerPrice ?? p.price,
                profitPercent: p.profitPercent ?? defCustPct,
                resellerProfitPercent: p.resellerProfitPercent ?? defResPct,
                discount: p.discount || null,
              };
            })
          );
        } else if (prefill) {
          setReqMeta(prefill.reqMeta || null);
          setProdForm((prev) => ({ ...prev, ...prefill.prodForm }));
          if (Array.isArray(prefill.pkgRows) && prefill.pkgRows.length > 0) {
            setPkgRows(
              prefill.pkgRows.map((row) =>
                computeRowPricing(row, prefill.prodForm?.apiProvider || 'topix', defScRate, defCustPct, defResPct)
              )
            );
          }
        } else {
          // New product defaults to 1.5% profit on Smile.One & Topix when creating
          setCustomerProfitPct('1.5');
          setPkgRows([
            computeRowPricing(
              { id: '', name: 'Starter Pack', denom: '1', amount: 100, coinRate: 50, rawPrice: 0.99 },
              'topix',
              defScRate,
              1.5,
              defResPct
            ),
          ]);
        }
      } catch {
        // Handled upstream
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [isEdit, gameId, onUnauthorized, showToast, computeRowPricing]);

  function recalculateAllRows(nextProvider = prodForm.apiProvider, nextScRate = smileCoinRate, nextCustPct = customerProfitPct, nextResPct = resellerProfitPct) {
    setPkgRows((rows) => rows.map((row) => computeRowPricing(row, nextProvider, nextScRate, nextCustPct, nextResPct)));
  }

  async function handleSaveSmileCoinRateSetting() {
    const num = parseFloat(smileCoinRate);
    if (isNaN(num) || num <= 0) {
      return showToast('Enter a valid Smile Coin Rate (USDT per 1 Smile Coin)', 'error');
    }
    setSavingCoinRate(true);
    try {
      const res = await adminRequest(
        '/api/admin/price-sync/smile-rate',
        {
          method: 'POST',
          body: {
            smileCoinRate: num,
            profitPercent: parseFloat(customerProfitPct) || 1.5,
            resellerProfitPercent: parseFloat(resellerProfitPct) || 1.5,
            applyNow: true,
          },
        },
        { onUnauthorized }
      );
      if (res?.success) {
        recalculateAllRows(prodForm.apiProvider, num, customerProfitPct, resellerProfitPct);
        showToast(res.message || `Saved 1 Smile Coin = ${num} USDT!`, 'pink');
      } else {
        showToast(res?.error || 'Failed to save Smile Coin rate', 'error');
      }
    } catch {
      showToast('Error saving Smile Coin rate', 'error');
    } finally {
      setSavingCoinRate(false);
    }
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
    const rawInput = String(code || '').trim();
    const mapped = inferSmileOneSlug(rawInput, prodForm.name);
    const clean = rawInput && /^[a-z0-9]+$/i.test(rawInput) && !/^mlbb/i.test(rawInput)
      ? rawInput.toLowerCase()
      : (mapped || rawInput);
    const targetRegion = region || prodForm.smileRegion || 'br';
    if (!clean) {
      showToast('Enter the Smile.One product code (e.g. mobilelegends) first', 'error');
      return;
    }
    if (clean !== prodForm.topixGameCode) {
      setProdForm((p) => ({ ...p, topixGameCode: clean }));
    }
    setFetchingSmilePacks(true);
    setSmileFetchStatus({ ok: null, text: `Fetching "${clean}" (${targetRegion.toUpperCase()}) packages from Smile.One...` });
    try {
      const res = await adminRequest(
        '/api/admin/smileone/products',
        { method: 'POST', body: { product: clean, region: targetRegion } },
        { onUnauthorized }
      );
      if (res?.success && Array.isArray(res.products) && res.products.length > 0) {
        const scRate = Number(smileCoinRate) || 0;
        const cPct = Number(customerProfitPct);
        const rPct = Number(resellerProfitPct);
        const safeCPct = Number.isFinite(cPct) ? cPct : 1.5;
        const safeRPct = Number.isFinite(rPct) ? rPct : safeCPct;
        const slug = (prodForm.id || clean).toLowerCase().replace(/[^a-z0-9_-]/g, '');

        const mappedRows = res.products.map((item, idx) => {
          const prodCoinRate = Number(item.price) > 0 ? Number(item.price) : 1;
          const baseUsdt = scRate > 0 ? Number((scRate * prodCoinRate).toFixed(4)) : prodCoinRate;
          return {
            id: `${slug}-s${idx + 1}`,
            name: item.spu || `Pack #${item.id}`,
            denom: String(item.id),
            amount: parseInt(String(item.spu || '').replace(/[^0-9]/g, ''), 10) || (idx + 1),
            coinRate: prodCoinRate,
            rawPrice: baseUsdt,
            price: calcUsdt(baseUsdt, safeCPct),
            resellerPrice: calcUsdt(baseUsdt, safeRPct),
            profitPercent: safeCPct,
            resellerProfitPercent: safeRPct,
            discount: null,
          };
        });
        setPkgRows(mappedRows);
        const msg = scRate > 0
          ? `Imported ${mappedRows.length} packs from Smile.One (${targetRegion.toUpperCase()} / ${clean}) at 1 SC = ${scRate} USDT (+${safeCPct}% / Reseller +${safeRPct}%).`
          : `Imported ${mappedRows.length} packs from Smile.One (${targetRegion.toUpperCase()} / ${clean}). Set your Smile Coin Rate below to convert Smile Coins into USDT.`;
        setSmileFetchStatus({ ok: true, text: msg });
        showToast(msg, 'pink');
      } else {
        const rawErr = res?.error || res?.message || `No packs returned for "${clean}" (${targetRegion.toUpperCase()})`;
        const rawInfo = res?.raw ? ` • ${typeof res.raw === 'string' ? res.raw.slice(0, 140) : JSON.stringify(res.raw).slice(0, 140)}` : '';
        const errMsg = `${rawErr} [code=${clean}, region=${targetRegion}]${rawInfo}`;
        setSmileFetchStatus({ ok: false, text: errMsg });
        showToast(`${rawErr} (${clean}/${targetRegion})`, 'error');
      }
    } catch (err) {
      const errMsg = err?.message || 'Failed to fetch Smile.One product list';
      setSmileFetchStatus({ ok: false, text: errMsg });
      showToast(errMsg, 'error');
    } finally {
      setFetchingSmilePacks(false);
    }
  }

  async function saveProduct(e) {
    e.preventDefault();
    const autoSlug = (prodForm.id || prodForm.name)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    const slug = autoSlug || `game_${Date.now()}`;
    const isSmileOne = String(prodForm.apiProvider || 'topix').toLowerCase() === 'smileone';
    const scRate = Number(smileCoinRate) || 0;
    const cPct = Number(customerProfitPct);
    const rPct = Number(resellerProfitPct);
    const safeCPct = Number.isFinite(cPct) ? cPct : 1.5;
    const safeRPct = Number.isFinite(rPct) ? rPct : safeCPct;

    const cleanPkgs = pkgRows
      .filter((r) => String(r.name || '').trim() && !isNaN(Number(r.price)))
      .map((r, i) => {
        const prodCoin = isSmileOne && r.coinRate !== '' && r.coinRate !== null && Number(r.coinRate) > 0
          ? Number(r.coinRate)
          : null;
        const computedRaw = isSmileOne && prodCoin && scRate > 0
          ? Number((scRate * prodCoin).toFixed(4))
          : (Number(r.rawPrice) > 0 ? Number(r.rawPrice) : Number(r.price) || 0.99);
        const custPrice = Number(r.price) > 0 ? Number(r.price) : calcUsdt(computedRaw, safeCPct);
        const resPrice = Number(r.resellerPrice) > 0 ? Number(r.resellerPrice) : calcUsdt(computedRaw, safeRPct);

        return {
          id: r.id || `${slug}-p${i + 1}`,
          name: String(r.name).trim(),
          denom: String(r.denom || (isSmileOne ? `${i + 1}` : r.amount) || `${i + 1}`).trim(),
          amount: Number(r.amount) || 100,
          coinRate: prodCoin,
          rawPrice: computedRaw,
          basePrice: computedRaw,
          price: custPrice,
          resellerPrice: resPrice,
          profitPercent: Number(r.profitPercent ?? safeCPct),
          resellerProfitPercent: Number(r.resellerProfitPercent ?? safeRPct),
          discount: r.discount || null,
        };
      });

    if (cleanPkgs.length === 0) {
      return showToast('Add at least one package with a Title before saving', 'error');
    }

    const topixCode = prodForm.topixGameCode.trim() || (isSmileOne ? slug : null);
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
        : !isSmileOne && isEdit && topixCode
        ? { fetchRequirements: true }
        : {}),
    };

    setSaving(true);
    try {
      const url = isEdit ? `/api/admin/games/${encodeURIComponent(gameId)}` : '/api/admin/games';
      const res = await adminRequest(url, { method: isEdit ? 'PUT' : 'POST', body: payload }, { onUnauthorized });
      if (res.success) {
        showToast(res.message || 'Product saved!', 'pink');
        onSaved?.();
      } else {
        showToast(res.error || 'Failed to save product', 'error');
      }
    } catch {
      showToast('Error saving product', 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleRowChange(idx, field, val) {
    setPkgRows((list) =>
      list.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, [field]: val };
        const isSmile = prodForm.apiProvider === 'smileone';
  const chartItems = pkgRows.map((row, idx) => {
    const rateVal = isSmile
      ? Number(row.coinRate !== '' && row.coinRate !== null && row.coinRate !== undefined ? row.coinRate : row.rawPrice) || 0
      : Number(row.rawPrice) || 0;
    return {
      key: `${row.id || row.denom || idx}-${idx}`,
      productId: String(row.denom || row.id || `#${idx + 1}`).trim(),
      productName: String(row.name || '').trim() || `Pack #${idx + 1}`,
      rate: rateVal,
      usdtCost: Number(row.rawPrice) || 0,
    };
  });
  const maxChartRate = Math.max(0.0001, ...chartItems.map((c) => c.rate));
        const scRate = Number(smileCoinRate) || 0;
        const cPct = Number(customerProfitPct);
        const rPct = Number(resellerProfitPct);
        const safeCPct = Number.isFinite(cPct) ? cPct : 1.5;
        const safeRPct = Number.isFinite(rPct) ? rPct : safeCPct;

        if (field === 'coinRate' && isSmile) {
          const prodCoin = Number(val);
          if (Number.isFinite(prodCoin) && prodCoin > 0) {
            const baseUsdt = scRate > 0 ? Number((scRate * prodCoin).toFixed(4)) : prodCoin;
            next.rawPrice = baseUsdt;
            next.price = calcUsdt(baseUsdt, safeCPct);
            next.resellerPrice = calcUsdt(baseUsdt, safeRPct);
          }
        } else if (field === 'rawPrice') {
          const rawNum = Number(val);
          if (Number.isFinite(rawNum) && rawNum > 0) {
            next.price = calcUsdt(rawNum, safeCPct);
            next.resellerPrice = calcUsdt(rawNum, safeRPct);
          }
        }
        return next;
      })
    );
  }

  if (loading) {
    return (
      <div className="admin-card" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
        Loading product editor...
      </div>
    );
  }

  const isSmile = prodForm.apiProvider === 'smileone';
  const chartItems = pkgRows.map((row, idx) => {
    const rateVal = isSmile
      ? Number(row.coinRate !== '' && row.coinRate !== null && row.coinRate !== undefined ? row.coinRate : row.rawPrice) || 0
      : Number(row.rawPrice) || 0;
    return {
      key: `${row.id || row.denom || idx}-${idx}`,
      productId: String(row.denom || row.id || `#${idx + 1}`).trim(),
      productName: String(row.name || '').trim() || `Pack #${idx + 1}`,
      rate: rateVal,
      usdtCost: Number(row.rawPrice) || 0,
    };
  });
  const maxChartRate = Math.max(0.0001, ...chartItems.map((c) => c.rate));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h3>{isEdit ? `✏️ Edit Product: ${prodForm.name}` : '➕ Add New Product'}</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Product ID &amp; Package IDs are assigned automatically by the system.
            </span>
          </div>
          <button type="button" className="neu-btn" onClick={onBack}>
            ← Back to Products
          </button>
        </div>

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
                    ...(!isEdit
                      ? {
                          id: name
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '_')
                            .replace(/^_|_$/g, ''),
                        }
                      : {}),
                  }));
                }}
                required
              />
            </div>
            <div>
              <label>Auto Product ID / Slug</label>
              <input
                className="subpage-input"
                value={prodForm.id}
                onChange={(e) => setProdForm({ ...prodForm, id: e.target.value })}
                placeholder="Auto-generated from title"
                required
              />
            </div>

            <div>
              <label>Fulfillment API Provider</label>
              <select
                className="subpage-select"
                value={prodForm.apiProvider}
                onChange={(e) => {
                  const nextProv = e.target.value;
                  setProdForm((p) => {
                    const next = { ...p, apiProvider: nextProv };
                    if (nextProv === 'smileone') {
                      const suggested = inferSmileOneSlug(p.topixGameCode || p.id, p.name);
                      if (suggested && (!p.topixGameCode || /^mlbb/i.test(p.topixGameCode) || p.topixGameCode.includes('_'))) {
                        next.topixGameCode = suggested;
                      } else if (!p.topixGameCode) {
                        next.topixGameCode = 'mobilelegends';
                      }
                    }
                    return next;
                  });
                  if (nextProv === 'smileone') {
                    setCustomerProfitPct('1.5');
                    recalculateAllRows(nextProv, smileCoinRate, '1.5', resellerProfitPct);
                  }
                }}
              >
                <option value="topix">Topix Reseller API (Active)</option>
                <option value="smileone">Smile.One Reseller API (smile.one)</option>
              </select>
            </div>

            {isSmile && (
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
              <label>{isSmile ? 'Smile.One Product Code' : 'Topix Wholesale Code'}</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="subpage-input"
                  placeholder={isSmile ? 'e.g. mobilelegends' : ''}
                  value={prodForm.topixGameCode}
                  onChange={(e) => setProdForm({ ...prodForm, topixGameCode: e.target.value })}
                />
                {isSmile ? (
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
              {isSmile && (
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6, alignItems: 'center' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Quick codes:</span>
                  {SMILE_QUICK_CODES.map((code) => (
                    <button
                      key={code}
                      type="button"
                      className="action-btn-sm"
                      style={{
                        padding: '2px 7px',
                        fontSize: '0.7rem',
                        ...(prodForm.topixGameCode === code ? { background: 'var(--forest-green)', color: '#fff' } : {}),
                      }}
                      onClick={() => fetchSmileOnePackages(code)}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              )}
              {isSmile && smileFetchStatus && (
                <div
                  style={{
                    marginTop: 8,
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    padding: '0.5rem 0.7rem',
                    borderRadius: 8,
                    wordBreak: 'break-word',
                    background: smileFetchStatus.ok === false ? 'rgba(220,38,38,0.08)' : 'rgba(5,150,105,0.08)',
                    color: smileFetchStatus.ok === false ? '#DC2626' : '#059669',
                  }}
                >
                  {smileFetchStatus.text}
                </div>
              )}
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
              <label>Publisher</label>
              <input className="subpage-input" value={prodForm.publisher} onChange={(e) => setProdForm({ ...prodForm, publisher: e.target.value })} />
            </div>
            <div>
              <label>Currency Name</label>
              <input className="subpage-input" value={prodForm.currencyName} onChange={(e) => setProdForm({ ...prodForm, currencyName: e.target.value })} />
            </div>
            {[
              {
                field: 'image',
                label: 'Card Image URL or Upload Logo',
                alt: 'Card logo preview',
                placeholder: 'Paste image link or upload logo...',
                required: true,
              },
              {
                field: 'coverArt',
                label: 'Cover Art URL or Upload (Optional)',
                alt: 'Cover preview',
                placeholder: 'Paste cover link or upload...',
                required: false,
              },
            ].map((media) => (
              <div key={media.field}>
                <label>{media.label}</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {prodForm[media.field] && (
                    <img
                      src={prodForm[media.field]}
                      alt={media.alt}
                      style={{
                        width: 38,
                        height: 38,
                        objectFit: 'cover',
                        borderRadius: 8,
                        border: '1px solid rgba(20,66,52,0.16)',
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <input
                    className="subpage-input"
                    style={{ flex: 1 }}
                    placeholder={media.placeholder}
                    value={prodForm[media.field]}
                    onChange={(e) => setProdForm({ ...prodForm, [media.field]: e.target.value })}
                    required={media.required}
                  />
                  <label
                    className="action-btn-sm"
                    style={{ cursor: 'pointer', margin: 0, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    {uploadingImageField === media.field ? '⏳...' : '📤 Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      disabled={uploadingImageField === media.field}
                      onChange={(e) => handleLogoFileChange(media.field, e)}
                    />
                  </label>
                </div>
              </div>
            ))}

            <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', paddingTop: 18 }}>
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

          {/* Pricing Formula Controls: Smile Coin Rate + Customer Profit % + Reseller Profit % */}
          <div
            style={{
              padding: '1rem',
              borderRadius: 12,
              background: 'rgba(20,66,52,0.04)',
              border: '1px solid rgba(20,66,52,0.12)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong style={{ color: 'var(--forest-green)' }}>
                  {isSmile ? '🪙 Smile Coin Rate & Two-Tier Pricing Calculator' : '💹 Two-Tier Pricing Calculator (Customer vs Reseller)'}
                </strong>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  {isSmile
                    ? 'Formula: Base USDT = Smile Coin Rate × Product Rate (SC) • Final = Base × (1 + Profit %)'
                    : 'Formula: Customer Price = Raw × (1 + Customer %) • Reseller Price = Raw × (1 + Reseller %)'}
                </div>
              </div>
              <button
                type="button"
                className="neu-btn"
                onClick={() => recalculateAllRows(prodForm.apiProvider, smileCoinRate, customerProfitPct, resellerProfitPct)}
              >
                🔄 Apply Formula to All Rows
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
              {isSmile && (
                <div style={{ flex: 1, minWidth: 200 }}>
                  <label>Smile Coin Rate (1 SC in USDT)</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className="subpage-input"
                      placeholder="e.g. 0.0200"
                      value={smileCoinRate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSmileCoinRate(val);
                        recalculateAllRows(prodForm.apiProvider, val, customerProfitPct, resellerProfitPct);
                      }}
                    />
                    <button type="button" className="action-btn-sm" disabled={savingCoinRate} onClick={handleSaveSmileCoinRateSetting}>
                      {savingCoinRate ? '⏳...' : 'Save Rate'}
                    </button>
                  </div>
                </div>
              )}

              <div style={{ width: 170 }}>
                <label>Normal Customer Profit (%)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  className="subpage-input"
                  value={customerProfitPct}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomerProfitPct(val);
                    recalculateAllRows(prodForm.apiProvider, smileCoinRate, val, resellerProfitPct);
                  }}
                />
              </div>

              <div style={{ width: 170 }}>
                <label>Reseller Profit (%)</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  className="subpage-input"
                  value={resellerProfitPct}
                  onChange={(e) => {
                    const val = e.target.value;
                    setResellerProfitPct(val);
                    recalculateAllRows(prodForm.apiProvider, smileCoinRate, customerProfitPct, val);
                  }}
                />
              </div>
            </div>
          </div>

          {isSmile && smileFetchStatus && (
            <div
              style={{
                fontSize: '0.8rem',
                fontWeight: 600,
                padding: '0.65rem 0.9rem',
                borderRadius: 8,
                background: smileFetchStatus.ok === false ? 'rgba(220,38,38,0.08)' : 'rgba(5,150,105,0.08)',
                color: smileFetchStatus.ok === false ? '#DC2626' : '#059669',
              }}
            >
              {smileFetchStatus.text}
            </div>
          )}

          {reqMeta && !isSmile && (
            <div style={{ fontSize: '0.8rem', padding: '0.65rem 0.9rem', borderRadius: 8, background: 'rgba(20,66,52,0.06)' }}>
              {reqMeta.isVoucher
                ? '🎟️ Topix Requirement: Voucher / Gift Card (No Player ID needed)'
                : `🧩 Topix Fields: ${(reqMeta.inputSchema || []).map((f) => f.label || f.key).join(' + ') || (reqMeta.requiredFields || ['userid']).join(' + ')}`}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
            <label style={{ margin: 0 }}>Packages ({pkgRows.length})</label>
            <button
              type="button"
              className="action-btn-sm"
              onClick={() =>
                setPkgRows((r) => [
                  ...r,
                  computeRowPricing(
                    {
                      id: '',
                      name: '',
                      denom: String(r.length + 1),
                      amount: 100,
                      coinRate: isSmile ? 50 : '',
                      rawPrice: 0.99,
                    },
                    prodForm.apiProvider,
                    smileCoinRate,
                    customerProfitPct,
                    resellerProfitPct
                  ),
                ])
              }
            >
              ➕ Add Package Row
            </button>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>{isSmile ? 'SmileOne ID / Denom' : 'Denom Key'}</th>
                  <th>Qty</th>
                  {isSmile && <th>Product Rate (SC)</th>}
                  <th>Base Cost (USDT)</th>
                  <th>Customer Price (USDT)</th>
                  <th>Reseller Price (USDT)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pkgRows.map((row, idx) => (
                  <tr key={idx}>
                    <td style={{ minWidth: 165 }}>
                      <input
                        className="subpage-input"
                        placeholder="e.g. 86 Diamonds"
                        value={row.name}
                        onChange={(e) => handleRowChange(idx, 'name', e.target.value)}
                      />
                    </td>
                    <td style={{ minWidth: 105 }}>
                      <input
                        className="subpage-input"
                        placeholder={isSmile ? 'Product ID' : 'Denom'}
                        value={row.denom}
                        onChange={(e) => handleRowChange(idx, 'denom', e.target.value)}
                      />
                    </td>
                    <td style={{ width: 88 }}>
                      <input
                        type="number"
                        step="any"
                        className="subpage-input"
                        value={row.amount}
                        onChange={(e) => handleRowChange(idx, 'amount', e.target.value)}
                      />
                    </td>
                    {isSmile && (
                      <td style={{ minWidth: 120 }}>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          className="subpage-input"
                          placeholder="Smile Coins"
                          value={row.coinRate ?? ''}
                          onChange={(e) => handleRowChange(idx, 'coinRate', e.target.value)}
                        />
                      </td>
                    )}
                    <td style={{ minWidth: 115 }}>
                      <input
                        type="number"
                        step="any"
                        className="subpage-input"
                        value={row.rawPrice}
                        onChange={(e) => handleRowChange(idx, 'rawPrice', e.target.value)}
                      />
                    </td>
                    <td style={{ minWidth: 115 }}>
                      <input
                        type="number"
                        step="any"
                        className="subpage-input"
                        value={row.price}
                        onChange={(e) => handleRowChange(idx, 'price', e.target.value)}
                      />
                    </td>
                    <td style={{ minWidth: 115 }}>
                      <input
                        type="number"
                        step="any"
                        className="subpage-input"
                        value={row.resellerPrice ?? row.price}
                        onChange={(e) => handleRowChange(idx, 'resellerPrice', e.target.value)}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="action-btn-sm"
                        style={{ color: '#DC2626' }}
                        onClick={() => setPkgRows((list) => list.filter((_, i) => i !== idx))}
                      >
                        &times;
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {chartItems.length > 0 && (
            <div
              style={{
                marginTop: 8,
                padding: '1rem 1.1rem',
                borderRadius: 12,
                background: 'rgba(20,66,52,0.03)',
                border: '1px solid rgba(20,66,52,0.12)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.7rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <strong style={{ color: 'var(--forest-green)', fontSize: '0.92rem' }}>
                    📊 Product Rate Chart ({chartItems.length} Packs)
                  </strong>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                    Showing Product ID, Product Name, and {isSmile ? 'Product Rate (Smile Coins)' : 'Product Rate (Base Cost USDT)'}
                  </div>
                </div>
                <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  Peak: {maxChartRate.toFixed(isSmile ? 2 : 4).replace(/\.?0+$/, '')} {isSmile ? 'SC' : 'USDT'}
                </span>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <div
                  style={{
                    minWidth: 460,
                    display: 'grid',
                    gridTemplateColumns: 'minmax(84px, auto) minmax(130px, 1.3fr) minmax(120px, 2fr) minmax(95px, auto)',
                    gap: '0.45rem 0.75rem',
                    alignItems: 'center',
                    fontSize: '0.78rem',
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase' }}>Product ID</div>
                  <div style={{ fontWeight: 700, color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase' }}>Product Name</div>
                  <div style={{ fontWeight: 700, color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase' }}>Rate Bar</div>
                  <div style={{ fontWeight: 700, color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase', textAlign: 'right' }}>
                    Product Rate
                  </div>

                  {chartItems.map((item) => {
                    const pct = item.rate > 0 ? Math.max(4, Math.min(100, (item.rate / maxChartRate) * 100)) : 2;
                    const rateLabel = isSmile
                      ? `${Number(item.rate.toFixed(4))} SC`
                      : `$${Number(item.rate.toFixed(4))}`;
                    return (
                      <div key={item.key} style={{ display: 'contents' }}>
                        <div>
                          <span
                            className="mono"
                            style={{
                              display: 'inline-block',
                              padding: '2px 7px',
                              borderRadius: 6,
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              background: 'rgba(20,66,52,0.08)',
                              color: 'var(--forest-green)',
                            }}
                          >
                            {item.productId}
                          </span>
                        </div>
                        <div
                          title={item.productName}
                          style={{
                            fontWeight: 600,
                            color: 'var(--text-dark, #1f2937)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.productName}
                        </div>
                        <div
                          style={{
                            height: 12,
                            borderRadius: 999,
                            background: 'rgba(20,66,52,0.09)',
                            overflow: 'hidden',
                            position: 'relative',
                          }}
                        >
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              borderRadius: 999,
                              background: isSmile
                                ? 'linear-gradient(90deg, #144234 0%, #e11d74 100%)'
                                : 'linear-gradient(90deg, #144234 0%, #10b981 100%)',
                              transition: 'width 0.25s ease',
                            }}
                          />
                        </div>
                        <div className="mono" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--forest-green)' }}>
                          {rateLabel}
                          {isSmile && Number(smileCoinRate) > 0 && item.usdtCost > 0 && (
                            <span style={{ display: 'block', fontSize: '0.67rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                              ${Number(item.usdtCost.toFixed(4))}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: 8 }}>
            <button type="button" className="neu-btn" onClick={onBack}>Cancel</button>
            <button type="submit" className="neu-btn pink-btn" disabled={saving}>
              {saving ? '⏳ Saving...' : '💾 Save Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
