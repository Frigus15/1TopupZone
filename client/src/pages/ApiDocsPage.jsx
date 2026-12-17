import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ApiKeysSection from '../components/ApiKeysSection';
import '../styles/subpages.css';

export default function ApiDocsPage() {
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://1topupzone.com';
  const baseUrl = `${origin}/api/v1`;

  const [testApiKey, setTestApiKey] = useState('');
  const [testAction, setTestAction] = useState('balance');
  const [testGameId, setTestGameId] = useState('mlbb');
  const [testPlayerId, setTestPlayerId] = useState('');
  const [testZoneId, setTestZoneId] = useState('');
  const [testOrderId, setTestOrderId] = useState('');
  const [testing, setTesting] = useState(false);
  const [testOutput, setTestOutput] = useState('');

  async function copyCode(text, label = 'Snippet') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied!`, 'success');
    } catch {
      showToast('Copy failed — please copy manually.', 'warning');
    }
  }

  async function runLiveTest(e) {
    e.preventDefault();
    const key = testApiKey.trim();
    if (!key) {
      return showToast('Paste your tz_live_... API key first', 'error');
    }
    setTesting(true);
    setTestOutput('Sending request...');
    try {
      let url = `${baseUrl}/balance`;
      const opts = {
        method: 'GET',
        headers: {
          'X-API-Key': key,
          'Content-Type': 'application/json',
        },
      };
      if (testAction === 'games') {
        url = `${baseUrl}/games`;
      } else if (testAction === 'game') {
        url = `${baseUrl}/games/${encodeURIComponent(testGameId.trim() || 'mlbb')}`;
      } else if (testAction === 'checkid') {
        url = `${baseUrl}/check-id`;
        opts.method = 'POST';
        opts.body = JSON.stringify({
          gameId: testGameId.trim(),
          playerId: testPlayerId.trim(),
          zoneId: testZoneId.trim() || undefined,
        });
      } else if (testAction === 'order') {
        url = `${baseUrl}/orders/${encodeURIComponent(testOrderId.trim())}`;
      }

      const res = await fetch(url, opts);
      const data = await res.json().catch(() => ({ rawStatus: res.status }));
      setTestOutput(JSON.stringify({ httpStatus: res.status, ...data }, null, 2));
    } catch (err) {
      setTestOutput(`Network error: ${err.message}`);
    } finally {
      setTesting(false);
    }
  }

  const endpoints = [
    {
      method: 'GET',
      path: '/balance',
      title: 'Check Account Balance & Tier',
      desc: 'Returns your current USDT wallet balance and active pricing tier (standard or reseller).',
      curl: `curl -X GET "${baseUrl}/balance" \\\n  -H "X-API-Key: YOUR_API_KEY"`,
      response: `{
  "success": true,
  "account": {
    "id": "USR-1024",
    "username": "partner_store",
    "role": "Reseller",
    "pricingTier": "reseller",
    "walletBalance": 125.50,
    "currency": "USDT"
  }
}`,
    },
    {
      method: 'GET',
      path: '/games',
      title: 'List Active Games & Packages',
      desc: 'Fetches all active games, packages, input field schemas (userid/serverid/charname), and your tier pricing. Supports ?category= and ?search=. Single game: GET /api/v1/games/:id.',
      curl: `curl -X GET "${baseUrl}/games" \\\n  -H "X-API-Key: YOUR_API_KEY"`,
      response: `{
  "success": true,
  "pricingTier": "reseller",
  "total": 232,
  "games": [
    {
      "id": "mlbb",
      "name": "Mobile Legends",
      "requiresZone": true,
      "requiredFields": ["userid", "serverid"],
      "packages": [
        { "id": "mlbb-86", "name": "86 Diamonds", "denom": "86", "price": 1.25 }
      ]
    }
  ]
}`,
    },
    {
      method: 'POST',
      path: '/check-id',
      title: 'Verify In-Game Player ID',
      desc: 'Validates Player ID + Zone/Server ID against the publisher server and returns the live in-game nickname (IGN).',
      curl: `curl -X POST "${baseUrl}/check-id" \\\n  -H "X-API-Key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"gameId":"mlbb","playerId":"123456789","zoneId":"1234"}'`,
      response: `{
  "success": true,
  "verified": true,
  "player": {
    "gameId": "mlbb",
    "playerId": "123456789",
    "zoneId": "1234",
    "ign": "PlayerOne",
    "region": "Official Publisher Server"
  }
}`,
    },
    {
      method: 'POST',
      path: '/orders',
      title: 'Create Instant Top-Up Order',
      desc: 'Atomically debits your wallet, dispatches the order, and automatically refunds on immediate gateway rejection. Pass a unique "reference" to prevent duplicate orders on retries, plus an optional "webhookUrl".',
      curl: `curl -X POST "${baseUrl}/orders" \\\n  -H "X-API-Key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "gameId": "mlbb",\n    "packId": "mlbb-86",\n    "playerId": "123456789",\n    "zoneId": "1234",\n    "reference": "PARTNER-ORD-1001",\n    "webhookUrl": "https://yoursite.com/webhook/topup"\n  }'`,
      response: `{
  "success": true,
  "message": "Top-up successfully automated and delivered!",
  "order": {
    "orderId": "1TOPUPZONE849201ABC",
    "externalRef": "PARTNER-ORD-1001",
    "gameId": "mlbb",
    "packageTitle": "86 Diamonds",
    "amount": 1.25,
    "status": "Completed"
  },
  "walletBalance": 124.25
}`,
    },
    {
      method: 'GET',
      path: '/orders/:identifier',
      title: 'Track Order Status & Voucher PIN',
      desc: 'Queries live status by 1TopupZone orderId or your partner reference. Automatically polls upstream status when still Processing.',
      curl: `curl -X GET "${baseUrl}/orders/PARTNER-ORD-1001" \\\n  -H "X-API-Key: YOUR_API_KEY"`,
      response: `{
  "success": true,
  "order": {
    "orderId": "1TOPUPZONE849201ABC",
    "externalRef": "PARTNER-ORD-1001",
    "status": "Completed",
    "voucher": null,
    "sn": null
  }
}`,
    },
  ];

  const webhookVerifyCode = `const crypto = require('crypto');

function verifyWebhookSignature(rawBody, signatureHeader, webhookSecret) {
  const expected = 'sha256=' + crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(expected),
    Buffer.from(String(signatureHeader || ''))
  );
}`;

  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>1TopupZone API Service</h1>
          <p>
            Integrate 1TopupZone directly into your storefront, Discord/Telegram bot, or reseller panel with instant wallet billing, IP allowlisting, and signed webhooks.
          </p>
        </div>
        {user ? (
          <div className="stat-tile" style={{ padding: '0.65rem 1.1rem' }}>
            <span className="stat-tile-label">Signed In As</span>
            <strong>{user.username} ({user.role || 'Customer'})</strong>
          </div>
        ) : (
          <button type="button" className="neu-btn pink-btn" onClick={() => openAuthModal('login')}>
            Sign In to Create API Key
          </button>
        )}
      </div>

      {user ? (
        <ApiKeysSection />
      ) : (
        <div className="page-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <h2>Generate Your API Key</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 4 }}>
              Sign in or create a free 1TopupZone account to generate API keys, configure IP whitelists, and receive signed webhooks.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button type="button" className="neu-btn pink-btn" onClick={() => openAuthModal('login')}>
              Sign In
            </button>
            <button type="button" className="neu-btn" onClick={() => openAuthModal('register')}>
              Create Account
            </button>
          </div>
        </div>
      )}

      {/* Overview & Auth Card */}
      <div className="page-card">
        <h2>Base URL &amp; Authentication</h2>
        <div className="subpage-grid-2" style={{ marginTop: '0.75rem' }}>
          <div className="stat-tile">
            <span className="stat-tile-label">REST Base URL</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <code className="mono" style={{ fontSize: '0.84rem', wordBreak: 'break-all' }}>{baseUrl}</code>
              <button type="button" className="action-btn-sm" onClick={() => copyCode(baseUrl, 'Base URL')}>
                Copy
              </button>
            </div>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-label">Auth Header &amp; Rate Limit</span>
            <p style={{ fontSize: '0.82rem', marginTop: 4 }}>
              Send <code className="mono">X-API-Key: tz_live_...</code> (or{' '}
              <code className="mono">Authorization: Bearer tz_live_...</code>). Limit: <strong>120 req/min</strong>.
            </p>
          </div>
        </div>
      </div>

      {/* Live API Tester */}
      <div className="page-card">
        <h2>Live Endpoint Tester</h2>
        <form onSubmit={runLiveTest} className="subpage-form" style={{ marginTop: '0.75rem' }}>
          <div className="subpage-grid-2">
            <div>
              <label>Your API Key (never saved on server)</label>
              <input
                type="password"
                className="subpage-input"
                placeholder="tz_live_..."
                value={testApiKey}
                onChange={(e) => setTestApiKey(e.target.value)}
                required
              />
            </div>
            <div>
              <label>Endpoint</label>
              <select className="subpage-select" value={testAction} onChange={(e) => setTestAction(e.target.value)}>
                <option value="balance">GET /balance</option>
                <option value="games">GET /games</option>
                <option value="game">GET /games/:id</option>
                <option value="checkid">POST /check-id</option>
                <option value="order">GET /orders/:identifier</option>
              </select>
            </div>
          </div>

          {(testAction === 'game' || testAction === 'checkid') && (
            <div className="subpage-grid-2">
              <div>
                <label>Game ID</label>
                <input
                  className="subpage-input"
                  value={testGameId}
                  onChange={(e) => setTestGameId(e.target.value)}
                  placeholder="mlbb"
                />
              </div>
              {testAction === 'checkid' && (
                <div>
                  <label>Player ID &amp; Optional Zone ID</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="subpage-input"
                      value={testPlayerId}
                      onChange={(e) => setTestPlayerId(e.target.value)}
                      placeholder="Player ID"
                    />
                    <input
                      className="subpage-input"
                      value={testZoneId}
                      onChange={(e) => setTestZoneId(e.target.value)}
                      placeholder="Zone ID"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {testAction === 'order' && (
            <div>
              <label>Order ID or Partner Reference</label>
              <input
                className="subpage-input"
                value={testOrderId}
                onChange={(e) => setTestOrderId(e.target.value)}
                placeholder="1TOPUPZONE... or PARTNER-ORD-1001"
                required
              />
            </div>
          )}

          <div>
            <button type="submit" className="neu-btn pink-btn" disabled={testing}>
              {testing ? 'Calling API...' : 'Send Live Request'}
            </button>
          </div>
        </form>

        {testOutput && (
          <pre
            className="mono"
            style={{
              marginTop: '0.85rem',
              padding: '0.9rem',
              borderRadius: 12,
              background: 'rgba(20, 21, 24, 0.94)',
              color: '#f4f4f5',
              fontSize: '0.76rem',
              maxHeight: 280,
              overflow: 'auto',
            }}
          >
            {testOutput}
          </pre>
        )}
      </div>

      {/* Endpoint Reference */}
      {endpoints.map((ep) => (
        <div key={ep.path} className="page-card">
          <div className="dash-card-head">
            <div>
              <span className="status-badge" style={{ marginRight: 8 }}>{ep.method}</span>
              <code className="mono" style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                /api/v1{ep.path}
              </code>
            </div>
            <button type="button" className="action-btn-sm" onClick={() => copyCode(ep.curl, `${ep.path} cURL`)}>
              Copy cURL
            </button>
          </div>
          <h3 style={{ marginTop: '0.5rem', fontSize: '1rem' }}>{ep.title}</h3>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 4 }}>{ep.desc}</p>

          <div className="subpage-grid-2" style={{ marginTop: '0.75rem' }}>
            <div>
              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)' }}>Example Request</span>
              <pre
                className="mono"
                style={{
                  marginTop: 4,
                  padding: '0.8rem',
                  borderRadius: 12,
                  background: '#16171a',
                  color: '#f4f4f5',
                  fontSize: '0.74rem',
                  overflowX: 'auto',
                }}
              >
                {ep.curl}
              </pre>
            </div>
            <div>
              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-muted)' }}>Sample Response</span>
              <pre
                className="mono"
                style={{
                  marginTop: 4,
                  padding: '0.8rem',
                  borderRadius: 12,
                  background: '#16171a',
                  color: '#d1fae5',
                  fontSize: '0.74rem',
                  overflowX: 'auto',
                }}
              >
                {ep.response}
              </pre>
            </div>
          </div>
        </div>
      ))}

      {/* Webhooks Guide */}
      <div className="page-card">
        <div className="dash-card-head">
          <h2>Order Webhooks (HMAC-SHA256)</h2>
          <button type="button" className="action-btn-sm" onClick={() => copyCode(webhookVerifyCode, 'Verifier')}>
            Copy Verifier
          </button>
        </div>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 6 }}>
          When an order finishes, fails, or is refunded, 1TopupZone sends a POST JSON payload to your configured{' '}
          <code className="mono">webhookUrl</code> with headers{' '}
          <code className="mono">X-1TopupZone-Event</code> (<code className="mono">order.completed</code>,{' '}
          <code className="mono">order.failed</code>, <code className="mono">order.refunded</code>) and{' '}
          <code className="mono">X-1TopupZone-Signature</code> (<code className="mono">sha256=&lt;hmac&gt;</code>).
        </p>
        <pre
          className="mono"
          style={{
            marginTop: '0.75rem',
            padding: '0.85rem',
            borderRadius: 12,
            background: '#16171a',
            color: '#f4f4f5',
            fontSize: '0.76rem',
            overflowX: 'auto',
          }}
        >
          {webhookVerifyCode}
        </pre>
      </div>
    </div>
  );
}
