import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminRequest } from '../../api/admin';
import { useToast } from '../../context/ToastContext';

export default function AdminTopixTab({ onUnauthorized, onBalanceChecked }) {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [outboundIp, setOutboundIp] = useState('');
  const [checkingIp, setCheckingIp] = useState(false);
  const [smileStatus, setSmileStatus] = useState(null);
  const [smileBalance, setSmileBalance] = useState(null);
  const [games, setGames] = useState([]);

  const [testGameId, setTestGameId] = useState('');
  const [testPlayerId, setTestPlayerId] = useState('');
  const [testZoneId, setTestZoneId] = useState('');
  const [verifyOutput, setVerifyOutput] = useState(null);

  const [denomCode, setDenomCode] = useState('');
  const [denomOutput, setDenomOutput] = useState('Select a game above and click "Fetch Live Prices" to query Topix wholesale rates.');
  const [fetchingDenoms, setFetchingDenoms] = useState(false);

  const [smileRegion, setSmileRegion] = useState('br');
  const [smileProduct, setSmileProduct] = useState('mobilelegends');
  const [smileFetchedPacks, setSmileFetchedPacks] = useState([]);
  const [smileOutput, setSmileOutput] = useState('Enter a Smile.One product code (e.g. mobilelegends) and click "Fetch Product List".');
  const [fetchingSmile, setFetchingSmile] = useState(false);
  const [smileUserId, setSmileUserId] = useState('');
  const [smileZoneId, setSmileZoneId] = useState('');
  const [smileVerifyOutput, setSmileVerifyOutput] = useState(null);

  const loadInfo = useCallback(async () => {
    try {
      const [st, smSt, gRes] = await Promise.all([
        adminRequest('/api/topix/status', {}, { onUnauthorized }),
        adminRequest('/api/admin/smileone/status', {}, { onUnauthorized }),
        adminRequest('/api/admin/games', {}, { onUnauthorized }),
      ]);
      if (st) setStatus(st);
      if (smSt) setSmileStatus(smSt);
      if (gRes?.success && Array.isArray(gRes.games)) {
        const sorted = [...gRes.games].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
        setGames(sorted);
        if (sorted.length > 0) {
          setTestGameId((prev) => prev || sorted[0].id);
          setDenomCode((prev) => prev || sorted[0].topixGameCode || sorted[0].id);
        }
      }
    } catch {
      // Ignore
    }
  }, [onUnauthorized]);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  async function handleCheckOutboundIp() {
    setCheckingIp(true);
    try {
      const res = await adminRequest('/api/admin/outbound-ip', {}, { onUnauthorized });
      if (res?.success && res.ip) {
        setOutboundIp(res.ip);
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(res.ip).catch(() => {});
        }
        showToast(`Server Outbound IP: ${res.ip} (copied!)`, 'pink');
      } else {
        showToast(res?.error || 'Could not fetch server outbound IP', 'error');
      }
    } catch {
      showToast('Failed to query server outbound IP', 'error');
    } finally {
      setCheckingIp(false);
    }
  }

  async function handleCheckBalance() {
    try {
      showToast('Checking live Topix API balance...', 'pink');
      const res = await adminRequest('/api/topix/balance', {}, { onUnauthorized });
      if (res.success) {
        showToast(`Topix Balance: ${res.balance} USD`, 'pink');
        onBalanceChecked?.(Number(res.balance));
      }
    } catch {
      showToast('Balance query error', 'error');
    }
  }

  async function handleCheckSmileBalance() {
    try {
      showToast(`Checking live Smile.One (${smileRegion.toUpperCase()}) Smile Coins...`, 'pink');
      const res = await adminRequest(`/api/admin/smileone/balance?region=${encodeURIComponent(smileRegion)}`, {}, { onUnauthorized });
      if (res.success) {
        setSmileBalance(res.balance);
        showToast(`Smile.One (${smileRegion.toUpperCase()}) Balance: ${res.balance} Smile Coins`, 'pink');
      } else {
        showToast(res.error || 'Could not query Smile.One balance', 'error');
      }
    } catch {
      showToast('Smile.One balance query error', 'error');
    }
  }

  async function handleFetchSmileProducts() {
    const clean = String(smileProduct || '').trim();
    if (!clean) return showToast('Enter a Smile.One product code first', 'error');
    setFetchingSmile(true);
    setSmileOutput(`Querying Smile.One (${smileRegion.toUpperCase()}) /smilecoin/api/productlist for "${clean}"...`);
    try {
      const res = await adminRequest(
        '/api/admin/smileone/products',
        { method: 'POST', body: { product: clean, region: smileRegion } },
        { onUnauthorized }
      );
      if (res?.success) {
        const list = Array.isArray(res.products) ? res.products : [];
        setSmileFetchedPacks(list);
        setSmileOutput(`// Fetched ${clean} (${smileRegion.toUpperCase()}) — ${list.length} packs at ${new Date().toLocaleTimeString()}\n${JSON.stringify(list.length > 0 ? list : res.raw, null, 2)}`);
        showToast(`Fetched ${list.length} packs from Smile.One (${smileRegion.toUpperCase()})`, 'pink');
      } else {
        setSmileFetchedPacks([]);
        setSmileOutput(`Error: ${res?.error || 'Could not fetch product list'}`);
      }
    } catch {
      setSmileOutput('Error querying Smile.One product list.');
    } finally {
      setFetchingSmile(false);
    }
  }

  async function handleVerifySmileRole(e) {
    e.preventDefault();
    setSmileVerifyOutput({ loading: true, text: `Calling Smile.One (${smileRegion.toUpperCase()}) /smilecoin/api/getrole...` });
    try {
      const res = await adminRequest(
        '/api/admin/smileone/verify-id',
        {
          method: 'POST',
          body: {
            product: smileProduct.trim() || 'mobilelegends',
            userid: smileUserId.trim(),
            zoneid: smileZoneId.trim(),
            region: smileRegion,
          },
        },
        { onUnauthorized }
      );
      if (res?.success) {
        setSmileVerifyOutput({
          ok: true,
          text: `✓ Validated via Smile.One • IGN: ${res.username}${res.zone ? ` • Zone: ${res.zone}` : ''}`,
        });
      } else {
        setSmileVerifyOutput({ ok: false, text: `❌ ${res?.error || 'Player not found'}` });
      }
    } catch {
      setSmileVerifyOutput({ ok: false, text: 'Smile.One verification error' });
    }
  }

  async function handleVerifyTest(e) {
    e.preventDefault();
    setVerifyOutput({ loading: true, text: 'Calling Topix /checkid endpoint...' });
    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 12000);
      const res = await fetch('/api/verify-id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ gameId: testGameId, playerId: testPlayerId.trim(), zoneId: testZoneId.trim() }),
      });
      clearTimeout(tid);
      const data = await res.json();
      if (data.success && data.player) {
        setVerifyOutput({
          ok: true,
          text: `✓ Validated via Topix • IGN: ${data.player.ign} • Server: ${data.player.region}`,
        });
      } else {
        setVerifyOutput({ ok: false, text: `❌ ${data.error || 'Player ID not found'}` });
      }
    } catch (err) {
      setVerifyOutput({
        ok: false,
        text: err.name === 'AbortError' ? '⏱ Verification timed out after 12s' : 'Verification test error',
      });
    }
  }

  async function handleFetchDenoms() {
    if (!denomCode) return showToast('Please select a game first', 'error');
    setFetchingDenoms(true);
    setDenomOutput(`Querying Topix /topix_api_denominations for ${denomCode}...`);
    try {
      const data = await adminRequest(`/api/topix/denominations/${encodeURIComponent(denomCode)}`, {}, { onUnauthorized });
      if (data?.success && data.denominations) {
        const d = data.denominations;
        const rawMsg = String(d.message || d.error || d.detail || '');
        const rateLimited = Number(d.code) === 429 || /rate\s*limit|too\s*many/i.test(rawMsg);
        if (rateLimited) {
          setDenomOutput(`⚠️ Rate limit reached: ${rawMsg || 'Too many requests'}\n\n${JSON.stringify(d, null, 2)}`);
          showToast('Topix API rate limit hit — wait before retrying', 'error');
        } else {
          setDenomOutput(`// Fetched ${denomCode} at ${new Date().toLocaleTimeString()}\n${JSON.stringify(d, null, 2)}`);
          showToast(`Fetched wholesale prices for ${denomCode}`, 'pink');
        }
      } else {
        setDenomOutput(data?.error ? `Error: ${data.error}` : 'Could not load denominations.');
      }
    } catch {
      setDenomOutput('Error querying denominations.');
    } finally {
      setFetchingDenoms(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="admin-card">
        <div className="admin-card-head">
          <h3>🌐 Topix Wholesale Gateway</h3>
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
            <button type="button" className="neu-btn" disabled={checkingIp} onClick={handleCheckOutboundIp}>
              {checkingIp ? '⏳ Checking IP...' : '📡 Check Server IP'}
            </button>
            <button type="button" className="neu-btn pink-btn" onClick={handleCheckBalance}>
              💰 Check Live Topix Balance
            </button>
          </div>
        </div>
        <div className="subpage-grid-4">
          <div className="stat-tile">
            <span className="stat-tile-label">Configured Domain</span>
            <span style={{ fontWeight: 700 }}>{status?.domain || '-'}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-label">Order Prefix</span>
            <span style={{ fontWeight: 700 }}>{status?.prefix || '-'}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-label">Gateway Mode</span>
            <span style={{ fontWeight: 700 }}>{status?.configured ? '🟢 Configured (Live)' : '🟡 Demo / Sandbox'}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-label">Server Outbound IP</span>
            <span className="mono" style={{ fontWeight: 700 }}>
              {outboundIp || 'Click "Check Server IP"'}
            </span>
          </div>
        </div>
      </div>

      <div className="subpage-grid-2">
        <div className="admin-card">
          <div className="admin-card-head">
            <h3>🧪 Player ID Check Tester</h3>
          </div>
          <form className="subpage-form" onSubmit={handleVerifyTest}>
            <div>
              <label>Game</label>
              <select className="subpage-select" value={testGameId} onChange={(e) => setTestGameId(e.target.value)}>
                {games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.topixGameCode || g.id})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>Player ID</label>
              <input className="subpage-input" value={testPlayerId} onChange={(e) => setTestPlayerId(e.target.value)} required />
            </div>
            <div>
              <label>Zone / Server ID (if required)</label>
              <input className="subpage-input" value={testZoneId} onChange={(e) => setTestZoneId(e.target.value)} />
            </div>
            <button type="submit" className="neu-btn primary-btn">Test Verification</button>
          </form>
          {verifyOutput && (
            <div
              style={{
                marginTop: '0.85rem',
                fontSize: '0.84rem',
                fontWeight: 700,
                color: verifyOutput.loading ? 'var(--text-muted)' : verifyOutput.ok ? '#059669' : '#DC2626',
              }}
            >
              {verifyOutput.text}
            </div>
          )}
        </div>

        <div className="admin-card">
          <div className="admin-card-head">
            <h3>🔍 Wholesale Denominations Inspector</h3>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
            <select
              className="subpage-select"
              style={{ flex: 1 }}
              value={denomCode}
              onChange={(e) => setDenomCode(e.target.value)}
            >
              {games.map((g) => (
                <option key={g.id} value={g.topixGameCode || g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button type="button" className="neu-btn pink-btn" disabled={fetchingDenoms} onClick={handleFetchDenoms}>
              {fetchingDenoms ? '⏳ Fetching...' : 'Fetch Live Prices'}
            </button>
          </div>
          <pre
            className="mono"
            style={{
              background: 'var(--butter-cream-bg)',
              padding: '0.9rem',
              borderRadius: 10,
              fontSize: '0.76rem',
              maxHeight: 240,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {denomOutput}
          </pre>
        </div>
      </div>

      {/* Smile.One Secondary Gateway Section */}
      <div className="admin-card">
        <div className="admin-card-head">
          <h3>😊 Smile.One Reseller Gateway (smile.one)</h3>
          <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="subpage-select"
              style={{ width: 'auto', minWidth: 185 }}
              value={smileRegion}
              onChange={(e) => setSmileRegion(e.target.value)}
            >
              <option value="br">Brazil (BRL - /br)</option>
              <option value="ph">Philippines (PHP - /ph)</option>
            </select>
            <button type="button" className="neu-btn pink-btn" onClick={handleCheckSmileBalance}>
              🪙 Check Smile Coin Balance
            </button>
          </div>
        </div>
        <div className="subpage-grid-3">
          <div className="stat-tile">
            <span className="stat-tile-label">Endpoint Host</span>
            <span style={{ fontWeight: 700 }}>{smileStatus?.baseUrl || 'https://www.smile.one'}</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-label">Merchant UID / Email</span>
            <span style={{ fontWeight: 700 }}>
              {smileStatus?.uid ? `${smileStatus.uid} (${smileStatus.emailMasked || ''})` : 'Not Set'}
            </span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-label">Gateway Mode / Balance</span>
            <span style={{ fontWeight: 700 }}>
              {smileStatus?.configured
                ? `🟢 Configured${smileBalance !== null ? ` • ${smileBalance} SC` : ''}`
                : '⚪ Add SMILEONE_* to .env'}
            </span>
          </div>
        </div>
      </div>

      <div className="subpage-grid-2">
        <div className="admin-card">
          <div className="admin-card-head">
            <h3>🧪 Smile.One Role Verification (/getrole)</h3>
          </div>
          <form className="subpage-form" onSubmit={handleVerifySmileRole}>
            <div>
              <label>Smile.One Product Code</label>
              <input
                className="subpage-input"
                placeholder="mobilelegends"
                value={smileProduct}
                onChange={(e) => setSmileProduct(e.target.value)}
                required
              />
            </div>
            <div>
              <label>Player ID (userid)</label>
              <input className="subpage-input" value={smileUserId} onChange={(e) => setSmileUserId(e.target.value)} required />
            </div>
            <div>
              <label>Zone / Server ID (zoneid)</label>
              <input className="subpage-input" value={smileZoneId} onChange={(e) => setSmileZoneId(e.target.value)} />
            </div>
            <button type="submit" className="neu-btn primary-btn">Test Smile.One Role</button>
          </form>
          {smileVerifyOutput && (
            <div
              style={{
                marginTop: '0.85rem',
                fontSize: '0.84rem',
                fontWeight: 700,
                color: smileVerifyOutput.loading ? 'var(--text-muted)' : smileVerifyOutput.ok ? '#059669' : '#DC2626',
              }}
            >
              {smileVerifyOutput.text}
            </div>
          )}
        </div>

        <div className="admin-card">
          <div className="admin-card-head">
            <h3>📦 Smile.One Product Catalog (/productlist)</h3>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
            <input
              className="subpage-input"
              style={{ flex: 1 }}
              placeholder="e.g. mobilelegends, freefire, pubgm"
              value={smileProduct}
              onChange={(e) => setSmileProduct(e.target.value)}
            />
            <button type="button" className="neu-btn pink-btn" disabled={fetchingSmile} onClick={handleFetchSmileProducts}>
              {fetchingSmile ? '⏳ Fetching...' : 'Fetch Product List'}
            </button>
            {smileFetchedPacks.length > 0 && (
              <button
                type="button"
                className="neu-btn primary-btn"
                onClick={() => {
                  const clean = String(smileProduct || 'mobilelegends').trim().toLowerCase();
                  const slug = `${clean}_${smileRegion}`.replace(/[^a-z0-9_-]/g, '');
                  const titleBase = clean === 'mobilelegends'
                    ? `Mobile Legends (${smileRegion === 'br' ? 'Brazil' : 'PH'})`
                    : `${clean.toUpperCase()} (${smileRegion.toUpperCase()})`;
                  navigate('/admin/products/new', {
                    state: {
                      prefill: {
                        prodForm: {
                          id: slug,
                          name: titleBase,
                          category: 'Games',
                          isTrending: false,
                          apiProvider: 'smileone',
                          smileRegion,
                          publisher: 'Official Publisher',
                          type: clean === 'mobilelegends' ? 'Player ID + Zone ID' : 'Player ID Top-Up',
                          topixGameCode: clean,
                          currencyName: 'Diamonds 💎',
                          badge: 'Popular',
                          requiresZone: clean === 'mobilelegends',
                        },
                        pkgRows: smileFetchedPacks.map((item, idx) => ({
                          id: `${slug}-s${idx + 1}`,
                          name: item.spu || `Pack #${item.id}`,
                          denom: String(item.id),
                          amount: parseInt(String(item.spu || '').replace(/[^0-9]/g, ''), 10) || (idx + 1),
                          coinRate: Number(item.price) > 0 ? Number(item.price) : 1,
                          rawPrice: Number(item.price) > 0 ? Number(item.price) : 1,
                        })),
                      },
                    },
                  });
                }}
              >
                ➕ Create Product ({smileFetchedPacks.length} Packs)
              </button>
            )}
          </div>
          <pre
            className="mono"
            style={{
              background: 'var(--butter-cream-bg)',
              padding: '0.9rem',
              borderRadius: 10,
              fontSize: '0.76rem',
              maxHeight: 240,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
            }}
          >
            {smileOutput}
          </pre>
        </div>
      </div>
    </div>
  );
}
