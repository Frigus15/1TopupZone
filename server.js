const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const https = require('https');
const http = require('http');

// Load environment variables from .env if present
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  envContent.split('\n').forEach(line => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const idx = trimmed.indexOf('=');
      if (idx > -1) {
        const key = trimmed.substring(0, idx).trim();
        const val = trimmed.substring(idx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = val.replace(/^["']|["']$/g, '');
        }
      }
    }
  });
}

const db = require('./data/db');
const cryptoVerifier = require('./services/cryptoVerifier');
const smileOne = require('./services/smileOne');

function getConfiguredCryptoNetworks(settings = {}) {
  const addrs = settings.deposit_addresses || {};
  const list = [];
  const cfg = cryptoVerifier.NETWORK_CONFIGS.BEP20;
  const rawAddr = String(addrs[cfg.settingField] || '').trim();
  if (rawAddr) {
    const check = cryptoVerifier.validateWalletAddress('BEP20', rawAddr);
    if (check.valid) {
      list.push({
        key: cfg.key,
        label: cfg.label,
        chainName: cfg.chainName,
        address: check.normalized,
        tokenSymbol: cfg.tokenSymbol,
        confirmationsRequired: cfg.minConfirmations
      });
    }
  }
  return list;
}

// Topix Reseller API Configuration
const TOPIX_CONFIG = {
  baseUrl: process.env.TOPIX_BASE_URL || 'https://api.topix.one',
  apiKey: process.env.TOPIX_API_KEY || '',
  domain: process.env.TOPIX_DOMAIN || 'https://1topupzone.com',
  webhookSecret: process.env.TOPIX_WEBHOOK_SECRET || '',
  prefix: process.env.TOPIX_PREFIX || '1TOPUPZONE'
};

// Admin Credentials & Email Allowlist
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || (IS_PRODUCTION ? '' : 'admin1topup');

function getAllowedAdminEmails() {
  return new Set(
    String(process.env.ADMIN_EMAIL || '')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function isAuthorizedAdminEmail(email) {
  if (!email) return false;
  const allowed = getAllowedAdminEmails();
  if (allowed.size === 0) return false;
  return allowed.has(String(email).trim().toLowerCase());
}

function timingSafeCompareText(a, b) {
  if (!a || !b) return false;
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function verifyAdminCredential(inputPassword) {
  if (!inputPassword) return false;
  await db.ensureReady();
  const savedHash = await db.getSetting('admin_password_hash');
  const savedSalt = await db.getSetting('admin_password_salt');
  if (savedHash && savedSalt) {
    return db.verifySecret(inputPassword, savedHash, savedSalt);
  }
  const legacySaved = await db.getSetting('admin_password');
  if (legacySaved && typeof legacySaved === 'string' && legacySaved.length >= 6) {
    if (timingSafeCompareText(inputPassword, legacySaved)) {
      // Auto-upgrade legacy plaintext DB setting to salted scrypt hash
      const { salt, hash } = db.hashSecret(legacySaved);
      await db.setSetting('admin_password_hash', hash);
      await db.setSetting('admin_password_salt', salt);
      await db.setSetting('admin_password', null);
      return true;
    }
    return false;
  }
  return timingSafeCompareText(inputPassword, ADMIN_PASSWORD);
}

// Map internal game IDs to Topix game codes
const TOPIX_GAME_MAP = {
  freefire: 'freefire_bd',
  pubg: 'pubgm',
  mlbb: 'mlbb',
  hok: 'hok',
  bloodstrike: 'bloodstrike',
  fcmobile: 'eafcmobile_sg',
  valorant: 'valorant_sg',
  genshin: 'genshin_un'
};

// Order ID Generator: 1TOPUPZONE + 7 numbers + 3 uppercase characters (e.g. 1TOPUPZONE2381683MSN)
function generate1TopupZoneOrderId() {
  const digits = Math.floor(1000000 + Math.random() * 9000000);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 3; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `1TOPUPZONE${digits}${suffix}`;
}

function generateTopixReference() {
  return generate1TopupZoneOrderId();
}

// Customer-facing order sanitizer (100% white-label: removes supplier & gateway internal identifiers)
function sanitizeOrderForCustomer(order) {
  if (!order) return order;
  const obj = typeof order.toObject === 'function' ? order.toObject() : { ...order };
  delete obj.topixOrderId;
  delete obj.topixStatus;
  delete obj.userId;
  delete obj.webhookSecret;
  delete obj.apiKeyId;
  delete obj.__v;
  delete obj._id;
  return obj;
}

function getNormalizedClientIp(req) {
  const raw = req.ip || req.socket?.remoteAddress || '';
  return String(raw).split(',')[0].trim().replace(/^::ffff:/i, '');
}

function ipv4ToInt(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return null;
  let val = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    val = (val << 8) + n;
  }
  return val >>> 0;
}

function isIpAllowedForKey(clientIp, allowedIps = []) {
  if (!Array.isArray(allowedIps) || allowedIps.length === 0) return true;
  const cleanClient = String(clientIp || '').trim().replace(/^::ffff:/i, '');
  if (!cleanClient) return false;
  for (const entry of allowedIps) {
    const rule = String(entry || '').trim().replace(/^::ffff:/i, '');
    if (!rule) continue;
    if (rule === cleanClient) return true;
    if (rule.includes('/')) {
      const [base, prefixStr] = rule.split('/');
      const prefix = Number(prefixStr);
      const baseInt = ipv4ToInt(base);
      const clientInt = ipv4ToInt(cleanClient);
      if (baseInt !== null && clientInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
        const mask = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
        if ((baseInt & mask) === (clientInt & mask)) return true;
      }
    }
  }
  return false;
}

function isSafeWebhookUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    const ipv4 = ipv4ToInt(host);
    if (ipv4 !== null) {
      const a = (ipv4 >>> 24) & 255;
      const b = (ipv4 >>> 16) & 255;
      if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function buildWebhookEventName(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'completed') return 'order.completed';
  if (s === 'refunded') return 'order.refunded';
  if (s === 'failed' || s === 'cancelled') return 'order.failed';
  return 'order.updated';
}

async function dispatchOrderWebhook(order, eventName = null) {
  try {
    if (!order || !order.webhookUrl || !isSafeWebhookUrl(order.webhookUrl)) return false;
    const urlObj = new URL(order.webhookUrl);
    const event = eventName || buildWebhookEventName(order.status);
    const payloadStr = JSON.stringify({
      event,
      timestamp: new Date().toISOString(),
      order: sanitizeOrderForCustomer(order)
    });
    const sig = order.webhookSecret
      ? `sha256=${crypto.createHmac('sha256', String(order.webhookSecret)).update(payloadStr).digest('hex')}`
      : '';
    const client = urlObj.protocol === 'https:' ? https : http;
    const ok = await new Promise((resolve) => {
      const req = client.request(
        {
          hostname: urlObj.hostname,
          port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
          path: `${urlObj.pathname}${urlObj.search}`,
          method: 'POST',
          timeout: 6000,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payloadStr),
            'User-Agent': '1TopupZone-Webhook/1.0',
            'X-1TopupZone-Event': event,
            ...(sig ? { 'X-1TopupZone-Signature': sig } : {})
          }
        },
        (res) => {
          res.resume();
          resolve(res.statusCode >= 200 && res.statusCode < 300);
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
      req.write(payloadStr);
      req.end();
    });
    if (ok && order.orderId) {
      db.updateOrder(order.orderId, { webhookDeliveredAt: new Date() }).catch(() => {});
    }
    return ok;
  } catch {
    return false;
  }
}

function getUpstreamMediaHost() {
  try {
    return new URL(TOPIX_CONFIG.baseUrl).hostname.toLowerCase();
  } catch {
    return 'api.topix.one';
  }
}

function isUpstreamMediaUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && (host === 'api.topix.one' || host === getUpstreamMediaHost());
  } catch {
    return false;
  }
}

// Customer-facing catalog sanitizer (hides upstream supplier URLs, codes & wholesale margins)
function sanitizeGameForCustomer(game, { isReseller = false } = {}) {
  if (!game) return game;
  const obj = typeof game.toObject === 'function' ? game.toObject() : { ...game };
  const safeId = encodeURIComponent(String(obj.id || '').trim());
  if (isUpstreamMediaUrl(obj.image)) {
    obj.image = `/api/media/game/${safeId}`;
  }
  if (isUpstreamMediaUrl(obj.coverArt)) {
    obj.coverArt = `/api/media/game/${safeId}?variant=cover`;
  }
  if (Array.isArray(obj.packages)) {
    obj.packages = obj.packages.map(pkg => {
      if (!pkg) return pkg;
      const p = { ...pkg };
      if (isReseller && p.resellerPrice !== undefined && p.resellerPrice !== null && Number(p.resellerPrice) > 0) {
        p.price = parseFloat(Number(p.resellerPrice).toFixed(2));
      }
      delete p.coinRate;
      delete p.rawPrice;
      delete p.rawUpdatedAt;
      delete p.basePrice;
      delete p.profitPercent;
      delete p.resellerPrice;
      delete p.resellerProfitPercent;
      return p;
    });
    if (obj.packages.length > 0) {
      obj.startingPrice = Math.min(...obj.packages.map(p => Number(p.price) || 0.99));
    }
  }
  if (isReseller) {
    obj.pricingTier = 'reseller';
  }
  delete obj.topixGameCode;
  delete obj.apiProvider;
  delete obj.smileRegion;
  delete obj._id;
  delete obj.__v;
  return obj;
}

function resolveStoreCategory(rawCategory, customCategories = []) {
  const clean = String(rawCategory || '').trim();
  if (!clean) return 'Games';
  const match = (customCategories || []).find(
    c => String(c || '').trim().toLowerCase() === clean.toLowerCase()
  );
  return match ? String(match).trim() : 'Games';
}

// Persistent HTTP/HTTPS connection pools for Topix API (eliminates cold TCP/TLS handshake per verify)
const topixHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 25, keepAliveMsecs: 30000 });
const topixHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 25, keepAliveMsecs: 30000 });

// Real-Time In-Memory Topix API Call Monitors (isolated buckets: Overview capped at 3, Price Sync keeps all games)
const TOPIX_OVERVIEW_HISTORY_LIMIT = 3;
const TOPIX_PRICESYNC_HISTORY_LIMIT = 200;
function getMonitorHistoryLimit(monitorGroup) {
  return monitorGroup === 'priceSync' ? TOPIX_PRICESYNC_HISTORY_LIMIT : TOPIX_OVERVIEW_HISTORY_LIMIT;
}
function createTopixMonitorBucket() {
  return {
    counts: { total: 0, ok: 0, rateLimited: 0, errors: 0, warnings: 0 },
    lastCall: null,
    lastRateLimit: null,
    lastIssue: null,
    recentCalls: []
  };
}
const topixMonitors = {
  overview: createTopixMonitorBucket(),
  priceSync: createTopixMonitorBucket(),
  catalogScan: createTopixMonitorBucket()
};

function sanitizeTopixMonitorMessage(rawMsg) {
  let text = String(rawMsg || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (TOPIX_CONFIG.apiKey && text.includes(TOPIX_CONFIG.apiKey)) {
    text = text.split(TOPIX_CONFIG.apiKey).join('[REDACTED]');
  }
  return text.slice(0, 220);
}

function recordTopixApiCall({ monitorGroup = 'overview', endpoint, val, httpStatus = null, retryAfterSec = null, durationMs = 0 }) {
  const bucket = topixMonitors[monitorGroup] || topixMonitors.overview;
  const apiCode = (val && val.code !== undefined && val.code !== null) ? Number(val.code) : null;
  const effectiveHttp = httpStatus !== null ? Number(httpStatus) : (Number.isFinite(apiCode) ? apiCode : null);
  const msg = sanitizeTopixMonitorMessage((val && (val.message || val.error || val.detail)) || '');
  const rawStatus = String((val && val.status) || '').toLowerCase();

  const isRateLimited =
    effectiveHttp === 429 ||
    apiCode === 429 ||
    /rate\s*limit|too\s*many|throttle/i.test(msg);

  const isTimeout =
    !isRateLimited &&
    (effectiveHttp === 504 || apiCode === 504 || /timed out|timeout|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(msg));

  const isGatewayOrAuthError =
    !isRateLimited &&
    !isTimeout &&
    (
      effectiveHttp >= 500 ||
      (Number.isFinite(apiCode) && apiCode >= 500) ||
      effectiveHttp === 401 ||
      effectiveHttp === 403 ||
      apiCode === 401 ||
      apiCode === 403 ||
      /invalid.*api.*key|unauthorized|forbidden|ip.*whitelist|ECONNREFUSED|ENOTFOUND|ECONNRESET|socket hang up/i.test(msg)
    );

  const isClientReject =
    !isRateLimited &&
    !isTimeout &&
    !isGatewayOrAuthError &&
    (
      (Number.isFinite(effectiveHttp) && effectiveHttp >= 400) ||
      (Number.isFinite(apiCode) && apiCode >= 400) ||
      rawStatus === 'error' ||
      rawStatus === 'failed'
    );

  let status = 'ok';
  if (isRateLimited) status = 'rate_limited';
  else if (isTimeout) status = 'timeout';
  else if (isGatewayOrAuthError) status = 'error';
  else if (isClientReject) status = 'warn';

  const entry = {
    id: `tpx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    endpoint: String(endpoint || '/unknown'),
    status,
    httpStatus: Number.isFinite(effectiveHttp) ? effectiveHttp : null,
    apiCode: Number.isFinite(apiCode) ? apiCode : null,
    latencyMs: Math.max(0, Math.round(Number(durationMs) || 0)),
    rateLimited: isRateLimited,
    retryAfterSec: Number.isFinite(Number(retryAfterSec)) && Number(retryAfterSec) > 0 ? Number(retryAfterSec) : null,
    message: msg || (status === 'ok' ? 'OK' : 'Upstream request issue')
  };

  bucket.counts.total += 1;
  if (status === 'ok') bucket.counts.ok += 1;
  else if (status === 'rate_limited') bucket.counts.rateLimited += 1;
  else if (status === 'warn') bucket.counts.warnings += 1;
  else bucket.counts.errors += 1;

  bucket.lastCall = entry;
  if (status === 'rate_limited') {
    bucket.lastRateLimit = entry;
    bucket.lastIssue = entry;
  } else if (status === 'timeout' || status === 'error') {
    bucket.lastIssue = entry;
  }

  bucket.recentCalls.unshift(entry);
  const limit = getMonitorHistoryLimit(monitorGroup);
  if (bucket.recentCalls.length > limit) {
    bucket.recentCalls.length = limit;
  }
}

function getTopixMonitorSnapshot(monitorGroup = 'overview') {
  const bucket = topixMonitors[monitorGroup] || topixMonitors.overview;
  const limit = getMonitorHistoryLimit(monitorGroup);
  const last = bucket.lastCall;
  const lastRl = bucket.lastRateLimit;
  let health = 'idle';
  if (!TOPIX_CONFIG.apiKey) {
    health = 'unconfigured';
  } else if (last) {
    const rlRecentlyActive = Boolean(
      lastRl &&
      (Date.now() - new Date(lastRl.timestamp).getTime()) < Math.max(60000, ((lastRl.retryAfterSec || 15) * 1000)) &&
      (!last || last.status !== 'ok' || new Date(last.timestamp).getTime() <= new Date(lastRl.timestamp).getTime())
    );
    if (last.rateLimited || rlRecentlyActive) {
      health = 'rate_limited';
    } else if (last.status === 'timeout' || last.status === 'error') {
      health = 'degraded';
    } else {
      health = 'healthy';
    }
  }
  return {
    configured: Boolean(TOPIX_CONFIG.apiKey),
    health,
    baseUrl: TOPIX_CONFIG.baseUrl,
    counts: { ...bucket.counts },
    lastCall: last,
    lastRateLimit: lastRl,
    lastIssue: bucket.lastIssue,
    recentCalls: bucket.recentCalls.slice(0, limit),
    serverTime: new Date().toISOString()
  };
}

// Topix API Helper (Direct Server POST JSON over HTTPS with keep-alive + timeout)
function topixPost(endpoint, payload, withKey = true, timeoutMs = 15000, { monitorGroup = 'overview' } = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const finish = (val, meta = {}) => {
      if (!settled) {
        settled = true;
        recordTopixApiCall({
          monitorGroup,
          endpoint,
          val,
          httpStatus: meta.httpStatus ?? (val && val._httpStatus) ?? null,
          retryAfterSec: meta.retryAfterSec ?? (val && val._retryAfterSec) ?? null,
          durationMs: Date.now() - startedAt
        });
        resolve(val);
      }
    };

    try {
      const body = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== null && v !== undefined));
      if (withKey && TOPIX_CONFIG.apiKey) {
        body.api_key = TOPIX_CONFIG.apiKey;
      }
      const data = JSON.stringify(body);
      const targetUrl = new URL(`${TOPIX_CONFIG.baseUrl}${endpoint}`);
      const isHttps = targetUrl.protocol === 'https:';
      const client = isHttps ? https : http;

      const req = client.request(targetUrl, {
        method: 'POST',
        agent: isHttps ? topixHttpsAgent : topixHttpAgent,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
          'Origin': TOPIX_CONFIG.domain,
          'User-Agent': '1Topupzone-Server-Gateway/2.0'
        }
      }, (res) => {
        let raw = '';
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          const retryHdr = parseInt(res.headers['retry-after'], 10);
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              Object.defineProperty(parsed, '_httpStatus', { value: res.statusCode, enumerable: false, configurable: true });
              if (Number.isFinite(retryHdr) && retryHdr > 0) {
                Object.defineProperty(parsed, '_retryAfterSec', { value: retryHdr, enumerable: false, configurable: true });
              }
            }
            finish(parsed);
          } catch (e) {
            const errObj = { code: res.statusCode, message: raw };
            Object.defineProperty(errObj, '_httpStatus', { value: res.statusCode, enumerable: false, configurable: true });
            if (Number.isFinite(retryHdr) && retryHdr > 0) {
              Object.defineProperty(errObj, '_retryAfterSec', { value: retryHdr, enumerable: false, configurable: true });
            }
            finish(errObj);
          }
        });
      });

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Topix gateway timed out after ${timeoutMs}ms`));
        finish({ code: 504, message: 'Verification gateway timed out. Please try again.' });
      });

      req.on('error', (err) => {
        finish({ code: 500, message: err.message });
      });

      req.write(data);
      req.end();
    } catch (e) {
      finish({ code: 500, message: e.message });
    }
  });
}

// Topix Client Interface (generous timeouts to avoid API timeout errors)
const topix = {
  checkId: async ({ game, userid, serverid, charname }) => {
    return topixPost('/checkid', { game, userid, serverid, charname }, Boolean(TOPIX_CONFIG.apiKey), 15000);
  },
  getPricelist: async (game, opts = {}) => {
    return topixPost('/topix_api_denominations', { game, currency: 'USD' }, true, opts.timeoutMs || 35000, {
      monitorGroup: opts.monitorGroup || 'overview'
    });
  },
  submitOrder: async ({ game, userid, serverid, charname, denom, reference }) => {
    return topixPost('/topix_reseller_topup_api', { game, userid, serverid, charname, denom, reference }, true, 25000);
  },
  trackOrder: async (orderId) => {
    return topixPost('/track_order', { order_id: orderId }, true, 20000);
  },
  getBalance: async () => {
    return topixPost('/topix_api_balance', {}, true, 20000);
  },
  getGamesData: async (opts = {}) => {
    return topixPost('/topix_games_data', {}, true, opts.timeoutMs || 30000, {
      monitorGroup: opts.monitorGroup || 'overview'
    });
  },
  getServerData: async (game) => {
    return topixPost('/topix_servers_list', { game }, true, 25000);
  },
  getGameFields: async (game) => {
    return topixPost('/topix_game_fields', { game }, true, 25000);
  }
};

function extractRetryAfterSeconds(res, fallback = 14) {
  if (!res || typeof res !== 'object') return fallback;
  if (Number.isFinite(Number(res._retryAfterSec)) && Number(res._retryAfterSec) > 0) {
    return Math.min(65, Math.max(2, Number(res._retryAfterSec)));
  }
  const msg = String(res.message || res.error || res.detail || '');
  const m = msg.match(/try\s+again\s+in\s+(\d+)\s*s/i) || msg.match(/(\d+)\s*(?:s|sec|seconds)/i);
  if (m) {
    return Math.min(65, Math.max(2, parseInt(m[1], 10)));
  }
  return fallback;
}

const TOPIX_RATE_LIMIT_RETRY_MS = 20000;

async function callTopixWithRetry(fn, {
  retries = 1,
  maxRateLimitRetries = 30,
  retryDelayMs = 2500,
  rateLimitDelayMs = TOPIX_RATE_LIMIT_RETRY_MS
} = {}) {
  let res = await fn();
  let rlAttempts = 0;
  let errAttempts = 0;
  while (true) {
    const code = res && Number(res.code);
    const httpStatus = res && Number(res._httpStatus);
    const msg = res && String(res.message || res.error || res.detail || '');
    const isRateLimited = code === 429 || httpStatus === 429 || /rate\s*limit|too\s*many|throttle/i.test(msg);
    if (isRateLimited && rlAttempts < maxRateLimitRetries) {
      rlAttempts += 1;
      await new Promise(r => setTimeout(r, rateLimitDelayMs));
      res = await fn();
      continue;
    }
    const retryableErr = !isRateLimited && (!res || code === 504 || code >= 500 || /timed out/i.test(msg));
    if (retryableErr && errAttempts < retries) {
      errAttempts += 1;
      await new Promise(r => setTimeout(r, retryDelayMs * errAttempts));
      res = await fn();
      continue;
    }
    break;
  }
  return res;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security Headers Middleware (including strict CSP against XSS & clickjacking)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
  );
  const forwardedProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (IS_PRODUCTION && (req.secure || forwardedProto === 'https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Strict Same-Origin + Local/Allowlisted CORS Policy
const allowedOriginsSet = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);
if (TOPIX_CONFIG.domain) allowedOriginsSet.add(TOPIX_CONFIG.domain);
if (process.env.VERCEL_URL) allowedOriginsSet.add(`https://${process.env.VERCEL_URL}`);

function isPrivateLanHost(hostname) {
  return /^(localhost|127\.0\.0\.1|\[::1\]|::1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}|[a-zA-Z0-9-]+\.local)$/i.test(hostname);
}

function isAllowedCorsOrigin(req, origin) {
  if (!origin) return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch (e) {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (allowedOriginsSet.has(parsed.origin)) return true;

  // Same-origin requests (covers phone LAN IP, tunnels, custom domains, Vercel URLs)
  const reqHost = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
  if (reqHost && parsed.host.toLowerCase() === reqHost) {
    const reqProto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim().toLowerCase();
    if (!IS_PRODUCTION || parsed.protocol === `${reqProto}:` || parsed.protocol === 'https:') {
      return true;
    }
  }

  if (!IS_PRODUCTION && isPrivateLanHost(parsed.hostname)) {
    return true;
  }
  return false;
}

app.use(cors((req, callback) => {
  const origin = req.get('origin');
  if (isAllowedCorsOrigin(req, origin)) {
    return callback(null, {
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-API-Key',
        'X-Customer-Token',
        'X-Admin-Token',
        'X-Admin-Requested-With',
        'X-Cron-Secret'
      ],
      maxAge: 600
    });
  }
  return callback(null, { origin: false });
}));

// Lightweight Sliding-Window Rate Limiter (Zero external dependencies, auto-pruning)
const rateBuckets = new Map();
function pruneExpiredRateBuckets(now = Date.now()) {
  if (rateBuckets.size <= 1500) return;
  for (const [k, b] of rateBuckets.entries()) {
    if (!b || now > b.resetAt) rateBuckets.delete(k);
  }
}
const ratePruneTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, b] of rateBuckets.entries()) {
    if (!b || now > b.resetAt) rateBuckets.delete(k);
  }
}, 5 * 60 * 1000);
if (typeof ratePruneTimer.unref === 'function') ratePruneTimer.unref();

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 30, keyPrefix = 'rl' } = {}) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    pruneExpiredRateBuckets(now);
    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      return res.status(429).json({
        success: false,
        error: 'Too many requests. Please wait a few minutes and try again.'
      });
    }
    next();
  };
}

const adminLoginLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'adm_login' });
const customerAuthLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 25, keyPrefix: 'cust_auth' });
const checkoutLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 30, keyPrefix: 'checkout' });
const couponLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 20, keyPrefix: 'coupon' });
const orderTrackLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 40, keyPrefix: 'order_track' });
const apiKeyManageLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 25, keyPrefix: 'api_key_mgr' });
const globalApiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 300, keyPrefix: 'api_global' });
const cryptoDepositLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, keyPrefix: 'crypto_dep' });
const cryptoIntentCreateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 6, keyPrefix: 'crypto_intent' });
const cryptoStatusLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 80, keyPrefix: 'crypto_status' });
const apiV1Limiter = createRateLimiter({ windowMs: 60 * 1000, max: 120, keyPrefix: 'api_v1' });
const lastManualBep20CheckByUser = new Map();

function publicErrorMessage(err, fallback = 'Internal server error') {
  if (IS_PRODUCTION) return fallback;
  return (err && err.message) ? err.message : fallback;
}

function hasUnsafeObjectKeys(obj, depth = 0) {
  if (depth > 8 || obj === null || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    return obj.some(item => hasUnsafeObjectKeys(item, depth + 1));
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return true;
    }
    if (hasUnsafeObjectKeys(obj[key], depth + 1)) return true;
  }
  return false;
}

// Ensure MongoDB connection finishes before handling API/Webhook traffic (critical for serverless cold starts)
let lastAutoSyncDueCheckAt = 0;
async function ensureDbReadyMiddleware(req, res, next) {
  try {
    await db.ensureReady();
    // Lightweight throttled catch-up check for overdue scheduled auto-rate syncs (serverless & sleep resilient)
    const fullUrl = String(req.originalUrl || '');
    if (fullUrl.startsWith('/api') && !fullUrl.startsWith('/api/cron/sync-rates') && (Date.now() - lastAutoSyncDueCheckAt) > 30000) {
      lastAutoSyncDueCheckAt = Date.now();
      maybeRunDueAutoRateSync('request_catchup').catch(() => {});
    }
    next();
  } catch (e) {
    res.status(503).json({ success: false, error: 'Database initialization error' });
  }
}
app.use('/api', ensureDbReadyMiddleware);
app.use('/webhook', ensureDbReadyMiddleware);

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  header.split(';').forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      try { map[k] = decodeURIComponent(v); } catch (e) { map[k] = v; }
    }
  });
  return map;
}

// ==================== TOPIX WEBHOOK RECEIVER ====================
// Must parse raw body before express.json() to verify HMAC-SHA256 signature
app.post('/webhook/topix', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const raw = typeof req.body === 'string' ? req.body : req.body.toString('utf8');
    const signatureHeader = req.get('X-Topix-Signature') || '';
    const configuredSecret = TOPIX_CONFIG.webhookSecret;
    const isPlaceholder = !configuredSecret || configuredSecret.includes('your_webhook_secret_here');
    const secret = isPlaceholder ? '' : configuredSecret;

    if (IS_PRODUCTION && !secret) {
      console.error('[Topix Webhook] Rejected webhook: real TOPIX_WEBHOOK_SECRET must be set in production.');
      return res.status(503).json({ detail: 'Webhook secret not configured on server' });
    }

    // Verify signature if real webhook secret is configured
    if (secret) {
      let verified = false;

      if (signatureHeader) {
        try {
          const parts = Object.fromEntries(signatureHeader.split(',').map(p => p.split('=')));
          const ts = Number(parts.t);
          if (ts && parts.v1 && Math.abs(Date.now() / 1000 - ts) <= 300) {
            const expected = crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
            const a = Buffer.from(expected);
            const b = Buffer.from(parts.v1);
            if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
              verified = true;
            }
          }
        } catch (e) {
          console.warn('[Topix Webhook] Header verification parse error:', e.message);
        }
      }

      if (!verified) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed.signature && parsed.order_reference && parsed.order_status) {
            const canonical = `${parsed.order_reference}|${parsed.order_status}|${parsed.message || ''}`;
            const expected = crypto.createHmac('sha256', secret).update(canonical).digest('base64');
            const a = Buffer.from(expected);
            const b = Buffer.from(parsed.signature);
            if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
              verified = true;
            }
          }
        } catch (e) {}
      }

      if (!verified) {
        console.warn('[Topix Webhook] Unauthorized: Invalid webhook signature');
        await db.logTopixEvent('webhook_rejected', { raw, signatureHeader }, { error: 'Invalid signature' });
        return res.status(401).json({ detail: 'Invalid signature' });
      }
    }

    const payload = JSON.parse(raw);
    const { order_reference, order_status, message } = payload;
    console.log(`[Topix Webhook] Received update: ${order_reference} -> ${order_status}`);

    await db.logTopixEvent('webhook_received', payload, { status: 'processed' });

    const order = await db.getOrder(order_reference);
    if (order) {
      const steps = order.deliverySteps || [];
      let newStatus = order.status;

      if (order_status === 'successful') {
        newStatus = 'Completed';
        steps.push({
          step: '1Topupzone Direct Delivery: Confirmed',
          status: 'done',
          timestamp: new Date().toLocaleTimeString()
        });
      } else if (order_status === 'error' || order_status === 'cancelled') {
        newStatus = order_status === 'cancelled' ? 'Cancelled' : 'Failed';
        steps.push({
          step: `Automated Gateway: ${order_status} - ${message || 'Issue reported'}`,
          status: 'failed',
          timestamp: new Date().toLocaleTimeString()
        });

        // Atomic auto-refund user wallet if not already refunded
        if (!order.refunded && order.userId) {
          await db.updateOrder(order.orderId, { refunded: true });
          const refundedUser = await db.atomicCreditBalance(order.userId, order.amount);
          if (refundedUser) {
            await db.insertTransaction({
              userId: refundedUser.id,
              type: 'Credit',
              title: `Auto Refund: ${order.gameName} (${order.packageTitle})`,
              amount: order.amount,
              currency: 'USDT',
              status: 'Completed'
            });
            console.log(`[Topix Webhook] Auto-refunded ${order.amount} USDT to user ${refundedUser.id} for order ${order.orderId}`);
          }
        }
      }

      const updatedOrder = await db.updateOrder(order.orderId, {
        status: newStatus,
        topixStatus: order_status,
        deliverySteps: steps
      });
      if (updatedOrder && updatedOrder.webhookUrl) {
        dispatchOrderWebhook(updatedOrder).catch(() => {});
      }
    }

    return res.json({ status: 'ok' });
  } catch (err) {
    console.error('[Topix Webhook] Exception:', err);
    return res.status(500).json({ error: 'Webhook processing exception' });
  }
});

// Standard JSON body parsing + global baseline API rate limit + NoSQL/prototype-pollution key guard
app.use(express.json({ limit: '4mb' }));
app.use(express.urlencoded({ extended: true, limit: '4mb' }));
app.use('/api', globalApiLimiter, (req, res, next) => {
  if (hasUnsafeObjectKeys(req.body) || hasUnsafeObjectKeys(req.query)) {
    return res.status(400).json({ success: false, error: 'Invalid characters in request payload' });
  }
  next();
});

const CLIENT_DIST_DIR = path.join(__dirname, 'client', 'dist');
const CLIENT_INDEX_HTML = path.join(CLIENT_DIST_DIR, 'index.html');
const HAS_CLIENT_BUILD = () => fs.existsSync(CLIENT_INDEX_HTML);

// Protect Admin Panel route: strictly requires active storefront login matching ADMIN_EMAIL in .env; returns 404 otherwise
app.get(['/admin.html', '/admin', '/admin/*'], async (req, res) => {
  const allowed = getAllowedAdminEmails();
  if (allowed.size > 0) {
    try {
      await db.ensureReady();
      const auth = await getCustomerFromRequest(req);
      if (auth && (auth.user.status || '').toLowerCase() !== 'suspended' && isAuthorizedAdminEmail(auth.user.email)) {
        if (!HAS_CLIENT_BUILD()) {
          return res.status(503).send('Frontend build not found. Run npm run build first.');
        }
        return res.sendFile(CLIENT_INDEX_HTML);
      }
    } catch (e) {}
  }

  return res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>404 • Page Not Found | 1TopupZone</title>
  <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1.5rem; background: #eaecf0; color: #18181b; font-family: 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif; }
    .card { max-width: 460px; width: 100%; text-align: center; padding: 2.25rem 1.75rem; background: #f2f3f6; border-radius: 24px; border: 1px solid rgba(255,255,255,0.85); box-shadow: 10px 10px 22px #cfd4dc, -8px -8px 20px #ffffff; }
    .badge { display: inline-block; padding: 0.35rem 0.85rem; border-radius: 9999px; font-size: 0.78rem; font-weight: 700; background: rgba(24,24,27,0.08); color: #3f3f46; margin-bottom: 0.75rem; }
    .code { font-size: 3.4rem; font-weight: 800; line-height: 1; margin-bottom: 0.4rem; color: #18181b; }
    h1 { margin: 0 0 0.5rem; font-size: 1.35rem; font-weight: 700; }
    p { margin: 0 0 1.35rem; font-size: 0.88rem; color: #52525b; line-height: 1.55; }
    .btn { display: inline-flex; align-items: center; justify-content: center; height: 42px; padding: 0 1.35rem; border-radius: 9999px; background: linear-gradient(145deg, #27282c, #16171a); color: #ffffff; text-decoration: none; font-size: 0.88rem; font-weight: 700; box-shadow: 5px 5px 12px #cfd4dc, -4px -4px 10px #ffffff; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">404 • Not Found</span>
    <div class="code">404</div>
    <h1>Page Not Found</h1>
    <p>The page or product you are looking for does not exist, may have been moved, or is no longer active.</p>
    <a href="/" class="btn">Back to Storefront</a>
  </div>
</body>
</html>`);
});

if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR));
}
app.use((req, res, next) => {
  if (HAS_CLIENT_BUILD() && /\.html$/i.test(req.path) && !/^\/admin/i.test(req.path)) {
    return res.sendFile(CLIENT_INDEX_HTML);
  }
  next();
});

// ==================== CUSTOMER AUTHENTICATION MIDDLEWARE ====================
async function getCustomerFromRequest(req) {
  const authHeader = req.get('Authorization') || req.get('x-customer-token');
  let token = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else if (authHeader) {
    token = authHeader.trim();
  }
  if (!token) {
    const cookies = parseCookies(req);
    token = cookies['1topup_cust_token'] || null;
  }
  if (!token) return null;

  const session = await db.getUserSession(token);
  if (!session) return null;
  const user = await db.getUser(session.userId);
  if (!user) return null;
  return { user, token };
}

async function requireCustomerAuth(req, res, next) {
  const auth = await getCustomerFromRequest(req);
  if (!auth) {
    return res.status(401).json({ success: false, authRequired: true, error: 'Please sign in or register an account to continue.' });
  }
  if ((auth.user.status || '').toLowerCase() === 'suspended') {
    return res.status(403).json({ success: false, error: 'Your account is suspended. Please contact support.' });
  }
  req.user = auth.user;
  req.customerToken = auth.token;
  next();
}

async function requireApiKeyAuth(req, res, next) {
  let rawKey = String(req.get('X-API-Key') || req.get('x-api-key') || '').trim();
  if (!rawKey) {
    const authHeader = String(req.get('Authorization') || '').trim();
    if (authHeader.startsWith('Bearer ')) {
      rawKey = authHeader.substring(7).trim();
    }
  }
  if (!rawKey || !rawKey.startsWith('tz_live_')) {
    return res.status(401).json({ success: false, error: 'Missing or invalid API key. Pass X-API-Key: tz_live_...' });
  }

  const keyDoc = await db.findApiKeyByRawKey(rawKey);
  if (!keyDoc) {
    return res.status(401).json({ success: false, error: 'Invalid API key' });
  }
  if (keyDoc.isActive === false) {
    return res.status(403).json({ success: false, error: 'This API key is disabled or revoked' });
  }

  const clientIp = getNormalizedClientIp(req);
  if (!isIpAllowedForKey(clientIp, keyDoc.allowedIps || [])) {
    return res.status(403).json({ success: false, error: `IP address ${clientIp || 'unknown'} is not whitelisted for this API key` });
  }

  const user = await db.getUser(keyDoc.userId);
  if (!user) {
    return res.status(401).json({ success: false, error: 'API key owner account not found' });
  }
  if ((user.status || '').toLowerCase() === 'suspended') {
    return res.status(403).json({ success: false, error: 'Account is suspended. Please contact support.' });
  }

  db.touchApiKeyUsage(keyDoc.id, clientIp);
  req.user = user;
  req.apiKeyDoc = keyDoc;
  next();
}

// ==================== ADMIN AUTHENTICATION MIDDLEWARE ====================
async function requireAdminAuth(req, res, next) {
  const allowed = getAllowedAdminEmails();
  if (allowed.size === 0) {
    return res.status(403).json({ success: false, error: 'Forbidden: ADMIN_EMAIL is not configured on this server' });
  }

  const custAuth = await getCustomerFromRequest(req);
  if (!custAuth) {
    return res.status(401).json({ success: false, error: 'Unauthorized: Sign in with your administrator account first' });
  }
  if ((custAuth.user.status || '').toLowerCase() === 'suspended') {
    return res.status(403).json({ success: false, error: 'Your account is suspended' });
  }
  if (!isAuthorizedAdminEmail(custAuth.user.email)) {
    return res.status(403).json({ success: false, error: 'Forbidden: Admin access is restricted to the authorized email' });
  }

  const authHeader = req.get('Authorization') || req.get('x-admin-token');
  let token = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else if (authHeader) {
    token = authHeader.trim();
  }

  if (token) {
    const validSession = await db.getAdminSession(token);
    if (validSession && isAuthorizedAdminEmail(validSession.email)) {
      req.admin = validSession;
      return next();
    }
  }

  const isSafeMethod = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (!isSafeMethod && req.get('X-Admin-Requested-With') !== '1Topupzone-Admin') {
    return res.status(403).json({ success: false, error: 'Missing admin request verification header' });
  }
  req.admin = {
    username: custAuth.user.username,
    email: custAuth.user.email,
    userId: custAuth.user.id,
    role: 'superadmin',
    authMode: 'email_session'
  };
  return next();
}

// ==================== ADMIN REST APIS ====================

// 1. Admin Login API (Strictly requires existing storefront login matching ADMIN_EMAIL in .env)
app.post('/api/admin/login', adminLoginLimiter, async (req, res) => {
  const { password, username, email } = req.body;
  const allowed = getAllowedAdminEmails();
  if (allowed.size === 0) {
    return res.status(403).json({ success: false, error: 'Admin access is disabled until ADMIN_EMAIL is configured' });
  }

  const custAuth = await getCustomerFromRequest(req);
  if (!custAuth || (custAuth.user.status || '').toLowerCase() === 'suspended' || !isAuthorizedAdminEmail(custAuth.user.email)) {
    return res.status(403).json({ success: false, error: 'Admin login requires an active session with the authorized administrator email' });
  }

  let targetEmail = String(email || custAuth.user.email || '').trim().toLowerCase();
  if (targetEmail && !targetEmail.includes('@') && username) {
    const resolved = await db.getUserByEmailOrUsername(username);
    if (resolved && resolved.email) {
      targetEmail = String(resolved.email).trim().toLowerCase();
    }
  }
  if (!targetEmail || targetEmail !== String(custAuth.user.email).trim().toLowerCase() || !isAuthorizedAdminEmail(targetEmail)) {
    return res.status(403).json({ success: false, error: 'Admin login is restricted to your signed-in administrator email' });
  }

  const custCheck = await db.authenticateCustomer(targetEmail, password);
  const adminPassOk = custCheck.success ? true : await verifyAdminCredential(password);
  if (!adminPassOk) {
    return res.status(401).json({ success: false, error: 'Incorrect email or password' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  const session = {
    token,
    username: username || targetEmail || 'admin',
    email: targetEmail || '',
    role: 'superadmin',
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
  };

  await db.insertAdminSession(session);

  res.json({
    success: true,
    message: 'Admin authenticated successfully',
    token,
    admin: {
      username: session.username,
      email: session.email || null,
      role: session.role,
      expiresAt: session.expiresAt
    }
  });
});

// 1B. Verify Current Admin Session
app.get('/api/admin/me', requireAdminAuth, (req, res) => {
  res.json({
    success: true,
    admin: {
      username: req.admin.username,
      email: req.admin.email || null,
      role: req.admin.role,
      emailOnlyMode: getAllowedAdminEmails().size > 0,
      authMode: req.admin.authMode || 'admin_token',
      expiresAt: req.admin.expiresAt || null
    }
  });
});

// 2. Admin Logout API
app.post('/api/admin/logout', requireAdminAuth, async (req, res) => {
  if (req.admin.token) {
    await db.deleteAdminSession(req.admin.token);
  }
  res.json({ success: true, message: 'Admin logged out' });
});

// 3. Admin Overview Dashboard Analytics
app.get('/api/admin/overview', requireAdminAuth, async (req, res) => {
  const [stats, recentOrdersData, recentLogs] = await Promise.all([
    db.getOverviewStats(),
    db.getOrders({ limit: 10 }),
    db.getTopixLogs(10)
  ]);

  const smileConfigured = smileOne.isConfigured();
  const [topixRes, smileBrRes, smilePhRes] = await Promise.all([
    TOPIX_CONFIG.apiKey ? topix.getBalance().catch(() => null) : Promise.resolve(null),
    smileConfigured ? smileOne.queryPoints({ product: 'mobilelegends', region: 'br' }).catch(() => null) : Promise.resolve(null),
    smileConfigured ? smileOne.queryPoints({ product: 'mobilelegends', region: 'ph' }).catch(() => null) : Promise.resolve(null)
  ]);

  // Live Topix balance
  let topixBalance = 0;
  let topixStatus = TOPIX_CONFIG.apiKey ? 'network_restricted' : 'unconfigured';
  if (topixRes && topixRes.balance !== undefined) {
    topixBalance = Number(topixRes.balance);
    topixStatus = 'live_connected';
  }

  // Live Smile.One balance (BR & PH)
  const smileBalanceBr = smileBrRes && smileBrRes.ok && smileBrRes.balance !== null && !Number.isNaN(Number(smileBrRes.balance))
    ? Number(smileBrRes.balance)
    : null;
  const smileBalancePh = smilePhRes && smilePhRes.ok && smilePhRes.balance !== null && !Number.isNaN(Number(smilePhRes.balance))
    ? Number(smilePhRes.balance)
    : null;
  const smileBalance = smileBalanceBr !== null ? smileBalanceBr : smileBalancePh;
  const smileStatus = !smileConfigured
    ? 'unconfigured'
    : (smileBalance !== null ? 'live_connected' : 'error');
  const smileError = smileStatus === 'error'
    ? String((smileBrRes && smileBrRes.message) || (smilePhRes && smilePhRes.message) || 'Balance query failed')
    : '';

  res.json({
    success: true,
    stats: {
      ...stats,
      topixBalance: Number(topixBalance.toFixed(2)),
      topixStatus,
      topixConfigured: Boolean(TOPIX_CONFIG.apiKey),
      smileConfigured,
      smileBalance,
      smileBalanceBr,
      smileBalancePh,
      smileStatus,
      smileError,
      isMongo: db.isMongoConnected,
      databaseType: db.isMongoConnected ? 'MongoDB Atlas' : 'Local Fallback'
    },
    recentOrders: recentOrdersData.orders,
    recentLogs,
    topixMonitor: getTopixMonitorSnapshot()
  });
});

// 3B. Advanced Real-Time Server, Database & Gateway Telemetry
app.get('/api/admin/telemetry', requireAdminAuth, async (req, res) => {
  try {
    const telemetry = await db.getSystemTelemetry();
    let topixPingMs = null;
    let topixBalance = null;
    let topixState = 'Unconfigured';

    if (TOPIX_CONFIG.apiKey) {
      const start = Date.now();
      try {
        const bal = await topix.getBalance();
        topixPingMs = Date.now() - start;
        if (bal && bal.balance !== undefined) {
          topixBalance = Number(bal.balance);
          topixState = 'Live & Operational';
        } else {
          topixState = bal.message || 'API Error';
        }
      } catch (e) {
        topixPingMs = Date.now() - start;
        topixState = 'Unreachable';
      }
    }

    res.json({
      success: true,
      telemetry: {
        ...telemetry,
        topix: {
          state: topixState,
          balance: topixBalance,
          pingMs: topixPingMs,
          baseUrl: TOPIX_CONFIG.baseUrl,
          domain: TOPIX_CONFIG.domain,
          prefix: TOPIX_CONFIG.prefix,
          monitor: getTopixMonitorSnapshot()
        }
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 3C. Lightweight Live Topix API Call Status Poll (no upstream ping spam) & On-Demand Ping Test
app.get('/api/admin/topix/live-status', requireAdminAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    monitor: getTopixMonitorSnapshot()
  });
});

app.post('/api/admin/topix/ping', requireAdminAuth, async (req, res) => {
  if (!TOPIX_CONFIG.apiKey) {
    return res.status(400).json({
      success: false,
      error: 'TOPIX_API_KEY is not configured on this server',
      monitor: getTopixMonitorSnapshot()
    });
  }
  const start = Date.now();
  const bal = await topix.getBalance();
  const pingMs = Date.now() - start;
  const monitor = getTopixMonitorSnapshot();
  const ok = Boolean(bal && bal.balance !== undefined);
  res.json({
    success: ok,
    pingMs,
    balance: ok ? Number(bal.balance) : null,
    message: ok ? `Topix responded in ${pingMs}ms` : ((bal && bal.message) || 'Topix ping failed'),
    monitor
  });
});

// 4. Admin Orders List with Filtering & Search
app.get('/api/admin/orders', requireAdminAuth, async (req, res) => {
  const { status, search, limit = 50, page = 1 } = req.query;
  const offset = (Number(page) - 1) * Number(limit);

  const result = await db.getOrders({
    status,
    search,
    limit: Number(limit),
    offset
  });

  res.json({
    success: true,
    total: result.total,
    page: Number(page),
    limit: Number(limit),
    orders: result.orders
  });
});

// 4B. Export All Orders (CSV or JSON)
app.get('/api/admin/orders/export', requireAdminAuth, async (req, res) => {
  try {
    const { status, search, format = 'csv' } = req.query;
    const orders = await db.exportAllOrders({ status, search });

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="1Topupzone_Orders_${new Date().toISOString().slice(0, 10)}.json"`);
      return res.json(orders);
    }

    // CSV format
    const headers = ['Order ID', 'Reference', 'Date', 'Game', 'Package', 'Player ID', 'Zone ID', 'IGN', 'Amount (USDT)', 'Status', 'Topix ID', 'Voucher PIN', 'Serial Number'];
    const rows = orders.map(o => [
      `"${o.orderId || ''}"`,
      `"${o.reference || ''}"`,
      `"${new Date(o.createdAt).toISOString()}"`,
      `"${(o.gameName || '').replace(/"/g, '""')}"`,
      `"${(o.packageTitle || '').replace(/"/g, '""')}"`,
      `"${o.playerId || ''}"`,
      `"${o.zoneId || ''}"`,
      `"${(o.ign || '').replace(/"/g, '""')}"`,
      Number(o.amount || 0).toFixed(2),
      `"${o.status || ''}"`,
      `"${o.topixOrderId || ''}"`,
      `"${o.voucher || ''}"`,
      `"${o.sn || ''}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="1Topupzone_Orders_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csvContent);
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 4C. Deep Order Inspection Details
app.get('/api/admin/orders/:orderId/details', requireAdminAuth, async (req, res) => {
  try {
    const queryId = req.params.orderId.trim();
    const order = await db.getOrder(queryId);
    if (!order) return res.status(404).json({ success: false, error: 'Order not found' });

    const user = order.userId ? await db.getUser(order.userId) : null;
    const userStats = order.userId ? await db.getUserStats(order.userId) : { orderCount: 0, totalSpent: 0 };

    res.json({
      success: true,
      order,
      user: {
        id: user ? user.id : order.userId,
        username: user ? user.username : 'Customer',
        email: user ? user.email : '',
        phone: user ? (user.phone || '') : '',
        walletBalance: user ? user.walletBalance : 0,
        ...userStats
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 4D. Comprehensive Order Full-Stack Update (Status, Note, Voucher, SN)
app.put('/api/admin/orders/:orderId', requireAdminAuth, async (req, res) => {
  try {
    const queryId = req.params.orderId.trim();
    const order = await db.getOrder(queryId);
    if (!order) return res.status(404).json({ success: false, error: 'Order not found' });

    const { status, note, voucher, sn, topixOrderId } = req.body;
    const updates = {};
    const steps = order.deliverySteps ? [...order.deliverySteps] : [];

    if (status && status !== order.status) {
      updates.status = status;
      steps.push({
        step: `Admin Status Override: Marked as ${status}${note ? ` (${note})` : ''}`,
        status: status === 'Completed' ? 'done' : (status === 'Failed' ? 'failed' : 'pending'),
        timestamp: new Date().toLocaleTimeString()
      });
      updates.deliverySteps = steps;
    }

    if (voucher !== undefined) {
      const cleanVoucher = voucher ? String(voucher).trim() : null;
      updates.voucher = cleanVoucher;
      if (cleanVoucher && cleanVoucher !== order.voucher) {
        steps.push({
          step: `Voucher Code Assigned: ${cleanVoucher}`,
          status: 'done',
          timestamp: new Date().toLocaleTimeString()
        });
        updates.deliverySteps = steps;
      }
    }

    if (sn !== undefined) {
      updates.sn = sn ? String(sn).trim() : null;
    }

    if (topixOrderId !== undefined) {
      updates.topixOrderId = topixOrderId ? String(topixOrderId).trim() : null;
    }

    const updated = await db.updateOrder(order.orderId, updates);
    if (updated && updated.webhookUrl && status && status !== order.status) {
      dispatchOrderWebhook(updated).catch(() => {});
    }
    await db.logAuditEvent({
      action: 'ORDER_UPDATE',
      category: 'Orders',
      details: `Updated order ${order.orderId} (Status: ${status || order.status}${voucher ? ', Voucher Assigned' : ''})`,
      metadata: { orderId: order.orderId, updates }
    });

    res.json({ success: true, message: 'Order updated successfully', order: updated });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 5. Admin Order Status Update
app.patch('/api/admin/orders/:orderId/status', requireAdminAuth, async (req, res) => {
  const { status, note } = req.body;
  const queryId = req.params.orderId.trim();

  const order = await db.getOrder(queryId);
  if (!order) {
    return res.status(404).json({ success: false, error: 'Order not found' });
  }

  const steps = order.deliverySteps || [];
  steps.push({
    step: `Admin Status Override: Marked as ${status}${note ? ` (${note})` : ''}`,
    status: status === 'Completed' ? 'done' : 'failed',
    timestamp: new Date().toLocaleTimeString()
  });

  const updated = await db.updateOrder(order.orderId, {
    status,
    deliverySteps: steps
  });
  if (updated && updated.webhookUrl) {
    dispatchOrderWebhook(updated).catch(() => {});
  }

  res.json({ success: true, message: `Order updated to ${status}`, order: updated });
});

// 6. Admin 1-Click Order Refund
app.post('/api/admin/orders/:orderId/refund', requireAdminAuth, async (req, res) => {
  const queryId = req.params.orderId.trim();
  const order = await db.getOrder(queryId);

  if (!order) {
    return res.status(404).json({ success: false, error: 'Order not found' });
  }

  if (order.refunded) {
    return res.status(400).json({ success: false, error: 'This order has already been refunded' });
  }

  // Mark refunded first, then atomically credit user wallet
  const steps = order.deliverySteps || [];
  steps.push({
    step: `Admin Refunded: ${order.amount} USDT credited back to wallet`,
    status: 'done',
    timestamp: new Date().toLocaleTimeString()
  });

  const updatedOrder = await db.updateOrder(order.orderId, {
    refunded: true,
    status: 'Refunded',
    deliverySteps: steps
  });

  if (order.userId) {
    const refundedUser = await db.atomicCreditBalance(order.userId, order.amount);
    if (refundedUser) {
      await db.insertTransaction({
        userId: refundedUser.id,
        type: 'Credit',
        title: `Admin Refund: Order ${order.orderId} (${order.gameName})`,
        amount: order.amount,
        currency: 'USDT',
        status: 'Completed'
      });
    }
  }

  if (updatedOrder && updatedOrder.webhookUrl) {
    dispatchOrderWebhook(updatedOrder, 'order.refunded').catch(() => {});
  }

  res.json({
    success: true,
    message: `Successfully refunded ${order.amount} USDT to user's wallet!`,
    order: updatedOrder
  });
});

// 7. Admin Retry Topix Dispatch
app.post('/api/admin/orders/:orderId/retry', requireAdminAuth, async (req, res) => {
  const queryId = req.params.orderId.trim();
  const order = await db.getOrder(queryId);

  if (!order) {
    return res.status(404).json({ success: false, error: 'Order not found' });
  }

  const newRef = generateTopixReference();
  const game = await db.getGame(order.gameId);
  const provider = String((game && game.apiProvider) || 'topix').trim().toLowerCase();
  const pack = game && game.packages ? game.packages.find(p => p.name === order.packageTitle) : null;
  const denom = pack ? (pack.denom || String(pack.amount)) : '86';
  const providerGameCode = (game && game.topixGameCode) || (provider === 'smileone' ? order.gameId : (TOPIX_GAME_MAP[order.gameId] || order.gameId));

  const steps = order.deliverySteps || [];

  if (provider === 'smileone') {
    if (!smileOne.isConfigured()) {
      return res.status(503).json({ success: false, error: 'Smile.One API credentials are not configured for live retry.' });
    }
    try {
      const smileRegion = smileOne.normalizeRegion(game && game.smileRegion) || 'br';
      const smileRes = await smileOne.createOrder({
        product: providerGameCode,
        productid: denom,
        userid: order.playerId,
        zoneid: order.zoneId || '',
        region: smileRegion
      });

      await db.logTopixEvent('admin_retry_smileone', { orderId: order.orderId, product: providerGameCode, productid: denom }, smileRes);

      if (smileRes && smileRes.ok) {
        steps.push({
          step: `Admin Retry Dispatch: Completed via Fulfillment Partner (ID ${smileRes.orderId})`,
          status: 'done',
          timestamp: new Date().toLocaleTimeString()
        });

        const updated = await db.updateOrder(order.orderId, {
          reference: newRef,
          topixOrderId: smileRes.orderId,
          status: 'Completed',
          topixStatus: 'successful',
          deliverySteps: steps
        });

        return res.json({ success: true, message: 'Order re-dispatched via Smile.One successfully', order: updated });
      }
      return res.status(400).json({ success: false, error: smileRes.message || 'Smile.One retry failed' });
    } catch (e) {
      return res.status(500).json({ success: false, error: `Smile.One network error: ${e.message}` });
    }
  }

  if (TOPIX_CONFIG.apiKey) {
    try {
      const topixRes = await topix.submitOrder({
        game: providerGameCode,
        userid: order.playerId,
        serverid: order.zoneId || undefined,
        charname: order.ign || undefined,
        denom: denom,
        reference: newRef
      });

      await db.logTopixEvent('admin_retry_order', { orderId: order.orderId, newRef }, topixRes);

      if (topixRes && topixRes.status === 'success') {
        steps.push({
          step: `Admin Retry Dispatch: Assigned Gateway ID ${topixRes.order_id}`,
          status: 'done',
          timestamp: new Date().toLocaleTimeString()
        });

        const updated = await db.updateOrder(order.orderId, {
          reference: newRef,
          topixOrderId: topixRes.order_id,
          status: 'Processing',
          topixStatus: 'pending',
          deliverySteps: steps
        });

        return res.json({ success: true, message: 'Order re-dispatched to Topix successfully', order: updated });
      } else {
        return res.status(400).json({ success: false, error: topixRes.message || 'Topix retry failed' });
      }
    } catch (e) {
      return res.status(500).json({ success: false, error: `Topix network error: ${e.message}` });
    }
  }

  if (process.env.ALLOW_DEMO_MODE !== 'true' || IS_PRODUCTION) {
    return res.status(503).json({ success: false, error: 'Wholesale gateway API key not configured for live retry.' });
  }

  // Simulation retry explicitly opted in for local non-production testing only
  const mockTopixId = `TPX${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
  steps.push({
    step: `Admin Simulated Retry: Completed (ID: ${mockTopixId})`,
    status: 'done',
    timestamp: new Date().toLocaleTimeString()
  });

  const updated = await db.updateOrder(order.orderId, {
    reference: newRef,
    topixOrderId: mockTopixId,
    status: 'Completed',
    topixStatus: 'successful',
    deliverySteps: steps
  });

  res.json({ success: true, message: 'Order re-dispatched successfully (Simulated)', order: updated });
});

// 8. Admin Users List & Wallet Balances
app.get('/api/admin/users', requireAdminAuth, async (req, res) => {
  const users = await db.getAllUsers();
  res.json({ success: true, users });
});

// 8B. Admin Create New Customer Account (with real login password)
app.post('/api/admin/users', requireAdminAuth, async (req, res) => {
  try {
    const { username, email, phone, password, walletBalance, role, sellingVolume, notes } = req.body;
    const created = await db.createUser({ username, email, phone, password, walletBalance, role, sellingVolume, notes });
    res.json({ success: true, message: `Customer "${created.username}" created successfully`, user: created });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
});

// 8B2. Admin Set/Reset Customer Login Password
app.post('/api/admin/users/:userId/reset-password', requireAdminAuth, async (req, res) => {
  try {
    const { newPassword } = req.body;
    const user = await db.adminSetCustomerPassword(req.params.userId.trim(), newPassword);
    res.json({ success: true, message: `Password updated for ${user.username} and existing sessions signed out.`, user });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
});

// 8C. Admin Update Customer Status (Active / Suspended / VIP)
app.patch('/api/admin/users/:userId/status', requireAdminAuth, async (req, res) => {
  try {
    const { status } = req.body;
    const updated = await db.updateUserStatus(req.params.userId, status || 'Active');
    if (!updated) return res.status(404).json({ success: false, error: 'User not found' });
    res.json({ success: true, message: `User status changed to ${status}`, user: updated });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 8C-2. Admin Update Customer Tier / Role (Customer / Reseller / VIP)
app.patch('/api/admin/users/:userId/role', requireAdminAuth, async (req, res) => {
  try {
    const { role } = req.body;
    const updated = await db.updateUserRole(req.params.userId.trim(), role || 'Customer');
    if (!updated) return res.status(404).json({ success: false, error: 'User not found' });
    res.json({ success: true, message: `User tier changed to ${updated.role}`, user: updated });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 8D. Admin User Transaction History & Order Stats
app.get('/api/admin/users/:userId/transactions', requireAdminAuth, async (req, res) => {
  try {
    const userId = req.params.userId.trim();
    const [user, transactions, stats] = await Promise.all([
      db.getUser(userId),
      db.getTransactions(userId, 100),
      db.getUserStats(userId)
    ]);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    res.json({
      success: true,
      user,
      transactions,
      stats
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 9. Admin Manual Wallet Balance Adjustment (Atomic)
app.post('/api/admin/users/:userId/adjust-wallet', requireAdminAuth, async (req, res) => {
  const { amount, type = 'Credit', reason } = req.body;
  const numAmount = parseFloat(amount);

  if (isNaN(numAmount) || numAmount <= 0) {
    return res.status(400).json({ success: false, error: 'Please enter a valid amount' });
  }

  const user = await db.getUser(req.params.userId);
  if (!user) {
    return res.status(404).json({ success: false, error: 'User not found' });
  }

  let updatedUser = null;
  if (type === 'Debit') {
    updatedUser = await db.atomicDeductBalance(user.id, numAmount);
    if (!updatedUser) {
      return res.status(400).json({ success: false, error: 'Cannot debit more than user current balance' });
    }
  } else {
    updatedUser = await db.atomicCreditBalance(user.id, numAmount);
  }

  const tx = await db.insertTransaction({
    userId: user.id,
    type: type === 'Debit' ? 'Debit' : 'Credit',
    title: `Admin Adjustment: ${reason || (type === 'Credit' ? 'Manual Balance Credit' : 'Manual Balance Debit')}`,
    amount: numAmount,
    currency: 'USDT',
    status: 'Completed'
  });

  await db.logAuditEvent({
    action: 'WALLET_ADJUST',
    category: 'Wallets',
    details: `${type} of ${numAmount.toFixed(2)} USDT for user ${user.username} (${user.id}): ${reason || 'Manual balance adjustment'}`,
    metadata: { userId: user.id, username: user.username, type, amount: numAmount, newBalance: updatedUser.walletBalance }
  });

  res.json({
    success: true,
    message: `${type === 'Credit' ? 'Credited' : 'Debited'} ${numAmount.toFixed(2)} USDT successfully`,
    user: updatedUser,
    transaction: tx
  });
});

// 9B. Admin Manual Wallet Credits Ledger (Recent Admin Adjustments)
app.get('/api/admin/wallet-credits', requireAdminAuth, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 60, 1), 200);
    const adjustments = await db.getRecentWalletAdjustments(limit);
    res.json({ success: true, adjustments });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 9B. Admin Deposit Verification Queue
app.get('/api/admin/deposits', requireAdminAuth, async (req, res) => {
  try {
    const status = req.query.status || 'all';
    const deposits = await db.getDepositRequests({ status, limit: 150 });
    res.json({ success: true, deposits });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post('/api/admin/deposits/:id/approve', requireAdminAuth, async (req, res) => {
  try {
    const result = await db.approveDepositRequest(req.params.id, req.body?.adminNote || 'Verified & Approved');
    if (!result) {
      return res.status(400).json({ success: false, error: 'Deposit not found or already processed' });
    }
    res.json({
      success: true,
      message: `Approved ${result.deposit.amount} USDT deposit for ${result.user?.username || result.deposit.userId}!`,
      deposit: result.deposit,
      user: result.user
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post('/api/admin/deposits/:id/reject', requireAdminAuth, async (req, res) => {
  try {
    const dep = await db.rejectDepositRequest(req.params.id, req.body?.adminNote || 'TxID could not be verified');
    if (!dep) {
      return res.status(400).json({ success: false, error: 'Deposit not found or already processed' });
    }
    res.json({ success: true, message: `Rejected deposit ${dep.id}`, deposit: dep });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post('/api/admin/deposits/:id/verify', requireAdminAuth, async (req, res) => {
  try {
    const dep = await db.getDepositById(req.params.id);
    if (!dep) return res.status(404).json({ success: false, error: 'Deposit record not found' });
    if (dep.status === 'Approved' || dep.status === 'Rejected') {
      return res.json({ success: true, message: `Deposit is already ${dep.status}`, deposit: dep });
    }

    const settings = await db.getAllSettings();
    const netKey = dep.networkKey || cryptoVerifier.normalizeNetworkKey(dep.network);
    const cfg = cryptoVerifier.NETWORK_CONFIGS[netKey];
    const expectedRecipient = dep.recipientAddress || (cfg ? settings.deposit_addresses?.[cfg.settingField] : '');
    if (!expectedRecipient) {
      return res.status(400).json({ success: false, error: 'Recipient wallet address is not configured for this network' });
    }

    const intent = dep.intentId ? await db.getDepositIntent(dep.intentId, dep.userId) : null;
    const verification = await cryptoVerifier.verifyCryptoDepositOnChain({
      network: netKey,
      txHash: dep.txHash,
      expectedRecipient,
      intentCreatedAtMs: intent ? new Date(intent.createdAt).getTime() : null
    });

    if (verification.verdict === 'VERIFIED_CONFIRMED') {
      const updated = await db.approveDepositRequest(dep.id, 'On-chain verified by Admin desk', {
        autoCredited: false,
        verifiedMeta: {
          amount: verification.receivedAmount,
          confirmations: verification.confirmations,
          verificationStatus: 'Verified',
          verificationDetails: verification.reason,
          blockNumber: verification.blockNumber,
          senderAddress: verification.senderAddress
        }
      });
      return res.json({
        success: true,
        message: `Verified on-chain (${verification.receivedAmount.toFixed(2)} USDT, ${verification.confirmations} confirmations) & credited!`,
        deposit: updated?.deposit || dep,
        user: updated?.user || null
      });
    }

    if (verification.verdict === 'PENDING_CONFIRMATIONS') {
      const updated = await db.updateDepositVerificationState(dep.id, {
        status: 'Confirming',
        confirmations: verification.confirmations,
        requiredConfirmations: verification.requiredConfirmations,
        verificationStatus: 'Confirming',
        verificationDetails: verification.reason,
        blockNumber: verification.blockNumber,
        senderAddress: verification.senderAddress
      });
      return res.json({ success: true, message: verification.reason, deposit: updated || dep });
    }

    const updated = await db.updateDepositVerificationState(dep.id, {
      verificationStatus: verification.verdict,
      verificationDetails: verification.reason
    });
    return res.status(400).json({ success: false, error: verification.reason, deposit: updated || dep });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 9C. Admin Support Tickets Queue
app.get('/api/admin/tickets', requireAdminAuth, async (req, res) => {
  try {
    const status = req.query.status || 'all';
    const tickets = await db.getTickets({ status, limit: 150 });
    res.json({ success: true, tickets });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.put('/api/admin/tickets/:id/reply', requireAdminAuth, async (req, res) => {
  try {
    const { adminReply, status = 'Resolved' } = req.body;
    const updated = await db.replyTicket(req.params.id, adminReply, status);
    if (!updated) return res.status(404).json({ success: false, error: 'Support ticket not found' });
    res.json({ success: true, message: `Ticket ${updated.id} updated`, ticket: updated });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 10. Admin Topix Audit Logs
app.get('/api/admin/topix/logs', requireAdminAuth, async (req, res) => {
  const logs = await db.getTopixLogs(50);
  res.json({ success: true, logs });
});

// 10B. Admin Comprehensive Security & Action Audit Logs
app.get('/api/admin/audit-logs', requireAdminAuth, async (req, res) => {
  try {
    const { category, search, limit = 50, page = 1 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);
    const result = await db.getAuditLogs({ category, search, limit: Number(limit), offset });
    res.json({ success: true, total: result.total, page: Number(page), logs: result.logs });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// ==================== ADMIN PRODUCT & CATALOG MANAGEMENT ====================

// 1. List All Products (Admin view - includes wholesale codes & inventory)
app.get('/api/admin/games', requireAdminAuth, async (req, res) => {
  try {
    const [allGames, settings] = await Promise.all([db.getGames(true), db.getAllSettings()]);
    const customCategories = Array.isArray(settings.custom_categories)
      ? settings.custom_categories.map(c => String(c || '').trim()).filter(Boolean)
      : [];
    res.json({ success: true, games: allGames, categories: customCategories });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 1B. Admin Storefront Custom Categories Management
app.post('/api/admin/categories', requireAdminAuth, async (req, res) => {
  try {
    const rawName = String(req.body?.name || '').trim().replace(/\s+/g, ' ');
    if (!rawName || rawName.length < 2 || rawName.length > 32) {
      return res.status(400).json({ success: false, error: 'Category name must be 2 to 32 characters' });
    }
    const lower = rawName.toLowerCase();
    if (['all', 'trending', 'games', 'default'].includes(lower)) {
      return res.status(400).json({ success: false, error: `"${rawName}" is a built-in storefront section.` });
    }
    const settings = await db.getAllSettings();
    const existing = Array.isArray(settings.custom_categories)
      ? settings.custom_categories.map(c => String(c || '').trim()).filter(Boolean)
      : [];
    if (existing.some(c => c.toLowerCase() === lower)) {
      return res.status(400).json({ success: false, error: `Category "${rawName}" already exists.` });
    }
    const updatedList = [...existing, rawName];
    await db.saveSettings({ custom_categories: updatedList });
    db.invalidateGameCache();
    res.json({ success: true, message: `Category "${rawName}" created!`, categories: updatedList });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/admin/categories/:name', requireAdminAuth, async (req, res) => {
  try {
    const targetName = decodeURIComponent(String(req.params.name || '')).trim();
    const lower = targetName.toLowerCase();
    const settings = await db.getAllSettings();
    const existing = Array.isArray(settings.custom_categories)
      ? settings.custom_categories.map(c => String(c || '').trim()).filter(Boolean)
      : [];
    const updatedList = existing.filter(c => c.toLowerCase() !== lower);
    await db.saveSettings({ custom_categories: updatedList });

    // Revert products tagged with deleted category back to 'Games'
    const allGames = await db.getGames(true);
    for (const g of allGames) {
      if (String(g.category || '').trim().toLowerCase() === lower) {
        await db.updateGame(g.id, { category: 'Games' });
      }
    }
    db.invalidateGameCache();
    res.json({ success: true, message: `Category "${targetName}" removed (products reverted to Games).`, categories: updatedList });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Topix Requirements & Server Options Cache + Helpers
const topixReqCache = new Map();
const TOPIX_REQ_CACHE_TTL_MS = 10 * 60 * 1000;

function formatTopixOptionLabel(val, serverMap = {}) {
  const key = String(val || '').trim();
  const knownRegions = {
    os_asia: 'Asia (os_asia)',
    os_euro: 'Europe (os_euro)',
    os_usa: 'America / USA (os_usa)',
    os_cht: 'TW / HK / MO (os_cht)',
    asia: 'Asia',
    europe: 'Europe',
    eu: 'Europe',
    na: 'North America',
    usa: 'USA',
    sea: 'Southeast Asia',
    global: 'Global'
  };
  const lower = key.toLowerCase();
  if (knownRegions[lower]) return knownRegions[lower];
  if (serverMap && serverMap[key] && String(serverMap[key]).trim() !== key) {
    return `${String(serverMap[key]).trim()} (${key})`;
  }
  return key.replace(/^os_/i, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function inferDefaultTopixCode(gameIdOrCode, name = '') {
  const raw = String(gameIdOrCode || '').trim().toLowerCase();
  if (TOPIX_GAME_MAP[raw]) return TOPIX_GAME_MAP[raw];
  const combined = `${raw} ${String(name || '').toLowerCase()}`;
  if (/genshin/i.test(combined) && !raw.includes('genshin_')) return 'genshin_un';
  if (/pubg/i.test(combined)) return 'pubgm';
  if (/\bmlbb\b|mobile\s*legends/i.test(combined) && !raw.includes('mlbb_')) return 'mlbb';
  if (/roblox/i.test(combined)) return 'roblox';
  if (/free\s*fire/i.test(combined) && !raw.includes('freefire_')) return 'freefire_bd';
  if (/call\s*of\s*duty|\bcodm\b/i.test(combined) && !raw.includes('codm_')) return 'codm_sgmy';
  if (/honor\s*of\s*kings|\bhok\b/i.test(combined)) return 'hok';
  return raw || null;
}

async function fetchTopixGameRequirements(gameCode, forceRefresh = false) {
  const code = String(gameCode || '').trim();
  if (!code) return { found: false, error: 'Topix code required' };

  const cacheKey = code.toLowerCase();
  const cached = !forceRefresh ? topixReqCache.get(cacheKey) : null;
  if (cached && (Date.now() - cached.ts) < TOPIX_REQ_CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const fieldsRes = await topix.getGameFields(code);
    if (!fieldsRes || Number(fieldsRes.code) >= 400 || !fieldsRes.info) {
      return {
        topixCode: code,
        found: false,
        error: (fieldsRes && fieldsRes.message) || `Topix game "${code}" requirements not found`
      };
    }

    const info = fieldsRes.info || {};
    const fields = Array.isArray(info.fields) ? info.fields.map(f => String(f).trim()) : [];
    const rawInputs = Array.isArray(info.inputs) ? info.inputs : [];
    const isVoucher = Boolean(info.voucher || (fields.length === 0 && rawInputs.length === 0 && /gift\s*card|voucher|pin/i.test(String(info.notes || info.instructions || ''))));

    let serverMap = {};
    const needsServerFetch = !isVoucher && rawInputs.some(inp =>
      inp && (inp.key === 'serverid' || inp.type === 'select') &&
      (!Array.isArray(inp.options) || inp.options.length === 0)
    );
    if (needsServerFetch) {
      try {
        const srvRes = await topix.getServerData(code);
        const rawSrv = (srvRes && (srvRes.servers || srvRes.info)) || {};
        if (rawSrv && typeof rawSrv === 'object' && !Array.isArray(rawSrv)) {
          serverMap = rawSrv;
        }
      } catch (e) {}
    }

    let normalizedInputs = [];
    if (rawInputs.length > 0) {
      normalizedInputs = rawInputs.map(inp => {
        const key = String(inp.key || '').trim();
        let options = [];
        if (Array.isArray(inp.options) && inp.options.length > 0) {
          options = inp.options.map(opt => {
            if (opt && typeof opt === 'object') {
              const val = String(opt.value ?? opt.id ?? opt.code ?? '').trim();
              const lbl = String(opt.label ?? opt.name ?? formatTopixOptionLabel(val, serverMap)).trim();
              return { value: val, label: lbl };
            }
            const val = String(opt).trim();
            return { value: val, label: formatTopixOptionLabel(val, serverMap) };
          }).filter(o => o.value);
        } else if (key === 'serverid' && Object.keys(serverMap).length > 0) {
          options = Object.entries(serverMap).map(([k, v]) => ({
            value: String(k).trim(),
            label: formatTopixOptionLabel(k, { [k]: v })
          }));
        }
        return {
          key,
          label: String(inp.label || (key === 'userid' ? 'User ID' : key === 'serverid' ? 'Server / Zone ID' : key)).trim(),
          type: options.length > 0 ? 'select' : String(inp.type || 'text').trim(),
          required: inp.required !== false,
          secret: Boolean(inp.secret),
          options
        };
      });
    } else if (!isVoucher) {
      // Derive inputs cleanly from info.fields if inputs array was omitted
      normalizedInputs = fields.map(key => {
        if (key === 'serverid' && Object.keys(serverMap).length > 0) {
          return {
            key,
            label: 'Server / Region',
            type: 'select',
            required: true,
            secret: false,
            options: Object.entries(serverMap).map(([k, v]) => ({
              value: String(k).trim(),
              label: formatTopixOptionLabel(k, { [k]: v })
            }))
          };
        }
        return {
          key,
          label: key === 'userid' ? 'User ID' : key === 'serverid' ? 'Server ID' : 'Character Name',
          type: 'text',
          required: true,
          secret: false,
          options: []
        };
      });
    }

    const requiredFields = normalizedInputs.length > 0 ? normalizedInputs.map(i => i.key) : fields;
    const requiresZone = !isVoucher && (requiredFields.includes('serverid') || normalizedInputs.some(i => i.key === 'serverid'));
    const requiresCharname = !isVoucher && (requiredFields.includes('charname') || normalizedInputs.some(i => i.key === 'charname'));
    const flowType = isVoucher ? 'Voucher Code' : (requiresZone ? 'Player ID + Zone ID' : 'Player ID Top-Up');

    const result = {
      topixCode: code,
      found: true,
      isVoucher,
      requiresZone,
      requiresCharname,
      loginMode: Boolean(info.login_mode),
      requiredFields,
      inputSchema: normalizedInputs,
      fieldNotes: String(info.instructions || info.notes || '').trim(),
      flowType
    };
    topixReqCache.set(cacheKey, { ts: Date.now(), data: result });
    return result;
  } catch (err) {
    return { topixCode: code, found: false, error: err.message };
  }
}

// 2. Add New Game Product (Admin - automatically fetches Topix field requirements if linked)
app.post('/api/admin/games', requireAdminAuth, async (req, res) => {
  try {
    const {
      name, category, isTrending, apiProvider, smileRegion, publisher, type, badge, requiresZone, topixGameCode,
      image, coverArt, currencyName, packages, requiredFields, inputSchema,
      isVoucher, requiresCharname, fieldNotes
    } = req.body;
    if (!name || name.trim().length === 0) {
      return res.status(400).json({ success: false, error: 'Product name is required' });
    }
    const cleanId = (req.body.id || name).toLowerCase().replace(/[^a-z0-9_-]/g, '').trim();
    if (!cleanId) {
      return res.status(400).json({ success: false, error: 'Valid Product Slug/ID is required' });
    }

    const normalizedProvider = String(apiProvider || 'topix').trim().toLowerCase() === 'smileone' ? 'smileone' : 'topix';
    const resolvedTopixCode = (topixGameCode && topixGameCode.trim())
      ? topixGameCode.trim()
      : (normalizedProvider === 'smileone' ? cleanId : inferDefaultTopixCode(cleanId, name));

    let reqMeta = null;
    const hasCustomSchema = Array.isArray(inputSchema) && (inputSchema.length > 0 || isVoucher === true);
    if (normalizedProvider !== 'smileone' && !hasCustomSchema && resolvedTopixCode && TOPIX_CONFIG.apiKey && req.body.autoFetchRequirements !== false) {
      const liveReq = await fetchTopixGameRequirements(resolvedTopixCode);
      if (liveReq && liveReq.found) reqMeta = liveReq;
    }

    const created = await db.addGame({
      id: cleanId,
      name: name.trim(),
      category: String(category || '').trim() || 'Games',
      isTrending: Boolean(isTrending),
      apiProvider: String(apiProvider || 'topix').trim().toLowerCase() || 'topix',
      smileRegion: smileOne.normalizeRegion(smileRegion) || 'br',
      publisher: publisher || 'Official Publisher',
      type: reqMeta ? reqMeta.flowType : (type || 'Player ID Top-Up'),
      badge: badge || 'Popular',
      requiresZone: reqMeta ? reqMeta.requiresZone : Boolean(requiresZone),
      requiresCharname: reqMeta ? reqMeta.requiresCharname : Boolean(requiresCharname),
      isVoucher: reqMeta ? reqMeta.isVoucher : Boolean(isVoucher),
      requiredFields: reqMeta ? reqMeta.requiredFields : requiredFields,
      inputSchema: reqMeta ? reqMeta.inputSchema : inputSchema,
      fieldNotes: reqMeta ? reqMeta.fieldNotes : (fieldNotes || ''),
      topixGameCode: topixGameCode ? topixGameCode.trim() : (reqMeta ? resolvedTopixCode : null),
      image: image || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=600&q=80',
      coverArt: coverArt || 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80',
      currencyName: currencyName || 'Diamonds 💎',
      packages: Array.isArray(packages) ? packages : []
    });

    res.json({
      success: true,
      requirementsFetched: Boolean(reqMeta),
      message: reqMeta
        ? `Product "${created.name}" created with live Topix requirements (${reqMeta.isVoucher ? 'Voucher' : reqMeta.requiredFields.join(' + ')})!`
        : `Product "${created.name}" created successfully!`,
      game: created
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2B. Fetch Live Topix Requirements Preview for Any Game Code (Admin)
app.get('/api/admin/topix/requirements/:gameCode', requireAdminAuth, async (req, res) => {
  try {
    const code = String(req.params.gameCode || '').trim();
    if (!code) return res.status(400).json({ success: false, error: 'Game code required' });
    const requirements = await fetchTopixGameRequirements(code, req.query.refresh === '1');
    if (!requirements.found) {
      return res.status(404).json({ success: false, error: requirements.error || `Requirements not found for "${code}"`, requirements });
    }
    res.json({ success: true, requirements });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2C. Sync Live Topix Requirements onto Existing Catalog Products (1 or all)
app.post('/api/admin/games/sync-requirements', requireAdminAuth, async (req, res) => {
  try {
    const scopeId = req.body.gameId && req.body.gameId !== 'all' ? String(req.body.gameId).trim().toLowerCase() : null;
    const targets = scopeId ? [await db.getGame(scopeId)].filter(Boolean) : await db.getGames(true);
    let updatedCount = 0;
    const results = [];

    for (const g of targets) {
      if (String(g.apiProvider || 'topix').toLowerCase() === 'smileone') continue;
      const code = g.topixGameCode || inferDefaultTopixCode(g.id, g.name);
      if (!code) continue;
      const reqMeta = await fetchTopixGameRequirements(code, true);
      if (reqMeta && reqMeta.found) {
        const updated = await db.updateGame(g.id, {
          topixGameCode: g.topixGameCode || code,
          type: reqMeta.flowType,
          requiresZone: reqMeta.requiresZone,
          requiresCharname: reqMeta.requiresCharname,
          isVoucher: reqMeta.isVoucher,
          requiredFields: reqMeta.requiredFields,
          inputSchema: reqMeta.inputSchema,
          fieldNotes: reqMeta.fieldNotes
        });
        updatedCount++;
        results.push({ gameId: g.id, name: g.name, topixCode: code, flowType: reqMeta.flowType, requiredFields: reqMeta.requiredFields, isVoucher: reqMeta.isVoucher, updated: Boolean(updated) });
      }
      // Gentle pause to respect Topix rate limits when batch-syncing
      if (targets.length > 1) await new Promise(r => setTimeout(r, 200));
    }

    res.json({
      success: true,
      updatedCount,
      results,
      message: `Synced live Topix input requirements for ${updatedCount} product(s)!`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. Update Existing Game Product (Admin)
app.put('/api/admin/games/:id', requireAdminAuth, async (req, res) => {
  try {
    const gameId = req.params.id.trim();
    const existing = await db.getGame(gameId);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    const patch = { ...req.body };
    if (patch.isTrending !== undefined) patch.isTrending = Boolean(patch.isTrending);
    if (patch.category !== undefined) patch.category = String(patch.category || '').trim() || 'Games';
    if (patch.apiProvider !== undefined) patch.apiProvider = String(patch.apiProvider || 'topix').trim().toLowerCase() === 'smileone' ? 'smileone' : 'topix';
    if (patch.smileRegion !== undefined) patch.smileRegion = smileOne.normalizeRegion(patch.smileRegion) || 'br';
    const effectiveProvider = patch.apiProvider || String(existing.apiProvider || 'topix').toLowerCase();
    const code = patch.topixGameCode || existing.topixGameCode || inferDefaultTopixCode(gameId, patch.name || existing.name);
    if (effectiveProvider !== 'smileone' && patch.fetchRequirements === true && code && TOPIX_CONFIG.apiKey) {
      const reqMeta = await fetchTopixGameRequirements(code, true);
      if (reqMeta && reqMeta.found) {
        patch.topixGameCode = code;
        patch.type = reqMeta.flowType;
        patch.requiresZone = reqMeta.requiresZone;
        patch.requiresCharname = reqMeta.requiresCharname;
        patch.isVoucher = reqMeta.isVoucher;
        patch.requiredFields = reqMeta.requiredFields;
        patch.inputSchema = reqMeta.inputSchema;
        patch.fieldNotes = reqMeta.fieldNotes;
      }
    }
    delete patch.fetchRequirements;
    delete patch.autoFetchRequirements;
    const updated = await db.updateGame(gameId, patch);
    res.json({
      success: true,
      message: `Product "${updated.name}" updated successfully!`,
      game: updated
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Delete Game Product (Admin)
app.delete('/api/admin/games/:id', requireAdminAuth, async (req, res) => {
  try {
    const gameId = req.params.id.trim();
    await db.deleteGame(gameId);
    res.json({ success: true, message: `Product ${gameId} removed successfully` });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. Add Package to Game (Admin)
app.post('/api/admin/games/:id/packages', requireAdminAuth, async (req, res) => {
  try {
    const gameId = req.params.id.trim();
    const { name, denom, amount, price, rawPrice, coinRate, basePrice, profitPercent, resellerPrice, resellerProfitPercent, discount } = req.body;
    if (!name || isNaN(Number(price))) {
      return res.status(400).json({ success: false, error: 'Package Name and valid price are required' });
    }
    const rawVal = rawPrice !== undefined && rawPrice !== null
      ? Number(rawPrice)
      : (basePrice !== undefined && basePrice !== null ? Number(basePrice) : Number(price));
    const updated = await db.addPackage(gameId, {
      name: name.trim(),
      denom: String(denom || amount || '100').trim(),
      amount: Number(amount) || 100,
      price: Number(price),
      rawPrice: rawVal,
      coinRate: coinRate !== undefined && coinRate !== null ? Number(coinRate) : null,
      basePrice: rawVal,
      profitPercent: (profitPercent !== undefined && profitPercent !== null) ? Number(profitPercent) : 1.5,
      resellerPrice: resellerPrice !== undefined && resellerPrice !== null ? Number(resellerPrice) : null,
      resellerProfitPercent: resellerProfitPercent !== undefined && resellerProfitPercent !== null ? Number(resellerProfitPercent) : null,
      discount: discount || null
    });
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Game not found' });
    }
    res.json({
      success: true,
      message: `Package "${name}" added to ${updated.name}!`,
      game: updated
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. Delete Package from Game (Admin)
app.delete('/api/admin/games/:id/packages/:packageId', requireAdminAuth, async (req, res) => {
  try {
    const gameId = req.params.id.trim();
    const packageId = req.params.packageId.trim();
    const updated = await db.deletePackage(gameId, packageId);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Game or package not found' });
    }
    await db.logAuditEvent({
      action: 'PACKAGE_DELETE',
      category: 'Catalog',
      details: `Deleted package ${packageId} from ${updated.name}`,
      metadata: { gameId, packageId }
    });
    res.json({ success: true, message: 'Package removed successfully', game: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6B. Update Individual Package Details (Admin)
app.put('/api/admin/games/:id/packages/:packageId', requireAdminAuth, async (req, res) => {
  try {
    const gameId = req.params.id.trim();
    const packageId = req.params.packageId.trim();
    const updated = await db.updatePackage(gameId, packageId, req.body);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Game or package not found' });
    }
    res.json({ success: true, message: 'Package updated successfully', game: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6C. Toggle Game Storefront Visibility (Active / Inactive)
app.patch('/api/admin/games/:id/toggle-active', requireAdminAuth, async (req, res) => {
  try {
    const gameId = req.params.id.trim();
    const updated = await db.toggleGameActive(gameId);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Game not found' });
    }
    res.json({
      success: true,
      message: `Product "${updated.name}" is now ${updated.isActive ? 'Active (Live on Store)' : 'Hidden (Inactive)'}`,
      game: updated
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 7. Live Wholesale Games List from Topix for 1-Click Import (returns ALL games A-Z)
function parseTopixGamesDataList(data) {
  if (!data || !data.info) return [];
  if (Array.isArray(data.info)) {
    return data.info
      .map(item => ({
        code: String(item.code || item.game || item.id || '').trim(),
        name: String(item.name || item.title || item.code || '').trim(),
        image: item.image || item.img || null
      }))
      .filter(g => g.code)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
  }
  if (typeof data.info === 'object') {
    return Object.entries(data.info)
      .map(([code, val]) => {
        if (val && typeof val === 'object') {
          return {
            code: String(val.code || code).trim(),
            name: String(val.name || val.title || code).trim(),
            image: val.image || val.img || null
          };
        }
        const [name, img] = String(val).split('|');
        return {
          code: String(code).trim(),
          name: (name && name.trim()) || code,
          image: img ? img.trim() : null
        };
      })
      .filter(g => g.code)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
  }
  return [];
}

app.get('/api/admin/topix/available-games', requireAdminAuth, async (req, res) => {
  try {
    const data = await callTopixWithRetry(() => topix.getGamesData(), { retries: 1, retryDelayMs: 2500 });
    if (isTopixRateLimitResponse(data)) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        error: data.message || 'Topix API rate limit hit while loading games. Please wait a moment and try again.'
      });
    }
    const parsedList = parseTopixGamesDataList(data);
    if (parsedList.length > 0 || (data && data.info)) {
      return res.json({ success: true, total: parsedList.length, games: parsedList });
    }
    if (data && Number(data.code) >= 400) {
      return res.status(Number(data.code) === 504 ? 504 : 502).json({
        success: false,
        error: data.message || 'Failed to load Topix games list.'
      });
    }
    res.json({ success: true, total: 0, games: [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 8. Live Wholesale Denominations for a Topix Game Code (for quick package import)
app.get('/api/admin/topix/catalog/:gameCode', requireAdminAuth, async (req, res) => {
  try {
    const data = await callTopixWithRetry(() => topix.getPricelist(req.params.gameCode), { retries: 1 });
    if (isTopixRateLimitResponse(data)) {
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryAfterSeconds: extractRetryAfterSeconds(data, 14),
        error: data.message || 'Topix API rate limit hit. Please wait a moment and try again.'
      });
    }
    if (!data || (data.code && Number(data.code) >= 400)) {
      return res.status(Number(data?.code) === 504 ? 504 : 502).json({
        success: false,
        error: (data && data.message) || 'Failed to load Topix denominations'
      });
    }
    const entries = extractTopixDenomEntries(data);
    const cleanDenoms = Object.fromEntries(entries);
    res.json({ success: true, denominations: cleanDenoms });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: Detect currency name and icon from game code or name
function getGameCurrencyInfo(code, gameName) {
  const c = String(code || '').toLowerCase();
  const n = String(gameName || '').toLowerCase();

  if (c.includes('freefire') || n.includes('free fire')) return { name: 'Diamonds', icon: '💎', unit: 'Diamonds' };
  if (c.includes('pubg') || n.includes('pubg')) return { name: 'UC', icon: '🟡', unit: 'UC' };
  if (c.includes('mlbb') || n.includes('mobile legends')) return { name: 'Diamonds', icon: '💎', unit: 'Diamonds' };
  if (c.includes('roblox') || n.includes('roblox')) return { name: 'Robux', icon: '🪙', unit: 'Robux' };
  if (c.includes('genshin') || n.includes('genshin')) return { name: 'Genesis Crystals', icon: '✨', unit: 'Crystals' };
  if (c.includes('bloodstrike') || n.includes('blood strike')) return { name: 'Gold', icon: '🪙', unit: 'Gold' };
  if (c.includes('hok') || n.includes('honor of kings')) return { name: 'Tokens', icon: '💠', unit: 'Tokens' };
  if (c.includes('codm') || n.includes('call of duty')) return { name: 'CP', icon: '🟡', unit: 'CP' };
  if (c.includes('fcmobile') || c.includes('eafc') || n.includes('fc mobile') || n.includes('ea sports')) return { name: 'FC Points', icon: '⚽', unit: 'FC Points' };
  if (c.includes('valorant') || n.includes('valorant')) return { name: 'VP', icon: '🎯', unit: 'VP' };
  if (c.includes('clash') || n.includes('clash of clans')) return { name: 'Gems', icon: '💎', unit: 'Gems' };
  if (c.includes('brawl') || n.includes('brawl stars')) return { name: 'Gems', icon: '💎', unit: 'Gems' };
  if (c.includes('fortnite') || n.includes('fortnite')) return { name: 'V-Bucks', icon: '⚡', unit: 'V-Bucks' };
  if (c.includes('steam') || n.includes('steam')) return { name: 'Wallet Code', icon: '🎮', unit: 'USD' };
  if (c.includes('honkai') || n.includes('star rail')) return { name: 'Oneiric Shards', icon: '✨', unit: 'Shards' };
  if (c.includes('ragnarok') || n.includes('ragnarok')) return { name: 'BCC', icon: '🐱', unit: 'Coins' };
  if (c.includes('arenabreakout') || n.includes('arena breakout')) return { name: 'Bonds', icon: '🪙', unit: 'Bonds' };
  if (c.includes('undawn') || n.includes('undawn')) return { name: 'RC', icon: '🪙', unit: 'RC' };
  if (c.includes('farlight') || n.includes('farlight')) return { name: 'Diamonds', icon: '💎', unit: 'Diamonds' };
  if (c.includes('wildrift') || n.includes('wild rift')) return { name: 'Wild Cores', icon: '💠', unit: 'Wild Cores' };

  return { name: 'Coins', icon: '🪙', unit: 'Coins' };
}

// Helper: Format topix denomination into a clean, human-readable package title
function formatTopixPackageName(denomKey, currencyInfo) {
  const k = String(denomKey || '').trim();
  if (!k) return `Item Pack`;

  // If key already contains alphabetic description (e.g. "Weekly Membership", "300 Robux", "First Purchase Pack")
  if (/[a-zA-Z]/.test(k)) {
    return k;
  }

  // Pure numeric key (e.g. "60", "325", "115")
  const num = parseInt(k, 10);
  if (!isNaN(num) && num > 0) {
    return `${k} ${currencyInfo.name} ${currencyInfo.icon}`;
  }

  return `${k} ${currencyInfo.name}`;
}

// Helper: Extract numeric amount from denom key
function parseTopixAmount(denomKey) {
  const k = String(denomKey || '').trim();
  const match = k.match(/(\d+)/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return 1;
}

function extractTopixDenomEntries(priceRes) {
  if (!priceRes || typeof priceRes !== 'object') return [];
  const IGNORED_KEYS = new Set(['code', 'status', 'message', 'error', 'detail', 'success', 'currency']);
  let source = priceRes;
  if (priceRes.info && typeof priceRes.info === 'object' && !Array.isArray(priceRes.info)) {
    source = priceRes.info;
  } else if (priceRes.denominations && typeof priceRes.denominations === 'object' && !Array.isArray(priceRes.denominations)) {
    source = priceRes.denominations;
  } else if (priceRes.data && typeof priceRes.data === 'object' && !Array.isArray(priceRes.data)) {
    source = priceRes.data;
  }
  if (Array.isArray(source)) {
    return source
      .map(item => {
        if (!item || typeof item !== 'object') return null;
        const k = String(item.denom ?? item.name ?? item.id ?? '').trim();
        const v = Number(item.price ?? item.rawPrice ?? item.amount_usd ?? item.rate);
        return (k && Number.isFinite(v) && v > 0) ? [k, v] : null;
      })
      .filter(Boolean);
  }
  return Object.entries(source).filter(([k, v]) => {
    if (IGNORED_KEYS.has(String(k).trim().toLowerCase())) return false;
    const num = Number(v);
    return Number.isFinite(num) && num > 0;
  }).map(([k, v]) => [String(k).trim(), Number(v)]);
}

// 9. 1-Click Auto Import Product from Topix with All Packs & Exact Names
app.post('/api/admin/topix/auto-import', requireAdminAuth, async (req, res) => {
  try {
    const { gameCode, name, image, category, allowFallbackPack } = req.body;
    if (!gameCode) {
      return res.status(400).json({ success: false, error: 'Topix Game Code is required' });
    }

    const code = String(gameCode).trim();
    const gameName = String(name || code).trim();
    const cleanId = code.toLowerCase().replace(/[^a-z0-9_-]/g, '');

    // 1. Fetch live denominations sequentially; return 429 + retryAfterSeconds fast so client handles cooldown visibly
    const priceRes = await topix.getPricelist(code);
    if (isTopixRateLimitResponse(priceRes)) {
      const waitSec = extractRetryAfterSeconds(priceRes, 14);
      return res.status(429).json({
        success: false,
        rateLimited: true,
        retryable: true,
        retryAfterSeconds: waitSec,
        error: `Topix rate limit hit (${waitSec}s cooldown) while importing ${gameName}.`
      });
    }
    if (priceRes && (Number(priceRes.code) === 504 || Number(priceRes._httpStatus) === 504)) {
      return res.status(504).json({
        success: false,
        retryable: true,
        error: `Topix denominations request timed out for ${gameName}.`
      });
    }
    if (!priceRes || typeof priceRes !== 'object' || (priceRes.code && Number(priceRes.code) >= 400)) {
      return res.status(502).json({
        success: false,
        retryable: true,
        error: (priceRes && (priceRes.message || priceRes.error)) || `Topix returned an error for ${gameName}.`
      });
    }

    const denomEntries = extractTopixDenomEntries(priceRes);
    if (denomEntries.length === 0 && !allowFallbackPack) {
      return res.status(422).json({
        success: false,
        retryable: true,
        error: `Topix returned 0 packs for "${gameName}" (${code}). Skipped saving dummy 1-pack placeholder.`
      });
    }

    let reqMeta = null;
    await sleepMs(250);
    try {
      const fieldsRes = await callTopixWithRetry(() => fetchTopixGameRequirements(code), { retries: 1 });
      if (fieldsRes && fieldsRes.found) {
        reqMeta = fieldsRes;
      }
    } catch (e) {
      console.warn(`[Auto-Import] Requirements fetch warning for ${code}:`, e.message);
    }

    // 2. Determine currency info, saved profit margin, & Topix requirements
    const currencyInfo = getGameCurrencyInfo(code, gameName);
    const rawSavedMargin = await db.getSetting('defaultProfitPercent', 15);
    const savedMargin = (rawSavedMargin !== null && rawSavedMargin !== undefined && !isNaN(Number(rawSavedMargin)))
      ? Number(rawSavedMargin)
      : 15;
    const isVoucher = reqMeta ? reqMeta.isVoucher : false;
    const requiresZone = reqMeta ? reqMeta.requiresZone : (code.includes('mlbb') || code.includes('genshin') || code.includes('honkai') || code.includes('tower'));
    const requiresCharname = reqMeta ? reqMeta.requiresCharname : false;
    const requiredFields = reqMeta ? reqMeta.requiredFields : (isVoucher ? [] : (requiresZone ? ['userid', 'serverid'] : ['userid']));
    const inputSchema = reqMeta ? reqMeta.inputSchema : [];
    const flowType = reqMeta ? reqMeta.flowType : (isVoucher ? 'Voucher Code' : (requiresZone ? 'Player ID + Zone ID' : 'Player ID Top-Up'));

    // 3. Build ALL packages from wholesale denoms
    let packages = [];

    if (denomEntries.length > 0) {
      packages = denomEntries.map(([k, val], idx) => {
        const wholesalePrice = Number(val) || 1.00;
        const retailPrice = db.computeRetailFromRaw(wholesalePrice, savedMargin);
        const packName = formatTopixPackageName(k, currencyInfo);
        const amount = parseTopixAmount(k);

        return {
          id: `${cleanId}-p${idx + 1}`,
          denom: k,
          name: packName,
          amount: amount,
          price: retailPrice,
          rawPrice: wholesalePrice,
          basePrice: wholesalePrice,
          profitPercent: savedMargin,
          discount: idx === 1 ? '5% OFF' : idx === 2 ? 'Hot' : idx === 3 ? 'Best Value' : idx === 4 ? 'Popular' : null
        };
      });
    } else {
      packages = [
        {
          id: `${cleanId}-p1`,
          denom: '100',
          name: `100 ${currencyInfo.name} ${currencyInfo.icon}`,
          amount: 100,
          price: 1.25,
          rawPrice: 1.00,
          basePrice: 1.00,
          profitPercent: savedMargin,
          discount: null
        }
      ];
    }

    const created = await db.addGame({
      id: cleanId,
      name: gameName,
      category: category || (isVoucher ? 'gift_cards' : 'popular'),
      publisher: 'Official Publisher',
      type: flowType,
      badge: 'Popular',
      requiresZone,
      requiresCharname,
      isVoucher,
      requiredFields,
      inputSchema,
      fieldNotes: reqMeta ? reqMeta.fieldNotes : '',
      topixGameCode: code,
      image: image || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=600&q=80',
      coverArt: image || 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80',
      currencyName: `${currencyInfo.name} ${currencyInfo.icon}`,
      packages: packages
    });

    res.json({
      success: true,
      message: `Successfully imported "${created.name}" with all ${packages.length} packages!`,
      game: created,
      packagesCount: packages.length
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==================== CATALOG SCAN & FIX (DETECT & REPAIR PRODUCT / DENOM CHANGES) ====================
const catalogScanState = {
  running: false,
  phase: 'idle', // 'idle' | 'scanning' | 'fixing' | 'done' | 'error'
  totalGames: 0,
  completedGames: 0,
  percent: 0,
  currentGameName: null,
  currentGameCode: null,
  waitNote: '',
  scannedAt: null,
  summary: null,
  items: []
};

function getCatalogScanSnapshot() {
  return {
    running: Boolean(catalogScanState.running),
    phase: catalogScanState.phase,
    totalGames: catalogScanState.totalGames,
    completedGames: catalogScanState.completedGames,
    percent: catalogScanState.percent,
    currentGameName: catalogScanState.currentGameName,
    currentGameCode: catalogScanState.currentGameCode,
    waitNote: catalogScanState.waitNote,
    scannedAt: catalogScanState.scannedAt,
    summary: catalogScanState.summary,
    items: catalogScanState.items
  };
}

function normalizeCatalogTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(cheapest|cheap|direct|login|topup|top-up|global|official)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findSuggestedTopixReplacement(localGame, topixUpstreamList = []) {
  if (!localGame || !Array.isArray(topixUpstreamList) || topixUpstreamList.length === 0) return null;
  const localCode = String(localGame.topixGameCode || localGame.id || '').trim().toLowerCase();
  const normName = normalizeCatalogTitle(localGame.name || '');

  // 1. Exact normalized title match
  if (normName) {
    const exactTitleHit = topixUpstreamList.find(u => normalizeCatalogTitle(u.name) === normName);
    if (exactTitleHit && exactTitleHit.code.toLowerCase() !== localCode) {
      return { suggestedCode: exactTitleHit.code, suggestedName: exactTitleHit.name, matchReason: 'Exact title match' };
    }
  }

  // 2. Prefix / stripped-suffix code match (e.g. freefire_bd_cheap -> freefire_bd, aniimo_login -> aniimo)
  const strippedCode = localCode.replace(/_(cheap|cheapest|login|direct|new|v2|old)$/i, '');
  if (strippedCode && strippedCode !== localCode) {
    const codeHit = topixUpstreamList.find(u => String(u.code).toLowerCase() === strippedCode);
    if (codeHit) {
      return { suggestedCode: codeHit.code, suggestedName: codeHit.name, matchReason: 'Closest Topix code' };
    }
  }

  // 3. Token overlap on game name (>= 2 words or exact root word)
  if (normName && normName.length >= 4) {
    const localTokens = normName.split(' ').filter(t => t.length >= 3);
    if (localTokens.length > 0) {
      let best = null;
      let bestScore = 0;
      for (const u of topixUpstreamList) {
        const uNorm = normalizeCatalogTitle(u.name);
        if (!uNorm) continue;
        const uTokens = new Set(uNorm.split(' ').filter(t => t.length >= 3));
        const shared = localTokens.filter(t => uTokens.has(t)).length;
        const score = shared / Math.max(localTokens.length, uTokens.size || 1);
        if (shared >= 1 && score >= 0.6 && score > bestScore) {
          best = u;
          bestScore = score;
        }
      }
      if (best && best.code.toLowerCase() !== localCode) {
        return { suggestedCode: best.code, suggestedName: best.name, matchReason: 'Name similarity match' };
      }
    }
  }

  return null;
}

async function fetchTopixPricelistWithCooldown(code, {
  monitorGroup = 'catalogScan',
  onWait = null,
  onRateLimit = null,
  onRetry = null,
  maxRateLimitRetries = 30,
  maxTimeoutRetries = 2,
  rateLimitDelayMs = TOPIX_RATE_LIMIT_RETRY_MS
} = {}) {
  let data = await topix.getPricelist(code, { monitorGroup, timeoutMs: 35000 });
  let rlRetries = 0;
  let timeoutRetries = 0;

  while (true) {
    const rl = isTopixRateLimitResponse(data);
    const timedOut = Number(data?.code) === 504 || Number(data?._httpStatus) === 504;

    if (rl && rlRetries < maxRateLimitRetries) {
      rlRetries += 1;
      onRateLimit?.(rlRetries, maxRateLimitRetries);
      onRetry?.();
      onWait?.(`Rate limit hit on ${code} — retrying in 20s (attempt ${rlRetries}/${maxRateLimitRetries})...`);
      await sleepMs(rateLimitDelayMs);
      data = await topix.getPricelist(code, { monitorGroup, timeoutMs: 35000 });
      continue;
    }

    if (timedOut && timeoutRetries < maxTimeoutRetries) {
      timeoutRetries += 1;
      onRetry?.();
      onWait?.(`Timeout on ${code} — retrying in 4s (${timeoutRetries}/${maxTimeoutRetries})...`);
      await sleepMs(4000);
      data = await topix.getPricelist(code, { monitorGroup, timeoutMs: 35000 });
      continue;
    }

    break;
  }

  return data;
}

function summarizeScanItems(items, { upstreamTotal = 0, unimportedCount = 0 } = {}) {
  let healthyCount = 0;
  let changedGamesCount = 0;
  let missingGamesCount = 0;
  let errorCount = 0;
  let fixedCount = 0;
  let totalAddedDenoms = 0;
  let totalRemovedDenoms = 0;
  let totalDenomDrifts = 0;
  let totalPriceDrifts = 0;

  for (const it of items) {
    if (it.status === 'fixed') {
      fixedCount++;
    } else if (it.status === 'ok') {
      healthyCount++;
    } else if (it.status === 'game_missing') {
      missingGamesCount++;
    } else if (it.status === 'changes_found') {
      changedGamesCount++;
      totalAddedDenoms += (it.addedDenoms || []).length;
      totalRemovedDenoms += (it.removedDenoms || []).length;
      totalDenomDrifts += (it.denomDrifts || []).length;
      totalPriceDrifts += (it.priceDrifts || []).length;
    } else {
      errorCount++;
    }
  }

  return {
    totalScanned: items.length,
    healthyCount,
    changedGamesCount,
    missingGamesCount,
    errorCount,
    fixedCount,
    totalAddedDenoms,
    totalRemovedDenoms,
    totalDenomDrifts,
    totalPriceDrifts,
    upstreamTotal,
    unimportedCount
  };
}

app.get('/api/admin/catalog/scan-status', requireAdminAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, scan: getCatalogScanSnapshot() });
});

app.post('/api/admin/catalog/scan', requireAdminAuth, async (req, res) => {
  if (catalogScanState.running) {
    return res.status(409).json({
      success: false,
      error: 'A catalog scan or fix is already in progress. Please wait for it to finish.',
      scan: getCatalogScanSnapshot()
    });
  }

  const scopeGameId = req.body && req.body.gameId && req.body.gameId !== 'all'
    ? String(req.body.gameId).trim().toLowerCase()
    : 'all';

  try {
    const allLocalGames = scopeGameId === 'all'
      ? await db.getGames(true)
      : [await db.getGame(scopeGameId)].filter(Boolean);

    if (allLocalGames.length === 0) {
      return res.status(404).json({ success: false, error: 'No products found to scan' });
    }

    const smileCoinRate = Number(await db.getSetting('smileCoinRate', 0)) || 0;

    Object.assign(catalogScanState, {
      running: true,
      phase: 'scanning',
      totalGames: allLocalGames.length,
      completedGames: 0,
      percent: 0,
      currentGameName: allLocalGames[0]?.name || null,
      currentGameCode: allLocalGames[0]?.topixGameCode || allLocalGames[0]?.id || null,
      waitNote: 'Fetching upstream Topix catalog index...',
      scannedAt: null,
      summary: null,
      items: []
    });

    // 1. Fetch live Topix game index if any target game uses Topix
    let upstreamList = [];
    const upstreamByCode = new Map();
    const hasTopixTargets = allLocalGames.some(g => String(g.apiProvider || 'topix').trim().toLowerCase() !== 'smileone');
    if (hasTopixTargets && TOPIX_CONFIG.apiKey) {
      const gamesRes = await callTopixWithRetry(() => topix.getGamesData({ monitorGroup: 'catalogScan' }), { retries: 1, retryDelayMs: 2500 });
      upstreamList = parseTopixGamesDataList(gamesRes);
      for (const ug of upstreamList) {
        upstreamByCode.set(String(ug.code).trim().toLowerCase(), ug);
      }
    }

    const scanResults = [];
    for (let i = 0; i < allLocalGames.length; i++) {
      const g = allLocalGames[i];
      const provider = String(g.apiProvider || 'topix').trim().toLowerCase();
      const topixCode = String(g.topixGameCode || TOPIX_GAME_MAP[String(g.id).toLowerCase()] || g.id).trim();
      const localPkgs = Array.isArray(g.packages) ? g.packages : [];

      if (i > 0) {
        const gapMs = provider === 'smileone' ? 1100 : 1800;
        catalogScanState.waitNote = `Breathing ${(gapMs / 1000).toFixed(1)}s before scanning ${g.name}...`;
        await sleepMs(gapMs);
      }

      catalogScanState.currentGameName = g.name || g.id;
      catalogScanState.currentGameCode = topixCode;
      catalogScanState.percent = Math.round((i / allLocalGames.length) * 100);
      catalogScanState.waitNote = `Scanning ${g.name} (${topixCode})...`;

      if (provider === 'smileone') {
        if (!smileOne.isConfigured()) {
          scanResults.push({
            gameId: g.id,
            gameName: g.name,
            provider: 'smileone',
            code: topixCode,
            isActive: g.isActive !== false,
            status: 'error',
            addedDenoms: [],
            removedDenoms: [],
            denomDrifts: [],
            priceDrifts: [],
            fixable: false,
            message: 'Smile.One credentials are not configured'
          });
        } else {
          const region = smileOne.normalizeRegion(g.smileRegion) || 'br';
          const smileRes = await smileOne.getProductList({ product: topixCode, region });
          if (!smileRes || !smileRes.ok || !Array.isArray(smileRes.products) || smileRes.products.length === 0) {
            scanResults.push({
              gameId: g.id,
              gameName: g.name,
              provider: 'smileone',
              smileRegion: region,
              code: topixCode,
              isActive: g.isActive !== false,
              status: 'error',
              addedDenoms: [],
              removedDenoms: [],
              denomDrifts: [],
              priceDrifts: [],
              fixable: false,
              message: (smileRes && smileRes.message) || `Smile.One product "${topixCode}" returned no items`
            });
          } else {
            const liveById = new Map();
            for (const prod of smileRes.products) {
              if (prod.id) liveById.set(String(prod.id).trim(), prod);
            }
            const matchedIds = new Set();
            const removedDenoms = [];
            const priceDrifts = [];

            for (const p of localPkgs) {
              const pDenom = String(p.denom || '').trim();
              const liveProd = liveById.get(pDenom);
              if (!liveProd) {
                removedDenoms.push({
                  packageId: p.id,
                  name: p.name,
                  denom: pDenom,
                  rawPrice: db.resolvePackageRawPrice(p)
                });
              } else {
                matchedIds.add(pDenom);
                const liveCoin = db.normalizeRawRate(liveProd.price);
                const oldCoin = p.coinRate !== undefined && p.coinRate !== null ? db.normalizeRawRate(p.coinRate) : null;
                if (liveCoin > 0 && (oldCoin === null || Math.abs(liveCoin - oldCoin) > 0.0001)) {
                  priceDrifts.push({
                    packageId: p.id,
                    name: p.name,
                    denom: pDenom,
                    oldCoinRate: oldCoin,
                    newCoinRate: liveCoin,
                    oldRaw: db.resolvePackageRawPrice(p),
                    newRaw: smileCoinRate > 0 ? db.normalizeRawRate(smileCoinRate * liveCoin) : liveCoin
                  });
                }
              }
            }

            const addedDenoms = [];
            for (const prod of smileRes.products) {
              if (!prod.id || matchedIds.has(String(prod.id).trim())) continue;
              const liveCoin = db.normalizeRawRate(prod.price);
              if (!(liveCoin > 0)) continue;
              const computedRaw = smileCoinRate > 0 ? db.normalizeRawRate(smileCoinRate * liveCoin) : liveCoin;
              addedDenoms.push({
                denom: String(prod.id).trim(),
                suggestedName: prod.spu || `Pack ${prod.id}`,
                amount: parseTopixAmount(prod.spu || prod.id),
                coinRate: liveCoin,
                rawPrice: computedRaw
              });
            }

            const hasChanges = addedDenoms.length > 0 || removedDenoms.length > 0 || priceDrifts.length > 0;
            scanResults.push({
              gameId: g.id,
              gameName: g.name,
              provider: 'smileone',
              smileRegion: region,
              code: topixCode,
              isActive: g.isActive !== false,
              status: hasChanges ? 'changes_found' : 'ok',
              upstreamName: topixCode,
              upstreamPackageCount: smileRes.products.length,
              localPackageCount: localPkgs.length,
              addedDenoms,
              removedDenoms,
              denomDrifts: [],
              priceDrifts,
              fixable: hasChanges,
              message: hasChanges
                ? [
                    addedDenoms.length ? `+${addedDenoms.length} new` : '',
                    removedDenoms.length ? `-${removedDenoms.length} removed` : '',
                    priceDrifts.length ? `${priceDrifts.length} coin rate changed` : ''
                  ].filter(Boolean).join(', ')
                : 'Up to date'
            });
          }
        }
      } else {
        // Topix Product
        if (!TOPIX_CONFIG.apiKey) {
          scanResults.push({
            gameId: g.id,
            gameName: g.name,
            provider: 'topix',
            code: topixCode,
            isActive: g.isActive !== false,
            status: 'error',
            addedDenoms: [],
            removedDenoms: [],
            denomDrifts: [],
            priceDrifts: [],
            fixable: false,
            message: 'TOPIX_API_KEY is not configured'
          });
        } else {
          const upstreamEntry = upstreamByCode.get(topixCode.toLowerCase()) || null;
          const priceData = await fetchTopixPricelistWithCooldown(topixCode, {
            onWait: (note) => { catalogScanState.waitNote = note; }
          });

          const msg = sanitizeTopixMonitorMessage((priceData && (priceData.message || priceData.error || priceData.detail)) || '');
          const httpStatus = (priceData && priceData._httpStatus) ?? null;
          const apiCode = (priceData && priceData.code !== undefined && priceData.code !== null) ? Number(priceData.code) : null;
          const looksNotFound =
            httpStatus === 404 ||
            apiCode === 404 ||
            /not found/i.test(msg) ||
            (!upstreamEntry && upstreamByCode.size > 0 && !isValidTopixPricelist(priceData));

          if (looksNotFound) {
            const suggestion = findSuggestedTopixReplacement(g, upstreamList);
            scanResults.push({
              gameId: g.id,
              gameName: g.name,
              provider: 'topix',
              code: topixCode,
              isActive: g.isActive !== false,
              status: 'game_missing',
              productIssue: 'not_found_on_topix',
              suggestedCode: suggestion?.suggestedCode || null,
              suggestedName: suggestion?.suggestedName || null,
              matchReason: suggestion?.matchReason || null,
              addedDenoms: [],
              removedDenoms: [],
              denomDrifts: [],
              priceDrifts: [],
              fixable: Boolean(suggestion?.suggestedCode || g.isActive !== false),
              message: suggestion
                ? `Not found as "${topixCode}" — suggested: ${suggestion.suggestedCode} (${suggestion.suggestedName})`
                : (msg || `Game "${topixCode}" not found on Topix`)
            });
          } else if (isValidTopixPricelist(priceData)) {
            const entries = extractTopixDenomEntries(priceData);
            const cleanDenomsMap = Object.fromEntries(entries);
            const currencyInfo = getGameCurrencyInfo(topixCode, g.name);
            const matchedLiveKeys = new Set();
            const removedDenoms = [];
            const denomDrifts = [];
            const priceDrifts = [];

            for (const p of localPkgs) {
              const match = db.findWholesaleMatch(p, cleanDenomsMap);
              if (!match) {
                removedDenoms.push({
                  packageId: p.id,
                  name: p.name,
                  denom: String(p.denom || '').trim(),
                  rawPrice: db.resolvePackageRawPrice(p)
                });
              } else {
                matchedLiveKeys.add(match.key);
                const localDenom = String(p.denom || '').trim();
                const liveRaw = db.normalizeRawRate(match.rawPrice);
                const oldRaw = db.resolvePackageRawPrice(p);
                if (localDenom !== String(match.key).trim()) {
                  denomDrifts.push({
                    packageId: p.id,
                    name: p.name,
                    oldDenom: localDenom,
                    newDenom: String(match.key).trim(),
                    newRawPrice: liveRaw
                  });
                }
                if (Math.abs(liveRaw - oldRaw) > 0.0001) {
                  priceDrifts.push({
                    packageId: p.id,
                    name: p.name,
                    denom: String(match.key).trim(),
                    oldRaw,
                    newRaw: liveRaw
                  });
                }
              }
            }

            const addedDenoms = [];
            for (const [liveKey, liveVal] of entries) {
              if (matchedLiveKeys.has(liveKey)) continue;
              addedDenoms.push({
                denom: liveKey,
                suggestedName: formatTopixPackageName(liveKey, currencyInfo),
                amount: parseTopixAmount(liveKey),
                rawPrice: db.normalizeRawRate(liveVal)
              });
            }

            const hasChanges =
              addedDenoms.length > 0 ||
              removedDenoms.length > 0 ||
              denomDrifts.length > 0 ||
              priceDrifts.length > 0;

            scanResults.push({
              gameId: g.id,
              gameName: g.name,
              provider: 'topix',
              code: topixCode,
              isActive: g.isActive !== false,
              status: hasChanges ? 'changes_found' : 'ok',
              upstreamName: upstreamEntry?.name || null,
              upstreamTitleChanged: Boolean(upstreamEntry?.name && upstreamEntry.name.trim() !== String(g.name || '').trim()),
              upstreamPackageCount: entries.length,
              localPackageCount: localPkgs.length,
              addedDenoms,
              removedDenoms,
              denomDrifts,
              priceDrifts,
              fixable: hasChanges,
              message: hasChanges
                ? [
                    addedDenoms.length ? `+${addedDenoms.length} new denom` : '',
                    removedDenoms.length ? `-${removedDenoms.length} removed denom` : '',
                    denomDrifts.length ? `${denomDrifts.length} denom key changed` : '',
                    priceDrifts.length ? `${priceDrifts.length} rate changed` : ''
                  ].filter(Boolean).join(', ')
                : 'All denoms & rates match Topix'
            });
          } else {
            scanResults.push({
              gameId: g.id,
              gameName: g.name,
              provider: 'topix',
              code: topixCode,
              isActive: g.isActive !== false,
              status: 'error',
              addedDenoms: [],
              removedDenoms: [],
              denomDrifts: [],
              priceDrifts: [],
              fixable: false,
              message: msg || 'Topix request failed or rate-limited'
            });
          }
        }
      }

      catalogScanState.completedGames = i + 1;
      catalogScanState.percent = Math.round(((i + 1) / allLocalGames.length) * 100);
      catalogScanState.items = [...scanResults];
    }

    // Count upstream games not imported yet
    const localCodeSet = new Set(
      allLocalGames.flatMap(g => [String(g.id || '').toLowerCase(), String(g.topixGameCode || '').toLowerCase()]).filter(Boolean)
    );
    const unimportedCount = upstreamList.filter(u => !localCodeSet.has(String(u.code).toLowerCase())).length;

    const summary = summarizeScanItems(scanResults, {
      upstreamTotal: upstreamList.length,
      unimportedCount
    });
    const scannedAt = new Date().toISOString();

    Object.assign(catalogScanState, {
      running: false,
      phase: 'done',
      completedGames: allLocalGames.length,
      percent: 100,
      waitNote: `Scan finished: ${summary.changedGamesCount} denom/rate changes, ${summary.missingGamesCount} missing/moved products.`,
      scannedAt,
      summary,
      items: scanResults
    });

    res.json({ success: true, scan: getCatalogScanSnapshot() });
  } catch (err) {
    Object.assign(catalogScanState, {
      running: false,
      phase: 'error',
      waitNote: sanitizeTopixMonitorMessage(err.message || 'Catalog scan failed')
    });
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/catalog/fix', requireAdminAuth, async (req, res) => {
  if (catalogScanState.running) {
    return res.status(409).json({ success: false, error: 'Wait for active catalog scan to finish before applying fixes.' });
  }
  if (!Array.isArray(catalogScanState.items) || catalogScanState.items.length === 0) {
    return res.status(400).json({ success: false, error: 'Run a catalog scan first so changes can be inspected and fixed.' });
  }

  try {
    const reqIds = req.body && req.body.gameIds;
    const targetIdSet = Array.isArray(reqIds) ? new Set(reqIds.map(id => String(id).trim().toLowerCase())) : null;
    const overrides = (req.body && req.body.overrides && typeof req.body.overrides === 'object') ? req.body.overrides : {};
    const opts = {
      addNewDenoms: true,
      removeMissingDenoms: true,
      fixDenomKeys: true,
      updatePrices: true,
      remapMovedGames: true,
      deactivateMissingGames: false,
      ...((req.body && req.body.options && typeof req.body.options === 'object') ? req.body.options : {})
    };

    const defaultMargin = Number(await db.getSetting('defaultProfitPercent', 1.5)) || 1.5;
    const resellerMargin = Number(await db.getSetting('resellerProfitPercent', defaultMargin));
    const smileCoinRate = Number(await db.getSetting('smileCoinRate', 0)) || 0;
    const now = new Date();

    let fixedGamesCount = 0;
    let addedCount = 0;
    let removedCount = 0;
    let updatedDenomCount = 0;
    let remappedCount = 0;
    let deactivatedCount = 0;
    const fixResults = [];

    for (let idx = 0; idx < catalogScanState.items.length; idx++) {
      const scanItem = catalogScanState.items[idx];
      if (!scanItem || (scanItem.status !== 'changes_found' && scanItem.status !== 'game_missing')) continue;
      if (targetIdSet && !targetIdSet.has(String(scanItem.gameId).toLowerCase())) continue;

      const game = await db.getGame(scanItem.gameId);
      if (!game) continue;
      const cleanId = String(game.id).trim().toLowerCase();

      if (scanItem.status === 'game_missing') {
        const overrideCode = String(overrides?.[scanItem.gameId]?.suggestedCode || '').trim();
        const targetCode = overrideCode || (opts.remapMovedGames ? scanItem.suggestedCode : '');

        if (targetCode) {
          const priceData = await fetchTopixPricelistWithCooldown(targetCode);
          if (isValidTopixPricelist(priceData)) {
            const entries = extractTopixDenomEntries(priceData);
            const cleanDenomsMap = Object.fromEntries(entries);
            const currencyInfo = getGameCurrencyInfo(targetCode, game.name);
            const existingPkgs = Array.isArray(game.packages) ? game.packages : [];
            const matchedLiveKeys = new Set();
            let nextPkgs = [];

            for (const p of existingPkgs) {
              const match = db.findWholesaleMatch(p, cleanDenomsMap);
              if (!match) {
                if (!opts.removeMissingDenoms) nextPkgs.push(p);
                else removedCount++;
                continue;
              }
              matchedLiveKeys.add(match.key);
              const liveRaw = db.normalizeRawRate(match.rawPrice);
              const pMargin = (p.profitPercent !== null && p.profitPercent !== undefined) ? Number(p.profitPercent) : defaultMargin;
              const pResMargin = (p.resellerProfitPercent !== null && p.resellerProfitPercent !== undefined) ? Number(p.resellerProfitPercent) : resellerMargin;
              if (String(p.denom || '').trim() !== String(match.key).trim()) updatedDenomCount++;
              nextPkgs.push({
                ...p,
                denom: opts.fixDenomKeys ? String(match.key).trim() : p.denom,
                rawPrice: liveRaw,
                basePrice: liveRaw,
                rawUpdatedAt: now,
                profitPercent: pMargin,
                price: opts.updatePrices ? db.computeRetailFromRaw(liveRaw, pMargin) : p.price,
                resellerProfitPercent: pResMargin,
                resellerPrice: opts.updatePrices ? db.computeRetailFromRaw(liveRaw, pResMargin) : p.resellerPrice
              });
            }

            if (opts.addNewDenoms) {
              let pkgCounter = nextPkgs.length + 1;
              for (const [liveKey, liveVal] of entries) {
                if (matchedLiveKeys.has(liveKey)) continue;
                const liveRaw = db.normalizeRawRate(liveVal);
                nextPkgs.push({
                  id: `${cleanId}-p${pkgCounter++}-${Date.now().toString(36).slice(-3)}`,
                  denom: liveKey,
                  name: formatTopixPackageName(liveKey, currencyInfo),
                  amount: parseTopixAmount(liveKey),
                  rawPrice: liveRaw,
                  basePrice: liveRaw,
                  rawUpdatedAt: now,
                  profitPercent: defaultMargin,
                  price: db.computeRetailFromRaw(liveRaw, defaultMargin),
                  resellerProfitPercent: resellerMargin,
                  resellerPrice: db.computeRetailFromRaw(liveRaw, resellerMargin),
                  discount: null
                });
                addedCount++;
              }
            }

            const reqMeta = await fetchTopixGameRequirements(targetCode, true).catch(() => null);
            await db.updateGame(cleanId, {
              topixGameCode: targetCode,
              isActive: true,
              ...(nextPkgs.length > 0 ? { packages: nextPkgs } : {}),
              ...(reqMeta && reqMeta.found ? {
                type: reqMeta.flowType,
                requiresZone: reqMeta.requiresZone,
                requiresCharname: reqMeta.requiresCharname,
                isVoucher: reqMeta.isVoucher,
                requiredFields: reqMeta.requiredFields,
                inputSchema: reqMeta.inputSchema,
                fieldNotes: reqMeta.fieldNotes
              } : {})
            });
            remappedCount++;
            fixedGamesCount++;
            catalogScanState.items[idx] = {
              ...scanItem,
              code: targetCode,
              isActive: true,
              status: 'fixed',
              fixable: false,
              message: `Remapped code to "${targetCode}" (${nextPkgs.length} packages)`
            };
            fixResults.push({ gameId: game.id, action: 'remapped', targetCode });
          } else {
            fixResults.push({ gameId: game.id, action: 'remap_failed', targetCode });
          }
          await sleepMs(1200);
        } else if (opts.deactivateMissingGames && game.isActive !== false) {
          await db.updateGame(cleanId, { isActive: false });
          deactivatedCount++;
          fixedGamesCount++;
          catalogScanState.items[idx] = {
            ...scanItem,
            isActive: false,
            status: 'fixed',
            fixable: false,
            message: 'Deactivated product (not found on Topix)'
          };
          fixResults.push({ gameId: game.id, action: 'deactivated' });
        }
        continue;
      }

      // Case: changes_found (Topix or Smile.One)
      const removedIds = new Set((scanItem.removedDenoms || []).map(r => r.packageId));
      const driftByPkgId = new Map((scanItem.denomDrifts || []).map(d => [d.packageId, d]));
      const priceDriftByPkgId = new Map((scanItem.priceDrifts || []).map(d => [d.packageId, d]));
      const existingPkgs = Array.isArray(game.packages) ? game.packages : [];

      let nextPackages = [];
      let localAdded = 0;
      let localRemoved = 0;
      let localUpdated = 0;

      for (const p of existingPkgs) {
        if (opts.removeMissingDenoms && removedIds.has(p.id)) {
          localRemoved++;
          removedCount++;
          continue;
        }
        const clone = { ...p };
        const drift = driftByPkgId.get(p.id);
        const pDrift = priceDriftByPkgId.get(p.id);
        let touched = false;

        if (opts.fixDenomKeys && drift) {
          clone.denom = drift.newDenom;
          touched = true;
        }

        if (opts.updatePrices && (drift || pDrift)) {
          const pMargin = (clone.profitPercent !== null && clone.profitPercent !== undefined) ? Number(clone.profitPercent) : defaultMargin;
          const pResMargin = (clone.resellerProfitPercent !== null && clone.resellerProfitPercent !== undefined) ? Number(clone.resellerProfitPercent) : resellerMargin;
          if (scanItem.provider === 'smileone') {
            const newCoin = pDrift?.newCoinRate ?? clone.coinRate;
            if (newCoin && newCoin > 0) {
              clone.coinRate = newCoin;
              const computedRaw = smileCoinRate > 0 ? db.normalizeRawRate(smileCoinRate * newCoin) : db.normalizeRawRate(newCoin);
              clone.rawPrice = computedRaw;
              clone.basePrice = computedRaw;
              clone.rawUpdatedAt = now;
              clone.profitPercent = pMargin;
              clone.price = db.computeRetailFromRaw(computedRaw, pMargin);
              clone.resellerProfitPercent = pResMargin;
              clone.resellerPrice = db.computeRetailFromRaw(computedRaw, pResMargin);
              touched = true;
            }
          } else {
            const newRaw = pDrift?.newRaw ?? drift?.newRawPrice ?? db.resolvePackageRawPrice(clone);
            if (newRaw > 0) {
              clone.rawPrice = newRaw;
              clone.basePrice = newRaw;
              clone.rawUpdatedAt = now;
              clone.profitPercent = pMargin;
              clone.price = db.computeRetailFromRaw(newRaw, pMargin);
              clone.resellerProfitPercent = pResMargin;
              clone.resellerPrice = db.computeRetailFromRaw(newRaw, pResMargin);
              touched = true;
            }
          }
        }

        if (touched) {
          localUpdated++;
          updatedDenomCount++;
        }
        nextPackages.push(clone);
      }

      if (opts.addNewDenoms && Array.isArray(scanItem.addedDenoms) && scanItem.addedDenoms.length > 0) {
        let nextNum = nextPackages.length + 1;
        const suffix = Date.now().toString(36).slice(-3);
        for (const addItem of scanItem.addedDenoms) {
          const liveRaw = db.normalizeRawRate(addItem.rawPrice);
          nextPackages.push({
            id: `${cleanId}-p${nextNum++}-${suffix}`,
            denom: addItem.denom,
            name: addItem.suggestedName || addItem.denom,
            amount: addItem.amount || parseTopixAmount(addItem.denom),
            rawPrice: liveRaw,
            basePrice: liveRaw,
            ...(addItem.coinRate ? { coinRate: addItem.coinRate } : {}),
            rawUpdatedAt: now,
            profitPercent: defaultMargin,
            price: db.computeRetailFromRaw(liveRaw, defaultMargin),
            resellerProfitPercent: resellerMargin,
            resellerPrice: db.computeRetailFromRaw(liveRaw, resellerMargin),
            discount: null
          });
          localAdded++;
          addedCount++;
        }
      }

      if (localAdded > 0 || localRemoved > 0 || localUpdated > 0) {
        await db.persistUpdatedGamePackages(cleanId, nextPackages, game.startingPrice || 0.99);
        fixedGamesCount++;
        catalogScanState.items[idx] = {
          ...scanItem,
          localPackageCount: nextPackages.length,
          addedDenoms: opts.addNewDenoms ? [] : scanItem.addedDenoms,
          removedDenoms: opts.removeMissingDenoms ? [] : scanItem.removedDenoms,
          denomDrifts: opts.fixDenomKeys ? [] : scanItem.denomDrifts,
          priceDrifts: opts.updatePrices ? [] : scanItem.priceDrifts,
          status: 'fixed',
          fixable: false,
          message: `Fixed (${[
            localAdded ? `+${localAdded} added` : '',
            localRemoved ? `-${localRemoved} removed` : '',
            localUpdated ? `${localUpdated} updated` : ''
          ].filter(Boolean).join(', ')})`
        };
        fixResults.push({ gameId: game.id, action: 'packages_fixed', localAdded, localRemoved, localUpdated });
      }
    }

    catalogScanState.summary = summarizeScanItems(catalogScanState.items, {
      upstreamTotal: catalogScanState.summary?.upstreamTotal || 0,
      unimportedCount: catalogScanState.summary?.unimportedCount || 0
    });

    await db.logAuditEvent({
      action: 'ADMIN_CATALOG_SCAN_FIX',
      category: 'Catalog',
      actor: req.admin?.email || req.admin?.username || 'Admin',
      details: `Fixed ${fixedGamesCount} product(s): +${addedCount} added denoms, -${removedCount} removed, ${updatedDenomCount} updated, ${remappedCount} remapped, ${deactivatedCount} deactivated`,
      metadata: { fixedGamesCount, addedCount, removedCount, updatedDenomCount, remappedCount, deactivatedCount, fixResults }
    });

    res.json({
      success: true,
      fixedGamesCount,
      addedCount,
      removedCount,
      updatedDenomCount,
      remappedCount,
      deactivatedCount,
      fixResults,
      scan: getCatalogScanSnapshot(),
      message: fixedGamesCount > 0
        ? `Fixed ${fixedGamesCount} product(s): +${addedCount} added, -${removedCount} removed, ${updatedDenomCount} updated${remappedCount ? `, ${remappedCount} remapped` : ''}${deactivatedCount ? `, ${deactivatedCount} deactivated` : ''}.`
        : 'No fixable changes matched your selected options.'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==================== ADMIN PRICE SYNC & LIVE TOPIX AUTO-RATE ENGINE ====================
const DEFAULT_AUTO_SYNC_CONFIG = {
  enabled: false,
  intervalMinutes: 60,
  lastRunAt: null,
  nextRunAt: null,
  lastTrigger: null,
  lastStatus: 'never_run',
  lastError: null,
  lastSummary: null
};

function clampAutoSyncMinutes(val) {
  const n = parseInt(val, 10);
  if (isNaN(n)) return 60;
  return Math.min(1440, Math.max(1, n));
}

async function getAutoSyncConfig() {
  const saved = await db.getSetting('auto_rate_sync_config', null);
  const cfg = {
    ...DEFAULT_AUTO_SYNC_CONFIG,
    ...(saved && typeof saved === 'object' ? saved : {})
  };
  cfg.enabled = Boolean(cfg.enabled);
  cfg.intervalMinutes = clampAutoSyncMinutes(cfg.intervalMinutes);
  if (cfg.enabled && !cfg.nextRunAt) {
    const baseMs = cfg.lastRunAt ? new Date(cfg.lastRunAt).getTime() : Date.now();
    cfg.nextRunAt = new Date((Number.isFinite(baseMs) ? baseMs : Date.now()) + cfg.intervalMinutes * 60 * 1000).toISOString();
  } else if (!cfg.enabled) {
    cfg.nextRunAt = null;
  }
  return cfg;
}

function isTopixRateLimitResponse(data) {
  if (!data || typeof data !== 'object') return false;
  if (Number(data.code) === 429) return true;
  const msg = String(data.message || data.error || data.detail || '');
  return /rate\s*limit|too\s*many|throttle/i.test(msg);
}

function isValidTopixPricelist(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (data.code && Number(data.code) >= 400) return false;
  return Object.entries(data).some(([k, v]) => {
    if (['code', 'status', 'message', 'error', 'detail'].includes(String(k).toLowerCase())) return false;
    return Number.isFinite(Number(v)) && Number(v) > 0;
  });
}

function sleepMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

const PRICE_SYNC_REPORT_LIMIT = 3;
const priceSyncLiveProgress = {
  running: false,
  phase: 'idle', // 'idle' | 'fetching' | 'saving' | 'done' | 'error'
  trigger: null,
  scope: 'all',
  totalGames: 0,
  completedGames: 0,
  percent: 0,
  currentGameCode: null,
  currentGameName: null,
  waitNote: '',
  startedAt: null,
  finishedAt: null,
  fetchDetails: [],
  unsuccessfulGames: [],
  recentReports: []
};

function getPriceSyncLiveProgressSnapshot() {
  return {
    running: Boolean(priceSyncLiveProgress.running),
    phase: priceSyncLiveProgress.phase,
    trigger: priceSyncLiveProgress.trigger,
    scope: priceSyncLiveProgress.scope,
    totalGames: priceSyncLiveProgress.totalGames,
    completedGames: priceSyncLiveProgress.completedGames,
    percent: priceSyncLiveProgress.percent,
    currentGameCode: priceSyncLiveProgress.currentGameCode,
    currentGameName: priceSyncLiveProgress.currentGameName,
    waitNote: priceSyncLiveProgress.waitNote,
    startedAt: priceSyncLiveProgress.startedAt,
    finishedAt: priceSyncLiveProgress.finishedAt,
    fetchDetails: priceSyncLiveProgress.fetchDetails.slice(0, 200),
    unsuccessfulGames: priceSyncLiveProgress.unsuccessfulGames.slice(0, 200),
    recentReports: priceSyncLiveProgress.recentReports.slice(0, PRICE_SYNC_REPORT_LIMIT)
  };
}

function buildUnsuccessfulSyncGames({ targetGames = [], fetchDetails = [], items = [], smileCoinRate = 0, live = true } = {}) {
  const fetchByGameId = new Map();
  for (const d of (fetchDetails || [])) {
    for (const gid of (d.gameIds || [])) {
      fetchByGameId.set(String(gid).trim().toLowerCase(), d);
    }
  }

  const itemsByGameId = new Map();
  for (const it of (items || [])) {
    const gid = String(it.gameId || '').trim().toLowerCase();
    if (!gid) continue;
    if (!itemsByGameId.has(gid)) itemsByGameId.set(gid, []);
    itemsByGameId.get(gid).push(it);
  }

  const unsuccessful = [];
  for (const g of (targetGames || [])) {
    if (!g || !g.id) continue;
    const gid = String(g.id).trim().toLowerCase();
    const provider = String(g.apiProvider || 'topix').trim().toLowerCase();
    const topixCode = String(g.topixGameCode || TOPIX_GAME_MAP[gid] || gid).trim();
    const fetchEntry = fetchByGameId.get(gid) || null;
    const pkgItems = itemsByGameId.get(gid) || [];

    if (provider !== 'smileone' && live && fetchEntry && fetchEntry.status !== 'ok') {
      unsuccessful.push({
        gameId: g.id,
        gameName: g.name || g.id,
        provider: g.apiProvider || 'topix',
        code: fetchEntry.code || topixCode,
        status: fetchEntry.status,
        httpStatus: fetchEntry.httpStatus ?? fetchEntry.apiCode ?? null,
        rateLimited: Boolean(fetchEntry.rateLimited),
        retryAfterSec: fetchEntry.retryAfterSec || null,
        message: fetchEntry.message || 'Topix rate fetch failed'
      });
      continue;
    }

    if (provider !== 'smileone' && live && !TOPIX_CONFIG.apiKey) {
      unsuccessful.push({
        gameId: g.id,
        gameName: g.name || g.id,
        provider: g.apiProvider || 'topix',
        code: topixCode,
        status: 'error',
        httpStatus: null,
        rateLimited: false,
        message: 'TOPIX_API_KEY not configured on server'
      });
      continue;
    }

    if (pkgItems.length === 0) {
      unsuccessful.push({
        gameId: g.id,
        gameName: g.name || g.id,
        provider: g.apiProvider || 'topix',
        code: topixCode,
        status: 'no_packages',
        httpStatus: fetchEntry?.httpStatus ?? null,
        rateLimited: false,
        message: 'Game has no packages to sync'
      });
      continue;
    }

    const expectedSource = provider === 'smileone' ? 'smile_coin_formula' : 'topix_live';
    const matched = pkgItems.filter(it => it.rawSource === expectedSource).length;
    if (live && matched < pkgItems.length) {
      const unmatched = pkgItems.length - matched;
      const reason = provider === 'smileone'
        ? (smileCoinRate <= 0
          ? 'Smile Coin Rate is not set (0)'
          : `${unmatched}/${pkgItems.length} package(s) missing Coin Rate`)
        : `Matched ${matched}/${pkgItems.length} packages (${unmatched} denom mismatch — using stored fallback)`;
      unsuccessful.push({
        gameId: g.id,
        gameName: g.name || g.id,
        provider: g.apiProvider || 'topix',
        code: topixCode,
        status: matched === 0 ? 'no_match' : 'partial_match',
        httpStatus: fetchEntry?.httpStatus ?? fetchEntry?.apiCode ?? null,
        rateLimited: false,
        message: reason
      });
    }
  }

  return unsuccessful;
}

function recordPriceSyncReport(report) {
  priceSyncLiveProgress.recentReports.unshift(report);
  if (priceSyncLiveProgress.recentReports.length > PRICE_SYNC_REPORT_LIMIT) {
    priceSyncLiveProgress.recentReports.length = PRICE_SYNC_REPORT_LIMIT;
  }
}

async function fetchTopixPricelistsForGames(games, { delayMs = 2000, maxRetries = 2, onProgress = null } = {}) {
  const pricelistsByGameId = {};
  const failedCodes = [];
  const fetchDetails = [];
  let topixFetchedCount = 0;
  let rateLimited = false;

  if (!TOPIX_CONFIG.apiKey || !Array.isArray(games) || games.length === 0) {
    return { pricelistsByGameId, failedCodes, fetchDetails, topixFetchedCount, rateLimited };
  }

  const codeToMeta = new Map();
  for (const g of games) {
    if (!g || !g.id) continue;
    if (String(g.apiProvider || 'topix').trim().toLowerCase() === 'smileone') continue;
    const cleanId = String(g.id).trim().toLowerCase();
    const topixCode = String(g.topixGameCode || TOPIX_GAME_MAP[cleanId] || cleanId).trim();
    if (!topixCode) continue;
    if (!codeToMeta.has(topixCode)) {
      codeToMeta.set(topixCode, { gameIds: [], gameNames: [] });
    }
    const meta = codeToMeta.get(topixCode);
    meta.gameIds.push(cleanId);
    meta.gameNames.push(String(g.name || cleanId));
  }

  // Pace requests sequentially with generous breathing room so Topix API won't rate-limit or time out
  const entries = Array.from(codeToMeta.entries());
  const totalGames = entries.length;
  onProgress?.({
    phase: totalGames > 0 ? 'fetching' : 'saving',
    totalGames,
    completedGames: 0,
    percent: totalGames === 0 ? 100 : 0,
    currentGameCode: entries[0]?.[0] || null,
    currentGameName: entries[0]?.[1]?.gameNames?.[0] || null,
    waitNote: totalGames > 0 ? `Starting paced sync across ${totalGames} Topix game(s)...` : '',
    fetchDetails: []
  });

  for (let i = 0; i < entries.length; i++) {
    const [code, meta] = entries[i];
    const displayName = meta.gameNames.join(', ');
    if (i > 0 && delayMs > 0) {
      onProgress?.({
        phase: 'fetching',
        totalGames,
        completedGames: i,
        percent: Math.round((i / totalGames) * 100),
        currentGameCode: code,
        currentGameName: displayName,
        waitNote: `Giving Topix API ${(delayMs / 1000).toFixed(1)}s breathing room before ${displayName}...`
      });
      await sleepMs(delayMs);
    }

    onProgress?.({
      phase: 'fetching',
      totalGames,
      completedGames: i,
      percent: Math.round((i / totalGames) * 100),
      currentGameCode: code,
      currentGameName: displayName,
      waitNote: `Fetching live rates for ${displayName} (${code})...`
    });

    try {
      let retried = false;
      const started = Date.now();
      const data = await fetchTopixPricelistWithCooldown(code, {
        monitorGroup: 'priceSync',
        maxRateLimitRetries: 30,
        maxTimeoutRetries: maxRetries,
        onRateLimit: () => { rateLimited = true; },
        onRetry: () => { retried = true; },
        onWait: (note) => {
          onProgress?.({
            phase: 'fetching',
            totalGames,
            completedGames: i,
            percent: Math.round((i / totalGames) * 100),
            currentGameCode: code,
            currentGameName: displayName,
            waitNote: note
          });
        }
      });
      const latencyMs = Date.now() - started;
      const httpStatus = (data && data._httpStatus) ?? null;
      const apiCode = (data && data.code !== undefined && data.code !== null) ? Number(data.code) : null;
      const msg = sanitizeTopixMonitorMessage((data && (data.message || data.error || data.detail)) || '');

      if (isValidTopixPricelist(data)) {
        topixFetchedCount++;
        pricelistsByGameId[code.toLowerCase()] = data;
        for (const gid of meta.gameIds) {
          pricelistsByGameId[gid] = data;
        }
        const denomCount = Object.entries(data).filter(([k, v]) => {
          if (['code', 'status', 'message', 'error', 'detail'].includes(String(k).toLowerCase())) return false;
          return Number.isFinite(Number(v)) && Number(v) > 0;
        }).length;
        fetchDetails.push({
          code,
          gameName: displayName,
          gameIds: meta.gameIds,
          status: 'ok',
          httpStatus,
          apiCode,
          retried,
          rateLimited: false,
          denomCount,
          latencyMs,
          message: retried ? `Recovered after cooldown retry (${denomCount} rates)` : `OK (${denomCount} rates)`
        });
      } else {
        const rlNow = isTopixRateLimitResponse(data);
        if (rlNow) rateLimited = true;
        failedCodes.push(code);
        fetchDetails.push({
          code,
          gameName: displayName,
          gameIds: meta.gameIds,
          status: rlNow ? 'rate_limited' : 'error',
          httpStatus,
          apiCode,
          retried,
          rateLimited: rlNow,
          retryAfterSec: (data && data._retryAfterSec) || null,
          latencyMs,
          message: msg || 'Empty or invalid Topix pricelist response'
        });
      }
    } catch (e) {
      failedCodes.push(code);
      fetchDetails.push({
        code,
        gameName: displayName,
        gameIds: meta.gameIds,
        status: 'error',
        httpStatus: 500,
        apiCode: 500,
        retried: false,
        rateLimited: false,
        latencyMs: 0,
        message: sanitizeTopixMonitorMessage(e.message || 'Network exception')
      });
    }

    const doneCount = i + 1;
    onProgress?.({
      phase: 'fetching',
      totalGames,
      completedGames: doneCount,
      percent: Math.round((doneCount / totalGames) * 100),
      currentGameCode: code,
      currentGameName: displayName,
      waitNote: doneCount === totalGames ? 'Topix fetch finished.' : `Completed ${doneCount} of ${totalGames} games`,
      fetchDetails: [...fetchDetails]
    });
  }

  return { pricelistsByGameId, failedCodes, fetchDetails, topixFetchedCount, rateLimited };
}

let isAutoRateSyncRunning = false;

async function runLiveTopixRateSync({
  gameId = 'all',
  profitPercent = null,
  resellerProfitPercent = null,
  smileCoinRate = null,
  actor = 'Admin',
  trigger = 'manual',
  persist = true,
  updateRetailPrices = true,
  live = true
} = {}) {
  const margin = (profitPercent !== null && profitPercent !== undefined && !isNaN(parseFloat(profitPercent)))
    ? parseFloat(profitPercent)
    : (Number(await db.getSetting('defaultProfitPercent', 1.5)) || 0);

  const resellerMargin = (resellerProfitPercent !== null && resellerProfitPercent !== undefined && !isNaN(parseFloat(resellerProfitPercent)))
    ? parseFloat(resellerProfitPercent)
    : Number(await db.getSetting('resellerProfitPercent', margin));

  const effectiveSmileCoinRate = (smileCoinRate !== null && smileCoinRate !== undefined && !isNaN(Number(smileCoinRate)))
    ? Number(smileCoinRate)
    : Number(await db.getSetting('smileCoinRate', 0));

  const scopeGameId = gameId && gameId !== 'all' ? String(gameId).trim().toLowerCase() : 'all';
  const targetGames = scopeGameId === 'all'
    ? await db.getGames(true)
    : scopeGameId === 'smileone'
    ? (await db.getGames(true)).filter(g => String(g.apiProvider || 'topix').trim().toLowerCase() === 'smileone')
    : [await db.getGame(scopeGameId)].filter(Boolean);

  const startedAt = new Date().toISOString();
  const trackProgress = Boolean(live);
  if (trackProgress) {
    Object.assign(priceSyncLiveProgress, {
      running: true,
      phase: 'fetching',
      trigger: persist ? trigger : 'live_preview',
      scope: scopeGameId,
      totalGames: 0,
      completedGames: 0,
      percent: 0,
      currentGameCode: null,
      currentGameName: null,
      waitNote: 'Preparing Topix game list...',
      startedAt,
      finishedAt: null,
      fetchDetails: [],
      unsuccessfulGames: []
    });
  }

  const updateProgress = (patch) => {
    if (!trackProgress) return;
    Object.assign(priceSyncLiveProgress, patch);
  };

  try {
    const fetchResult = (live && TOPIX_CONFIG.apiKey)
      ? await fetchTopixPricelistsForGames(targetGames, { onProgress: updateProgress })
      : { pricelistsByGameId: {}, failedCodes: [], fetchDetails: [], topixFetchedCount: 0, rateLimited: false };
    const failedDetails = (fetchResult.fetchDetails || []).filter(d => d.status !== 'ok');

    if (persist) {
      updateProgress({ phase: 'saving', waitNote: 'Applying synced prices to database...' });
      const syncResult = await db.syncCatalogWithTopixRates({
        gameId: scopeGameId,
        profitPercent: margin,
        resellerProfitPercent: resellerMargin,
        smileCoinRate: effectiveSmileCoinRate,
        pricelistsByGameId: fetchResult.pricelistsByGameId,
        updateRetailPrices
      });

      const unsuccessfulGames = buildUnsuccessfulSyncGames({
        targetGames,
        fetchDetails: fetchResult.fetchDetails || [],
        items: syncResult.items,
        smileCoinRate: effectiveSmileCoinRate,
        live
      });

      const summary = {
        updatedPackagesCount: syncResult.updatedCount,
        syncedGamesCount: syncResult.syncedGamesCount,
        liveMatchedCount: syncResult.liveMatchedCount,
        rawChangedCount: syncResult.rawChangedCount,
        topixGamesFetched: fetchResult.topixFetchedCount,
        failedCodes: fetchResult.failedCodes,
        fetchDetails: fetchResult.fetchDetails || [],
        failedDetails,
        unsuccessfulGames,
        rateLimited: Boolean(fetchResult.rateLimited),
        profitPercent: margin,
        resellerProfitPercent: resellerMargin,
        smileCoinRate: effectiveSmileCoinRate,
        updateRetailPrices,
        syncedAt: syncResult.syncedAt
      };

      const currentAuto = await getAutoSyncConfig();
      const mins = clampAutoSyncMinutes(currentAuto.intervalMinutes);
      const hasTopixKey = Boolean(TOPIX_CONFIG.apiKey);
      const hasPartialOrFullFailure = live && hasTopixKey && failedDetails.length > 0;
      const isFailedLiveFetch = live && hasTopixKey && targetGames.length > 0 && fetchResult.topixFetchedCount === 0 && failedDetails.length > 0;
      const nextRunMs = currentAuto.enabled
        ? (isFailedLiveFetch ? Date.now() + Math.min(mins * 60 * 1000, 5 * 60 * 1000) : Date.now() + mins * 60 * 1000)
        : null;
      const firstIssue = failedDetails[0] || unsuccessfulGames[0];
      const detailedErr = (hasPartialOrFullFailure || unsuccessfulGames.length > 0)
        ? `${firstIssue.rateLimited ? 'Rate limit' : 'Issue'} on ${firstIssue.gameName || firstIssue.code}${unsuccessfulGames.length > 1 ? ` (+${unsuccessfulGames.length - 1} more)` : ''}: ${firstIssue.message}`
        : null;

      await db.setSetting('auto_rate_sync_config', {
        ...currentAuto,
        lastRunAt: syncResult.syncedAt,
        nextRunAt: nextRunMs ? new Date(nextRunMs).toISOString() : null,
        lastTrigger: trigger,
        lastStatus: failedDetails.some(d => d.rateLimited)
          ? 'rate_limited'
          : (unsuccessfulGames.length === 0 || !live ? 'success' : (fetchResult.topixFetchedCount > 0 ? 'partial' : 'fallback_used')),
        lastError: detailedErr,
        lastSummary: {
          ...summary,
          fetchDetails: summary.fetchDetails || [],
          failedDetails,
          unsuccessfulGames
        }
      });

      await db.logAuditEvent({
        action: trigger === 'auto_scheduler' || trigger === 'cron' || trigger === 'request_catchup' ? 'AUTO_RATE_SYNC' : 'PRICE_SYNC_LIVE_TOPIX',
        category: 'Prices',
        actor,
        details: `${trigger}: synced ${syncResult.liveMatchedCount}/${syncResult.updatedCount} live Topix raw prices (${syncResult.rawChangedCount} changed) at +${margin}% margin`,
        metadata: summary
      });

      if (trackProgress) {
        const finishedAt = new Date().toISOString();
        Object.assign(priceSyncLiveProgress, {
          running: false,
          phase: 'done',
          percent: 100,
          waitNote: detailedErr || `Synced ${fetchResult.topixFetchedCount} Topix game(s), ${syncResult.rawChangedCount} raw price change(s).`,
          finishedAt,
          fetchDetails: fetchResult.fetchDetails || [],
          unsuccessfulGames
        });
        recordPriceSyncReport({
          id: `psr_${Date.now()}`,
          timestamp: finishedAt,
          trigger,
          scope: scopeGameId,
          status: fetchResult.rateLimited ? 'rate_limited' : (unsuccessfulGames.length > 0 ? 'issue' : 'ok'),
          topixGamesFetched: fetchResult.topixFetchedCount,
          failedCount: unsuccessfulGames.length,
          rawChangedCount: syncResult.rawChangedCount,
          message: detailedErr || `Fetched ${fetchResult.topixFetchedCount} Topix game(s), ${syncResult.rawChangedCount} raw changes`
        });
      }

      return {
        ...summary,
        scope: scopeGameId,
        preview: syncResult.items
      };
    }

    // Side-effect-free live preview using Topix API rates or Smile.One Coin formula -> rawPrice column
    const preview = [];
    let liveMatchedCount = 0;
    let rawChangedCount = 0;

    for (const g of targetGames) {
      if (!g || !Array.isArray(g.packages)) continue;
      const isSmileOne = String(g.apiProvider || 'topix').trim().toLowerCase() === 'smileone';
      const cleanId = String(g.id).trim().toLowerCase();
      const topixKey = g.topixGameCode ? String(g.topixGameCode).trim().toLowerCase() : null;
      const pricelist = (!isSmileOne && (fetchResult.pricelistsByGameId[cleanId] || (topixKey ? fetchResult.pricelistsByGameId[topixKey] : null))) || null;

      for (const p of g.packages) {
        const previousRaw = db.resolvePackageRawPrice(p);
        const match = pricelist ? db.findWholesaleMatch(p, pricelist) : null;
        const coinRate = (p.coinRate !== undefined && p.coinRate !== null && Number(p.coinRate) > 0)
          ? db.normalizeRawRate(p.coinRate)
          : null;
        let rawPrice = previousRaw;
        let rawSource = 'stored_fallback';
        let rawChanged = false;

        if (isSmileOne) {
          if (coinRate && effectiveSmileCoinRate > 0) {
            rawPrice = db.normalizeRawRate(effectiveSmileCoinRate * coinRate);
            rawSource = 'smile_coin_formula';
            rawChanged = Math.abs(rawPrice - previousRaw) > 0.00005;
            if (rawChanged) rawChangedCount++;
          }
        } else if (match && Number.isFinite(Number(match.rawPrice)) && Number(match.rawPrice) > 0) {
          rawPrice = db.normalizeRawRate(match.rawPrice);
          rawSource = 'topix_live';
          rawChanged = Math.abs(rawPrice - previousRaw) > 0.00005;
          liveMatchedCount++;
          if (rawChanged) rawChangedCount++;
        }

        const currentPrice = Number(p.price) || rawPrice;
        const currentResellerPrice = (p.resellerPrice !== undefined && p.resellerPrice !== null && Number(p.resellerPrice) > 0)
          ? Number(p.resellerPrice)
          : currentPrice;
        const newPrice = db.computeRetailFromRaw(rawPrice, margin);
        const newResellerPrice = db.computeRetailFromRaw(rawPrice, resellerMargin);
        const profitAmount = Number((newPrice - rawPrice).toFixed(2));
        const resellerProfitAmount = Number((newResellerPrice - rawPrice).toFixed(2));
        const priceDiff = Number((newPrice - currentPrice).toFixed(2));

        preview.push({
          gameId: g.id,
          gameName: g.name,
          apiProvider: g.apiProvider || 'topix',
          topixCode: g.topixGameCode || null,
          packageId: p.id,
          packageName: p.name,
          denom: p.denom,
          coinRate,
          rawPrice,
          previousRawPrice: previousRaw,
          rawSource,
          rawChanged,
          basePrice: rawPrice,
          currentPrice: Number(currentPrice.toFixed(2)),
          currentResellerPrice: Number(currentResellerPrice.toFixed(2)),
          profitPercent: margin,
          resellerProfitPercent: resellerMargin,
          newPrice,
          newResellerPrice,
          profitAmount,
          resellerProfitAmount,
          priceDiff
        });
      }
    }

    const previewUnsuccessfulGames = buildUnsuccessfulSyncGames({
      targetGames,
      fetchDetails: fetchResult.fetchDetails || [],
      items: preview,
      smileCoinRate: effectiveSmileCoinRate,
      live
    });

    if (trackProgress) {
      const finishedAt = new Date().toISOString();
      const firstIssue = failedDetails[0] || previewUnsuccessfulGames[0];
      const previewMsg = firstIssue
        ? `${firstIssue.rateLimited ? 'Rate limit' : 'Issue'} on ${firstIssue.gameName || firstIssue.code}: ${firstIssue.message}`
        : `Preview fetched ${fetchResult.topixFetchedCount} Topix game(s), ${liveMatchedCount} matched`;
      Object.assign(priceSyncLiveProgress, {
        running: false,
        phase: 'done',
        percent: 100,
        waitNote: previewMsg,
        finishedAt,
        fetchDetails: fetchResult.fetchDetails || [],
        unsuccessfulGames: previewUnsuccessfulGames
      });
      recordPriceSyncReport({
        id: `psr_${Date.now()}`,
        timestamp: finishedAt,
        trigger: 'live_preview',
        scope: scopeGameId,
        status: fetchResult.rateLimited ? 'rate_limited' : (previewUnsuccessfulGames.length > 0 ? 'issue' : 'ok'),
        topixGamesFetched: fetchResult.topixFetchedCount,
        failedCount: previewUnsuccessfulGames.length,
        rawChangedCount,
        message: previewMsg
      });
    }

    return {
      profitPercent: margin,
      resellerProfitPercent: resellerMargin,
      smileCoinRate: effectiveSmileCoinRate,
      scope: scopeGameId,
      totalItems: preview.length,
      liveMatchedCount,
      rawChangedCount,
      topixGamesFetched: fetchResult.topixFetchedCount,
      failedCodes: fetchResult.failedCodes,
      fetchDetails: fetchResult.fetchDetails || [],
      failedDetails,
      unsuccessfulGames: previewUnsuccessfulGames,
      rateLimited: Boolean(fetchResult.rateLimited),
      preview
    };
  } catch (err) {
    if (trackProgress) {
      const finishedAt = new Date().toISOString();
      Object.assign(priceSyncLiveProgress, {
        running: false,
        phase: 'error',
        waitNote: sanitizeTopixMonitorMessage(err.message || 'Sync error'),
        finishedAt
      });
      recordPriceSyncReport({
        id: `psr_${Date.now()}`,
        timestamp: finishedAt,
        trigger: persist ? trigger : 'live_preview',
        scope: scopeGameId,
        status: 'error',
        topixGamesFetched: 0,
        failedCount: 1,
        rawChangedCount: 0,
        message: sanitizeTopixMonitorMessage(err.message || 'Sync error')
      });
    }
    throw err;
  }
}

let autoRateSyncTimer = null;

async function maybeRunDueAutoRateSync(trigger = 'auto_scheduler', { force = false } = {}) {
  if (isAutoRateSyncRunning) return { skipped: true, reason: 'already_running' };
  const cfg = await getAutoSyncConfig();
  if (!cfg.enabled) return { skipped: true, reason: 'disabled', cfg };

  const intervalMs = clampAutoSyncMinutes(cfg.intervalMinutes) * 60 * 1000;
  const nextRunMs = cfg.nextRunAt ? new Date(cfg.nextRunAt).getTime() : 0;
  const lastRunMs = cfg.lastRunAt ? new Date(cfg.lastRunAt).getTime() : 0;
  const isDue = force ||
    !cfg.lastRunAt ||
    (nextRunMs > 0 ? Date.now() >= nextRunMs : (Date.now() - lastRunMs >= intervalMs));

  if (!isDue) {
    return { skipped: true, reason: 'not_due', cfg };
  }

  isAutoRateSyncRunning = true;
  try {
    await db.ensureReady();
    const result = await runLiveTopixRateSync({
      gameId: 'all',
      profitPercent: null,
      actor: trigger === 'cron' ? 'HourlyCron' : 'AutoRateUpdater',
      trigger,
      persist: true,
      updateRetailPrices: true,
      live: true
    });
    const updatedCfg = await getAutoSyncConfig();
    return { skipped: false, result, cfg: updatedCfg };
  } catch (e) {
    console.error('[AutoRateSync] Scheduled sync error:', e.message);
    const cur = await getAutoSyncConfig();
    await db.setSetting('auto_rate_sync_config', {
      ...cur,
      lastStatus: 'error',
      lastError: e.message,
      nextRunAt: new Date(Date.now() + Math.min(intervalMs, 5 * 60 * 1000)).toISOString()
    });
    return { skipped: false, error: e.message, cfg: await getAutoSyncConfig() };
  } finally {
    isAutoRateSyncRunning = false;
  }
}

async function rescheduleAutoRateSync() {
  if (autoRateSyncTimer) {
    clearInterval(autoRateSyncTimer);
    autoRateSyncTimer = null;
  }
  const cfg = await getAutoSyncConfig();
  if (!cfg.enabled) return cfg;

  // Poll every 25s and trigger strictly when Date.now() >= nextRunAt (survives OS sleep & keeps exact cadence)
  autoRateSyncTimer = setInterval(() => {
    maybeRunDueAutoRateSync('auto_scheduler').catch(() => {});
  }, 25000);
  if (typeof autoRateSyncTimer.unref === 'function') {
    autoRateSyncTimer.unref();
  }

  // Catch up immediately in background if already overdue at startup
  maybeRunDueAutoRateSync('auto_scheduler').catch(() => {});
  return cfg;
}

// 1. Get Price Sync Settings (Customer & Reseller profit %, Smile Coin Rate, auto-rate scheduler)
app.get('/api/admin/price-sync/settings', requireAdminAuth, async (req, res) => {
  try {
    const defaultProfitPercent = await db.getSetting('defaultProfitPercent', 1.5);
    const resellerProfitPercent = await db.getSetting('resellerProfitPercent', Number(defaultProfitPercent));
    const smileCoinRate = await db.getSetting('smileCoinRate', 0);
    const autoSync = await getAutoSyncConfig();
    if (autoSync?.lastSummary && !Array.isArray(autoSync.lastSummary.unsuccessfulGames) && Array.isArray(autoSync.lastSummary.failedDetails)) {
      autoSync.lastSummary.unsuccessfulGames = autoSync.lastSummary.failedDetails;
    }
    res.json({
      success: true,
      defaultProfitPercent: Number(defaultProfitPercent),
      resellerProfitPercent: Number(resellerProfitPercent),
      smileCoinRate: Number(smileCoinRate),
      topixConfigured: Boolean(TOPIX_CONFIG.apiKey),
      autoSync,
      priceSyncProgress: getPriceSyncLiveProgressSnapshot(),
      priceSyncMonitor: getTopixMonitorSnapshot('priceSync')
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 1A. Lightweight Price Sync Live Progress & Topix Rate-Sync Monitor (isolated from Overview live monitor)
app.get('/api/admin/price-sync/live-status', requireAdminAuth, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    progress: getPriceSyncLiveProgressSnapshot(),
    monitor: getTopixMonitorSnapshot('priceSync')
  });
});

// 1B. Configure Auto Rate Update Scheduler (saves interval/margin, runs immediately on enable/save if requested or due)
app.post('/api/admin/price-sync/auto-config', requireAdminAuth, async (req, res) => {
  try {
    const enabled = Boolean(req.body.enabled);
    const intervalMinutes = clampAutoSyncMinutes(req.body.intervalMinutes);
    const runNow = Boolean(req.body.runNow);

    // Optional margins/coinRate passed with schedule save so auto-calculator uses exact active rates
    if (req.body.profitPercent !== undefined && req.body.profitPercent !== null) {
      const parsedMargin = parseFloat(req.body.profitPercent);
      if (!isNaN(parsedMargin) && parsedMargin >= 0 && parsedMargin <= 500) {
        await db.setSetting('defaultProfitPercent', parsedMargin);
      }
    }
    if (req.body.resellerProfitPercent !== undefined && req.body.resellerProfitPercent !== null) {
      const parsedReseller = parseFloat(req.body.resellerProfitPercent);
      if (!isNaN(parsedReseller) && parsedReseller >= 0 && parsedReseller <= 500) {
        await db.setSetting('resellerProfitPercent', parsedReseller);
      }
    }
    if (req.body.smileCoinRate !== undefined && req.body.smileCoinRate !== null && req.body.smileCoinRate !== '') {
      const parsedCoin = parseFloat(req.body.smileCoinRate);
      if (!isNaN(parsedCoin) && parsedCoin >= 0) {
        await db.setSetting('smileCoinRate', db.normalizeSmileRate(parsedCoin));
      }
    }

    const current = await getAutoSyncConfig();
    const shouldRunImmediately = enabled && (runNow || !current.enabled || !current.lastRunAt);
    const nextConfig = {
      ...current,
      enabled,
      intervalMinutes,
      nextRunAt: enabled
        ? (shouldRunImmediately && !runNow
          ? new Date().toISOString()
          : new Date(Date.now() + intervalMinutes * 60 * 1000).toISOString())
        : null,
      lastError: enabled ? null : current.lastError
    };
    await db.setSetting('auto_rate_sync_config', nextConfig);

    let syncSummary = null;
    if (runNow && enabled) {
      const exec = await maybeRunDueAutoRateSync('auto_scheduler', { force: true });
      syncSummary = exec.result || null;
    } else if (shouldRunImmediately) {
      maybeRunDueAutoRateSync('auto_scheduler', { force: true }).catch(() => {});
    }

    await rescheduleAutoRateSync();
    const finalAutoConfig = await getAutoSyncConfig();
    const activeMargin = Number(await db.getSetting('defaultProfitPercent', 1.5));
    const activeResellerMargin = Number(await db.getSetting('resellerProfitPercent', activeMargin));
    const activeSmileCoinRate = Number(await db.getSetting('smileCoinRate', 0));

    await db.logAuditEvent({
      action: 'AUTO_RATE_SYNC_CONFIG',
      category: 'Prices',
      actor: req.admin?.email || req.admin?.username || 'Admin',
      details: `${enabled ? 'Enabled' : 'Disabled'} automatic rate updates (every ${intervalMinutes} min, customer +${activeMargin}%, reseller +${activeResellerMargin}%)`
    });

    res.json({
      success: true,
      message: enabled
        ? (syncSummary
          ? `Auto rate updater enabled (every ${intervalMinutes}m at +${activeMargin}% / Reseller +${activeResellerMargin}%) & synced ${syncSummary.liveMatchedCount || 0} live rates!`
          : `Auto rate updater active! Runs every ${intervalMinutes}m.`)
        : 'Automatic rate updates paused.',
      defaultProfitPercent: activeMargin,
      resellerProfitPercent: activeResellerMargin,
      smileCoinRate: activeSmileCoinRate,
      syncResult: syncSummary,
      autoSync: finalAutoConfig,
      priceSyncProgress: getPriceSyncLiveProgressSnapshot(),
      priceSyncMonitor: getTopixMonitorSnapshot('priceSync')
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. Save Customer & Reseller Profit Margins + Smile Coin Rate
app.post('/api/admin/price-sync/save-margin', requireAdminAuth, async (req, res) => {
  try {
    const margin = parseFloat(req.body.profitPercent);
    if (isNaN(margin) || margin < 0 || margin > 500) {
      return res.status(400).json({ success: false, error: 'Please enter a valid customer profit percentage (0 to 500).' });
    }
    await db.setSetting('defaultProfitPercent', margin);

    let resellerMargin = Number(await db.getSetting('resellerProfitPercent', margin));
    if (req.body.resellerProfitPercent !== undefined && req.body.resellerProfitPercent !== null && req.body.resellerProfitPercent !== '') {
      const parsedReseller = parseFloat(req.body.resellerProfitPercent);
      if (isNaN(parsedReseller) || parsedReseller < 0 || parsedReseller > 500) {
        return res.status(400).json({ success: false, error: 'Please enter a valid reseller profit percentage (0 to 500).' });
      }
      resellerMargin = parsedReseller;
      await db.setSetting('resellerProfitPercent', resellerMargin);
    }

    let smileRate = Number(await db.getSetting('smileCoinRate', 0));
    if (req.body.smileCoinRate !== undefined && req.body.smileCoinRate !== null && req.body.smileCoinRate !== '') {
      const parsedCoin = parseFloat(req.body.smileCoinRate);
      if (isNaN(parsedCoin) || parsedCoin < 0) {
        return res.status(400).json({ success: false, error: 'Please enter a valid Smile Coin rate (0 or higher).' });
      }
      smileRate = db.normalizeSmileRate(parsedCoin);
      await db.setSetting('smileCoinRate', smileRate);
    }

    res.json({
      success: true,
      message: `Rates locked! Customer +${margin}%, Reseller +${resellerMargin}%${smileRate > 0 ? `, 1 Smile Coin = ${smileRate} USDT` : ''}.`,
      defaultProfitPercent: margin,
      resellerProfitPercent: resellerMargin,
      smileCoinRate: smileRate
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2B. Save & Apply Smile Coin Rate (updates Smile.One prices across catalog)
app.post('/api/admin/price-sync/smile-rate', requireAdminAuth, async (req, res) => {
  try {
    const rateNum = parseFloat(req.body.smileCoinRate);
    if (isNaN(rateNum) || rateNum <= 0) {
      return res.status(400).json({ success: false, error: 'Please enter a valid positive Smile Coin rate (in USDT per 1 Smile Coin).' });
    }
    const normalizedRate = db.normalizeSmileRate(rateNum);
    await db.setSetting('smileCoinRate', normalizedRate);

    const custMargin = req.body.profitPercent !== undefined && req.body.profitPercent !== null && req.body.profitPercent !== ''
      ? parseFloat(req.body.profitPercent)
      : Number(await db.getSetting('defaultProfitPercent', 1.5));
    const resMargin = req.body.resellerProfitPercent !== undefined && req.body.resellerProfitPercent !== null && req.body.resellerProfitPercent !== ''
      ? parseFloat(req.body.resellerProfitPercent)
      : Number(await db.getSetting('resellerProfitPercent', custMargin));

    let appliedSummary = null;
    if (req.body.applyNow !== false) {
      const allGames = await db.getGames(true);
      const smileGames = allGames.filter(g => String(g.apiProvider || 'topix').toLowerCase() === 'smileone');
      let updatedCount = 0;
      for (const g of smileGames) {
        const resSync = await db.syncCatalogWithTopixRates({
          gameId: g.id,
          profitPercent: isNaN(custMargin) ? 1.5 : custMargin,
          resellerProfitPercent: isNaN(resMargin) ? custMargin : resMargin,
          smileCoinRate: normalizedRate,
          pricelistsByGameId: {},
          updateRetailPrices: true
        });
        updatedCount += resSync.updatedCount || 0;
      }
      appliedSummary = { smileGamesCount: smileGames.length, updatedCount };
    }

    res.json({
      success: true,
      smileCoinRate: normalizedRate,
      appliedSummary,
      message: appliedSummary
        ? `Saved 1 Smile Coin = ${normalizedRate} USDT and recalculated ${appliedSummary.updatedCount} Smile.One packages across ${appliedSummary.smileGamesCount} product(s)!`
        : `Saved 1 Smile Coin = ${normalizedRate} USDT!`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. Price Sync Preview (Fetches live Topix rates + Smile Coin formula -> Customer & Reseller preview)
app.get('/api/admin/price-sync/preview', requireAdminAuth, async (req, res) => {
  try {
    const margin = parseFloat(req.query.profitPercent !== undefined ? req.query.profitPercent : await db.getSetting('defaultProfitPercent', 1.5));
    if (isNaN(margin) || margin < 0) {
      return res.status(400).json({ success: false, error: 'Valid customer profit percentage is required' });
    }
    const resellerMargin = req.query.resellerProfitPercent !== undefined
      ? parseFloat(req.query.resellerProfitPercent)
      : Number(await db.getSetting('resellerProfitPercent', margin));
    const smileCoinRate = req.query.smileCoinRate !== undefined && req.query.smileCoinRate !== ''
      ? parseFloat(req.query.smileCoinRate)
      : null;

    const scopeGameId = req.query.gameId && req.query.gameId !== 'all' ? req.query.gameId.trim().toLowerCase() : 'all';
    const live = req.query.live !== '0';
    const result = await runLiveTopixRateSync({
      gameId: scopeGameId,
      profitPercent: margin,
      resellerProfitPercent: isNaN(resellerMargin) ? margin : resellerMargin,
      smileCoinRate: (smileCoinRate !== null && !isNaN(smileCoinRate)) ? smileCoinRate : null,
      persist: false,
      live
    });

    res.json({
      success: true,
      ...result,
      priceSyncProgress: getPriceSyncLiveProgressSnapshot(),
      priceSyncMonitor: getTopixMonitorSnapshot('priceSync')
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Commit Live Rate Sync (Topix API + Smile.One Coin formula -> Customer & Reseller prices)
app.post('/api/admin/price-sync', requireAdminAuth, async (req, res) => {
  try {
    const rawMargin = req.body.profitPercent;
    const margin = rawMargin !== undefined && rawMargin !== null ? parseFloat(rawMargin) : Number(await db.getSetting('defaultProfitPercent', 1.5));

    if (isNaN(margin) || margin < 0) {
      return res.status(400).json({ success: false, error: 'Please enter a valid customer profit margin percentage (e.g. 1.5).' });
    }

    const rawReseller = req.body.resellerProfitPercent;
    const resellerMargin = (rawReseller !== undefined && rawReseller !== null && rawReseller !== '')
      ? parseFloat(rawReseller)
      : Number(await db.getSetting('resellerProfitPercent', margin));
    if (isNaN(resellerMargin) || resellerMargin < 0) {
      return res.status(400).json({ success: false, error: 'Please enter a valid reseller profit margin percentage.' });
    }

    const rawSmileRate = req.body.smileCoinRate;
    const smileCoinRate = (rawSmileRate !== undefined && rawSmileRate !== null && rawSmileRate !== '')
      ? parseFloat(rawSmileRate)
      : null;

    const rawOnly = Boolean(req.body.rawOnly);
    if (!rawOnly) {
      await db.setSetting('defaultProfitPercent', margin);
      await db.setSetting('resellerProfitPercent', resellerMargin);
    }
    if (smileCoinRate !== null && !isNaN(smileCoinRate) && smileCoinRate >= 0) {
      await db.setSetting('smileCoinRate', db.normalizeRawRate(smileCoinRate, 0));
    }

    const scopeGameId = req.body.gameId && req.body.gameId !== 'all' ? String(req.body.gameId).trim().toLowerCase() : 'all';
    const result = await runLiveTopixRateSync({
      gameId: scopeGameId,
      profitPercent: margin,
      resellerProfitPercent: resellerMargin,
      smileCoinRate: (smileCoinRate !== null && !isNaN(smileCoinRate)) ? smileCoinRate : null,
      actor: req.admin?.email || req.admin?.username || 'Admin',
      trigger: rawOnly ? 'manual_raw_fetch' : 'manual_price_sync',
      persist: true,
      updateRetailPrices: !rawOnly,
      live: req.body.live !== false
    });

    const targetName = scopeGameId !== 'all' ? (await db.getGame(scopeGameId))?.name || scopeGameId : 'all products';
    const msg = rawOnly
      ? `Synced raw base rates across ${targetName} (${result.rawChangedCount} changed)!`
      : `Updated ${result.updatedPackagesCount} package rates for ${targetName} (Customer +${margin}%, Reseller +${resellerMargin}%)!`;

    res.json({
      success: true,
      message: msg,
      ...result,
      autoSync: await getAutoSyncConfig(),
      priceSyncProgress: getPriceSyncLiveProgressSnapshot(),
      priceSyncMonitor: getTopixMonitorSnapshot('priceSync')
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4B. Cron Webhook Endpoint for Scheduled Hourly Topix Rate Sync (Vercel Cron / External Cron)
app.all('/api/cron/sync-rates', async (req, res) => {
  try {
    const cronSecret = process.env.CRON_SECRET || process.env.ADMIN_SECRET || '';
    const authHeader = String(req.get('Authorization') || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const supplied = bearer || req.get('x-cron-secret') || req.query.secret || '';

    if (!cronSecret || !timingSafeCompareText(supplied, cronSecret)) {
      return res.status(401).json({ success: false, error: 'Unauthorized cron trigger' });
    }

    const autoSync = await getAutoSyncConfig();
    const force = req.query.force === '1' || req.query.force === 'true';
    if (!autoSync.enabled && !force) {
      return res.json({
        success: true,
        skipped: true,
        message: 'Auto rate update is currently disabled in Admin Price Sync settings.'
      });
    }

    if (isAutoRateSyncRunning) {
      return res.json({ success: true, skipped: true, message: 'Rate sync already in progress' });
    }

    isAutoRateSyncRunning = true;
    try {
      const result = await runLiveTopixRateSync({
        gameId: 'all',
        profitPercent: null,
        actor: 'HourlyCron',
        trigger: 'cron',
        persist: true,
        updateRetailPrices: true,
        live: true
      });
      res.json({
        success: true,
        message: `Auto-synced ${result.liveMatchedCount} live Topix Raw Prices (${result.rawChangedCount} changed) at +${result.profitPercent}% margin.`,
        ...result
      });
    } finally {
      isAutoRateSyncRunning = false;
    }
  } catch (err) {
    console.error('[Cron Sync] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

// 5. Update Package Raw Price (rawPrice / basePrice)
app.put('/api/admin/packages/base-price', requireAdminAuth, async (req, res) => {
  try {
    const { gameId, packageId, rawPrice, basePrice } = req.body;
    const rawVal = rawPrice !== undefined && rawPrice !== null ? rawPrice : basePrice;
    if (!gameId || !packageId || isNaN(Number(rawVal))) {
      return res.status(400).json({ success: false, error: 'Valid gameId, packageId, and rawPrice are required.' });
    }

    const updated = await db.updatePackageBasePrice(gameId, packageId, Number(rawVal));
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Game or package not found.' });
    }

    res.json({
      success: true,
      message: 'Package Raw Price updated successfully!',
      game: updated
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==================== ADMIN PLATFORM SETTINGS & SECURITY ====================

// 1. Get Platform Settings
app.get('/api/admin/settings', requireAdminAuth, async (req, res) => {
  try {
    const settings = await db.getAllSettings();
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. Save Platform Settings (Cryptographically validates crypto deposit wallet addresses)
app.put('/api/admin/settings', requireAdminAuth, async (req, res) => {
  try {
    const payload = { ...(req.body || {}) };
    if (payload.deposit_addresses && typeof payload.deposit_addresses === 'object') {
      const validatedAddrs = {};
      for (const [field, netKey] of [['trc20', 'TRC20'], ['bep20', 'BEP20'], ['polygon', 'POLYGON']]) {
        const rawAddr = String(payload.deposit_addresses[field] || '').trim();
        if (!rawAddr) {
          validatedAddrs[field] = '';
          continue;
        }
        const resCheck = cryptoVerifier.validateWalletAddress(netKey, rawAddr);
        if (!resCheck.valid) {
          return res.status(400).json({ success: false, error: `${netKey} Wallet: ${resCheck.error}` });
        }
        validatedAddrs[field] = resCheck.normalized;
      }
      payload.deposit_addresses = validatedAddrs;
    }

    if (payload.crypto_gateway_config && typeof payload.crypto_gateway_config === 'object') {
      const cg = payload.crypto_gateway_config;
      const minDep = Math.max(1, Math.min(1000, Number(cg.minDepositUSDT ?? 1)));
      const maxAuto = Math.max(minDep, Math.min(50000, Number(cg.maxAutoCreditUSDT ?? 2500)));
      const ttl = Math.max(5, Math.min(60, Math.round(Number(cg.intentTtlMinutes ?? 15))));
      payload.crypto_gateway_config = {
        enabled: Boolean(cg.enabled),
        autoCreditVerified: cg.autoCreditVerified !== false,
        minDepositUSDT: parseFloat(minDep.toFixed(2)),
        maxAutoCreditUSDT: parseFloat(maxAuto.toFixed(2)),
        intentTtlMinutes: ttl,
        requireSenderMatch: false
      };
    }

    const updated = await db.saveSettings(payload);
    res.json({
      success: true,
      message: 'Platform settings saved successfully to database!',
      settings: updated
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. Change Admin Password (Salted Scrypt Hash)
app.post('/api/admin/settings/change-password', requireAdminAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters long' });
    }
    const validCurrent = await verifyAdminCredential(currentPassword);
    if (!validCurrent) {
      return res.status(400).json({ success: false, error: 'Current password is incorrect' });
    }

    const { salt, hash } = db.hashSecret(newPassword);
    await db.setSetting('admin_password_hash', hash);
    await db.setSetting('admin_password_salt', salt);
    await db.setSetting('admin_password', null);

    await db.logAuditEvent({
      action: 'ADMIN_PASSWORD_CHANGE',
      category: 'Settings',
      details: 'Admin authentication password was changed and hashed securely'
    });

    res.json({ success: true, message: 'Admin password changed securely! Use your new password on next login.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. Public Platform Settings (Storefront announcement, support links, manual recharge info, maintenance status)
app.get('/api/settings/public', async (req, res) => {
  try {
    const settings = await db.getAllSettings();
    res.json({
      success: true,
      announcement: settings.storefront_announcement || { active: false },
      support: settings.support_contacts || {},
      manualTopup: settings.manual_topup_config || {
        enabled: true,
        instructions: 'Send your Account ID & Username to the Admin via WhatsApp, Telegram, Discord, or Support Ticket to add funds manually.'
      },
      maintenance: settings.maintenance_mode || { active: false },
      orderPrefix: settings.order_prefix || '1TOPUPZONE'
    });
  } catch (err) {
    console.error('[Public Settings] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

// ==================== ADMIN BULK ORDERS & PROMOTIONS ====================

// Bulk Order Status Update
app.post('/api/admin/orders/bulk-status', requireAdminAuth, async (req, res) => {
  try {
    const { orderIds, status, adminNote } = req.body;
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      return res.status(400).json({ success: false, error: 'No orders selected for bulk action' });
    }
    const result = await db.bulkUpdateOrderStatus(orderIds, status, adminNote);
    res.json({
      success: true,
      message: `Updated status to "${status}" for ${result.count} orders`,
      count: result.count
    });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 1. Get All Promo Coupons (Admin)
app.get('/api/admin/coupons', requireAdminAuth, async (req, res) => {
  try {
    const coupons = await db.getCoupons();
    res.json({ success: true, coupons });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 2. Create Promo Coupon (Admin)
app.post('/api/admin/coupons', requireAdminAuth, async (req, res) => {
  try {
    const coupon = await db.createCoupon(req.body);
    res.json({ success: true, message: `Coupon code "${coupon.code}" created successfully!`, coupon });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
});

// 3. Toggle Coupon Status (Admin)
app.patch('/api/admin/coupons/:code/toggle', requireAdminAuth, async (req, res) => {
  try {
    const updated = await db.toggleCoupon(req.params.code);
    if (!updated) return res.status(404).json({ success: false, error: 'Coupon not found' });
    res.json({ success: true, message: `Coupon ${updated.code} is now ${updated.isActive ? 'Active' : 'Disabled'}`, coupon: updated });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 4. Delete Coupon (Admin)
app.delete('/api/admin/coupons/:code', requireAdminAuth, async (req, res) => {
  try {
    await db.deleteCoupon(req.params.code);
    res.json({ success: true, message: `Coupon code ${req.params.code.toUpperCase()} deleted` });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// 5. Validate Promo Coupon (Public / Storefront)
app.post('/api/coupons/validate', couponLimiter, async (req, res) => {
  try {
    const { code, amount } = req.body;
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ success: false, error: 'Promo coupon code is required' });
    }
    const result = await db.validateCoupon(code, Number(amount) || 0);
    if (!result.valid) {
      return res.status(400).json({ success: false, error: result.error });
    }
    res.json({ success: true, ...result });
  } catch (e) {
    console.error('[Coupons Validate] Error:', e);
    res.status(500).json({ success: false, error: publicErrorMessage(e) });
  }
});

// ==================== CUSTOMER / PUBLIC REST APIS ====================

// 0. First-Party Cached Game Media Proxy (Hides upstream supplier URLs in browser inspect/network)
const gameMediaCache = new Map();
const gameMediaInFlight = new Map();
const MEDIA_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_MEDIA_CACHE_ENTRIES = 350;
const FALLBACK_GAME_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="100%" height="100%" fill="#144234"/><text x="50%" y="54%" fill="#FAF4E8" font-family="sans-serif" font-size="48" font-weight="bold" text-anchor="middle">1T</text></svg>'
);

function fetchUpstreamImageBuffer(targetUrl, depth = 0) {
  return new Promise((resolve, reject) => {
    if (depth > 3) return reject(new Error('Too many redirects'));
    if (!isUpstreamMediaUrl(targetUrl)) return reject(new Error('Disallowed image host'));
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'GET',
        agent: parsed.protocol === 'https:' ? topixHttpsAgent : topixHttpAgent,
        headers: { Accept: 'image/*,*/*;q=0.8' }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          return fetchUpstreamImageBuffer(nextUrl, depth + 1).then(resolve, reject);
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`Upstream image status ${res.statusCode}`));
        }
        const rawType = String(res.headers['content-type'] || 'image/jpeg').split(';')[0].trim().toLowerCase();
        if (!rawType.startsWith('image/')) {
          res.resume();
          return reject(new Error('Upstream response is not an image'));
        }
        const chunks = [];
        let totalBytes = 0;
        res.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > 5 * 1024 * 1024) {
            req.destroy(new Error('Image too large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ buffer: Buffer.concat(chunks), contentType: rawType }));
      }
    );
    req.setTimeout(10000, () => req.destroy(new Error('Media fetch timed out')));
    req.on('error', reject);
    req.end();
  });
}

app.get('/api/media/game/:id', async (req, res) => {
  try {
    const cleanId = String(req.params.id || '').trim();
    const variant = req.query.variant === 'cover' ? 'cover' : 'image';
    const game = await db.getGame(cleanId);
    if (!game) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(FALLBACK_GAME_SVG);
    }

    const rawUrl = variant === 'cover' ? game.coverArt || game.image : game.image;
    if (!rawUrl) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(FALLBACK_GAME_SVG);
    }

    if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
      return res.redirect(302, rawUrl);
    }

    if (!isUpstreamMediaUrl(rawUrl)) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(FALLBACK_GAME_SVG);
    }

    const cacheKey = `${game.id}:${variant}:${rawUrl}`;
    const cached = gameMediaCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(cached.buffer);
    }

    let pending = gameMediaInFlight.get(cacheKey);
    if (!pending) {
      pending = fetchUpstreamImageBuffer(rawUrl).finally(() => {
        gameMediaInFlight.delete(cacheKey);
      });
      gameMediaInFlight.set(cacheKey, pending);
    }

    const fetched = await pending;
    if (gameMediaCache.size >= MAX_MEDIA_CACHE_ENTRIES) {
      const oldestKey = gameMediaCache.keys().next().value;
      if (oldestKey) gameMediaCache.delete(oldestKey);
    }
    gameMediaCache.set(cacheKey, { ...fetched, expiresAt: Date.now() + MEDIA_CACHE_TTL_MS });

    res.setHeader('Content-Type', fetched.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(fetched.buffer);
  } catch {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(FALLBACK_GAME_SVG);
  }
});

// 1. Get Game Catalog + Admin Categories (Dynamic from Database, 100% White-Label, Tier-Aware)
app.get('/api/games', async (req, res) => {
  const { category, search } = req.query;
  const [allGames, settings, auth] = await Promise.all([
    db.getGames(),
    db.getAllSettings(),
    getCustomerFromRequest(req).catch(() => null)
  ]);
  const isReseller = Boolean(auth && String(auth.user?.role || '').toLowerCase() === 'reseller');
  const customCategories = Array.isArray(settings.custom_categories)
    ? settings.custom_categories.map(c => String(c || '').trim()).filter(Boolean)
    : [];

  let results = allGames.map(g => {
    const clean = sanitizeGameForCustomer(g, { isReseller });
    clean.isTrending = Boolean(g.isTrending);
    clean.category = resolveStoreCategory(g.category, customCategories);
    return clean;
  });

  if (category && category !== 'all') {
    const catLower = String(category).trim().toLowerCase();
    if (catLower === 'trending') {
      results = results.filter(g => g.isTrending);
    } else if (catLower === 'games') {
      results = results.filter(g => !g.isTrending && g.category === 'Games');
    } else {
      results = results.filter(g => g.category.toLowerCase() === catLower);
    }
  }

  if (search) {
    const q = search.toLowerCase();
    results = results.filter(g => (g.name && g.name.toLowerCase().includes(q)) || (g.publisher && g.publisher.toLowerCase().includes(q)));
  }

  res.json({
    success: true,
    total: results.length,
    pricingTier: isReseller ? 'reseller' : 'standard',
    categories: customCategories,
    games: results
  });
});

// 2. Get Single Game Details (Dynamic from Database, 100% White-Label, Tier-Aware)
app.get('/api/games/:id', async (req, res) => {
  const [game, settings, auth] = await Promise.all([
    db.getGame(req.params.id),
    db.getAllSettings(),
    getCustomerFromRequest(req).catch(() => null)
  ]);
  if (!game) {
    return res.status(404).json({ success: false, error: 'Game not found' });
  }
  const isReseller = Boolean(auth && String(auth.user?.role || '').toLowerCase() === 'reseller');
  const customCategories = Array.isArray(settings.custom_categories)
    ? settings.custom_categories.map(c => String(c || '').trim()).filter(Boolean)
    : [];
  const clean = sanitizeGameForCustomer(game, { isReseller });
  clean.isTrending = Boolean(game.isTrending);
  clean.category = resolveStoreCategory(game.category, customCategories);
  res.json({ success: true, pricingTier: isReseller ? 'reseller' : 'standard', game: clean });
});

// 3. User Validation API (/api/player/verify & /api/verify-id)
// Implements Topix Reseller API /checkid with keep-alive, short-lived cache, and non-blocking logging
const verifyCache = new Map();
const verifyInFlight = new Map();
const VERIFY_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_VERIFY_CACHE_ENTRIES = 500;

function getCachedVerification(key) {
  const hit = verifyCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    verifyCache.delete(key);
    return null;
  }
  return hit.player;
}

function setCachedVerification(key, playerObj) {
  if (verifyCache.size >= MAX_VERIFY_CACHE_ENTRIES) {
    const oldestKey = verifyCache.keys().next().value;
    if (oldestKey) verifyCache.delete(oldestKey);
  }
  verifyCache.set(key, { player: playerObj, expiresAt: Date.now() + VERIFY_CACHE_TTL_MS });
}

async function handleVerifyPlayer(req, res) {
  const { gameId, playerId, zoneId, charname } = req.body;

  const game = await db.getGame(gameId);
  if (game && game.isVoucher) {
    return res.status(400).json({
      success: false,
      error: 'This product delivers an instant digital voucher/PIN and does not require Player ID verification.'
    });
  }

  const schema = (game && Array.isArray(game.inputSchema)) ? game.inputSchema : [];
  const serverField = schema.find(f => f.key === 'serverid');
  const charField = schema.find(f => f.key === 'charname');
  const needsZone = Boolean(serverField ? serverField.required !== false : (game && game.requiresZone));
  const needsChar = Boolean(charField ? charField.required !== false : (game && game.requiresCharname));

  if (!playerId || String(playerId).trim().length < 3) {
    return res.status(400).json({
      success: false,
      error: 'Please enter a valid User ID / Player ID'
    });
  }

  if (needsZone && (!zoneId || String(zoneId).trim().length < 1)) {
    const label = serverField ? serverField.label : 'Zone / Server ID';
    return res.status(400).json({
      success: false,
      error: `${label} is required for ${game ? game.name : 'this game'}`
    });
  }

  if (needsChar && (!charname || String(charname).trim().length < 1)) {
    const label = charField ? charField.label : 'Character Name';
    return res.status(400).json({
      success: false,
      error: `${label} is required for ${game ? game.name : 'this game'}`
    });
  }

  const cleanPlayerId = String(playerId).trim();
  const cleanZoneId = zoneId ? String(zoneId).trim() : null;
  const provider = String((game && game.apiProvider) || 'topix').trim().toLowerCase();

  if (provider === 'smileone') {
    const smileProduct = (game && game.topixGameCode) ? String(game.topixGameCode).trim() : gameId;
    const smileRegion = smileOne.normalizeRegion(game && game.smileRegion) || 'br';
    const fallbackProductId = (game && Array.isArray(game.packages) && game.packages[0])
      ? String(game.packages[0].denom || game.packages[0].amount || '').trim()
      : '';
    const smileProductId = String((req.body && req.body.productid) || fallbackProductId || '').trim();
    if (!smileOne.isConfigured()) {
      return res.status(500).json({
        success: false,
        error: 'Publisher verification service not configured.'
      });
    }

    const cacheKey = `smileone:${smileRegion}:${smileProduct}:${cleanPlayerId}:${cleanZoneId || ''}`;
    const cachedPlayer = getCachedVerification(cacheKey);
    if (cachedPlayer) {
      return res.json({
        success: true,
        verified: true,
        cached: true,
        player: cachedPlayer,
        data: cachedPlayer
      });
    }

    try {
      let smilePromise = verifyInFlight.get(cacheKey);
      if (!smilePromise) {
        console.log(`[SmileOne getrole] Validating ${smileProduct} (${smileRegion}) user ${cleanPlayerId} (zone: ${cleanZoneId || 'none'})...`);
        smilePromise = smileOne.getRole({
          product: smileProduct,
          productid: smileProductId,
          userid: cleanPlayerId,
          zoneid: cleanZoneId || '',
          region: smileRegion
        }).finally(() => {
          verifyInFlight.delete(cacheKey);
        });
        verifyInFlight.set(cacheKey, smilePromise);
      }

      const smileRes = await smilePromise;
      db.logTopixEvent('smileone_getrole', { product: smileProduct, userid: cleanPlayerId, zoneid: cleanZoneId }, smileRes)
        .catch(err => console.warn('[SmileOne log] non-blocking warning:', err.message));

      if (smileRes && smileRes.ok && smileRes.username) {
        const playerObj = {
          gameId,
          playerId: cleanPlayerId,
          zoneId: cleanZoneId || smileRes.zone || 'Global Server',
          ign: smileRes.username,
          region: smileRes.zone || 'Official Publisher Server',
          avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${cleanPlayerId}`,
          verifiedAt: new Date().toISOString()
        };
        setCachedVerification(cacheKey, playerObj);
        return res.json({
          success: true,
          verified: true,
          player: playerObj,
          data: playerObj
        });
      }

      if (smileRes && (smileRes.status === 504 || smileRes.status === '504')) {
        return res.status(504).json({
          success: false,
          error: 'Publisher verification gateway timed out. Please try again.'
        });
      }

      return res.status(404).json({
        success: false,
        error: (smileRes && smileRes.message && !/smile|api|sign/i.test(smileRes.message))
          ? smileRes.message
          : 'Player ID / User ID not found on official publisher server. Please verify your in-game details.'
      });
    } catch (apiErr) {
      console.error('[SmileOne getrole] Network / Gateway Error:', apiErr.message);
      return res.status(502).json({
        success: false,
        error: 'Publisher verification gateway temporarily unavailable. Please verify your details and try again.'
      });
    }
  }

  // Real In-Game ID Verification via Topix Reseller API
  const topixGameCode = (game && game.topixGameCode) || TOPIX_GAME_MAP[gameId] || gameId;
  if (!TOPIX_CONFIG.apiKey) {
    return res.status(500).json({
      success: false,
      error: 'Publisher verification service not configured.'
    });
  }

  const cacheKey = `topix:${topixGameCode}:${cleanPlayerId}:${cleanZoneId || ''}`;
  const cachedPlayer = getCachedVerification(cacheKey);
  if (cachedPlayer) {
    return res.json({
      success: true,
      verified: true,
      cached: true,
      player: cachedPlayer,
      data: cachedPlayer
    });
  }

  try {
    let topixPromise = verifyInFlight.get(cacheKey);
    if (!topixPromise) {
      console.log(`[Topix checkid] Validating ${topixGameCode} user ${cleanPlayerId} (zone: ${cleanZoneId || 'none'})...`);
      topixPromise = topix.checkId({
        game: topixGameCode,
        userid: cleanPlayerId,
        serverid: cleanZoneId,
        charname: charname || undefined
      }).finally(() => {
        verifyInFlight.delete(cacheKey);
      });
      verifyInFlight.set(cacheKey, topixPromise);
    }

    const topixRes = await topixPromise;

    // Non-blocking audit log so customer gets IGN immediately after Topix responds
    db.logTopixEvent('checkid', { game: topixGameCode, userid: cleanPlayerId, serverid: cleanZoneId }, topixRes)
      .catch(err => console.warn('[Topix log] non-blocking warning:', err.message));

    if (topixRes && (topixRes.code === '200' || topixRes.code === 200) && topixRes.username) {
      const playerObj = {
        gameId,
        playerId: cleanPlayerId,
        zoneId: cleanZoneId || 'Global Server',
        ign: topixRes.username,
        region: topixRes.region || topixRes.message || 'Official Publisher Server',
        avatarUrl: `https://api.dicebear.com/7.x/bottts/svg?seed=${cleanPlayerId}`,
        verifiedAt: new Date().toISOString()
      };
      setCachedVerification(cacheKey, playerObj);
      return res.json({
        success: true,
        verified: true,
        player: playerObj,
        data: playerObj
      });
    } else if (topixRes && (topixRes.code === 504 || topixRes.code === '504')) {
      return res.status(504).json({
        success: false,
        error: topixRes.message || 'Publisher verification gateway timed out. Please try again.'
      });
    } else {
      const errMsg = (topixRes && topixRes.message && typeof topixRes.message === 'string' && !topixRes.message.includes('error code:'))
        ? topixRes.message
        : 'Player ID / User ID not found on official publisher server. Please verify your in-game details.';
      return res.status(404).json({
        success: false,
        error: errMsg
      });
    }
  } catch (apiErr) {
    console.error('[Topix checkid] Network / Gateway Error:', apiErr.message);
    return res.status(502).json({
      success: false,
      error: 'Publisher verification gateway temporarily unavailable. Please verify your details and try again.'
    });
  }
}

app.post('/api/player/verify', checkoutLimiter, handleVerifyPlayer);
app.post('/api/verify-id', checkoutLimiter, handleVerifyPlayer);

// ==================== CUSTOMER AUTHENTICATION REST APIS ====================
function isHttpsRequest(req) {
  const proto = String(req.get('x-forwarded-proto') || req.protocol || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || proto === 'https');
}

function setCustomerAuthCookie(req, res, token) {
  const maxAge = 7 * 24 * 60 * 60;
  const secureFlag = isHttpsRequest(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `1topup_cust_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`);
}

function clearCustomerAuthCookie(req, res) {
  const secureFlag = isHttpsRequest(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `1topup_cust_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`);
}

app.post('/api/auth/register', customerAuthLimiter, async (req, res) => {
  try {
    const { username, fullName, email, phone, password } = req.body;
    const user = await db.registerCustomer({ username, fullName, email, phone, password });
    const token = crypto.randomBytes(32).toString('hex');
    const session = {
      token,
      userId: user.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    };
    await db.insertUserSession(session);
    setCustomerAuthCookie(req, res, token);
    res.json({
      success: true,
      message: 'Account created and signed in!',
      token,
      user: { ...user, isAdmin: isAuthorizedAdminEmail(user.email) }
    });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
});

async function ensureAdminStorefrontAccount(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const base = (cleanEmail.split('@')[0] || 'admin').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) || 'admin';
  const baseValid = base.length >= 3 ? base : `admin_${base}`;
  const candidates = [
    baseValid,
    `${baseValid.slice(0, 24)}_${Math.floor(1000 + Math.random() * 9000)}`
  ];
  for (const candidate of candidates) {
    const taken = await db.getUserByEmailOrUsername(candidate);
    if (!taken) {
      return db.registerCustomer({ username: candidate, email: cleanEmail, password, skipPhone: true });
    }
  }
  return db.registerCustomer({
    username: `admin_${Date.now().toString().slice(-6)}`,
    email: cleanEmail,
    password,
    skipPhone: true
  });
}

app.post('/api/auth/login', customerAuthLimiter, async (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || req.body.username || '').trim();
    const password = req.body.password;
    if (!identifier || !password) {
      return res.status(400).json({ success: false, error: 'Email/username and password are required' });
    }

    let result = await db.authenticateCustomer(identifier, password);

    // Allow the authorized ADMIN_EMAIL owner to sign in on the storefront using ADMIN_PASSWORD too
    if (!result.success && getAllowedAdminEmails().size > 0) {
      const existing = await db.getUserByEmailOrUsername(identifier);
      const isSuspended = existing && (existing.status || '').toLowerCase() === 'suspended';
      if (existing && !isSuspended && isAuthorizedAdminEmail(existing.email)) {
        if (await verifyAdminCredential(password)) {
          result = { success: true, user: db.sanitizeUser(existing) };
        }
      } else if (!existing && isAuthorizedAdminEmail(identifier)) {
        if (await verifyAdminCredential(password)) {
          const provisioned = await ensureAdminStorefrontAccount(identifier, password);
          result = { success: true, user: provisioned };
        }
      }
    }

    if (!result.success) {
      return res.status(401).json({ success: false, error: result.error });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const session = {
      token,
      userId: result.user.id,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    };
    await db.insertUserSession(session);
    setCustomerAuthCookie(req, res, token);
    res.json({
      success: true,
      message: 'Signed in successfully!',
      token,
      user: { ...result.user, isAdmin: isAuthorizedAdminEmail(result.user.email) }
    });
  } catch (e) {
    const status = /Database connection unavailable/i.test(e.message) ? 503 : 500;
    res.status(status).json({ success: false, error: e.message });
  }
});

app.post('/api/auth/change-password', requireCustomerAuth, customerAuthLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    await db.changeCustomerPassword(req.user.id, currentPassword, newPassword, req.customerToken);
    res.json({ success: true, message: 'Password updated successfully!' });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  const auth = await getCustomerFromRequest(req);
  if (auth && auth.token) {
    await db.deleteUserSession(auth.token);
  }
  clearCustomerAuthCookie(req, res);
  res.json({ success: true, message: 'Signed out successfully' });
});

app.get('/api/auth/me', async (req, res) => {
  const auth = await getCustomerFromRequest(req);
  if (!auth) {
    return res.json({ success: true, authenticated: false, user: null });
  }
  const userStats = await db.getUserStats(auth.user.id);
  res.json({
    success: true,
    authenticated: true,
    user: {
      ...auth.user,
      isAdmin: isAuthorizedAdminEmail(auth.user.email),
      orderCount: userStats.orderCount || 0,
      totalSpent: userStats.totalSpent || 0
    }
  });
});

// ==================== CUSTOMER SUPPORT TICKETS & CONTACT ====================
app.post('/api/tickets', checkoutLimiter, async (req, res) => {
  try {
    const auth = await getCustomerFromRequest(req);
    const { name, email, subject, category, message } = req.body;
    const ticket = await db.createTicket({
      userId: auth ? auth.user.id : null,
      name: name || (auth ? auth.user.username : 'Guest Visitor'),
      email: email || (auth ? auth.user.email : ''),
      subject: subject || 'Contact Inquiry',
      category: category || 'General Inquiry',
      message
    });
    res.json({ success: true, message: `Support ticket #${ticket.id} submitted!`, ticket });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
});

app.get('/api/tickets', requireCustomerAuth, async (req, res) => {
  try {
    const tickets = await db.getTickets({ userId: req.user.id, limit: 50 });
    res.json({ success: true, tickets });
  } catch (e) {
    console.error('[Tickets] Error:', e);
    res.status(500).json({ success: false, error: publicErrorMessage(e) });
  }
});

// Shared Order Execution Helper (Used by Storefront Checkout & Partner /api/v1/orders)
async function executeCustomerOrder({
  user,
  gameId,
  packId,
  playerId,
  zoneId,
  ign,
  charname,
  couponCode,
  externalRef = null,
  viaApi = false,
  apiKeyId = null,
  webhookUrl = null,
  webhookSecret = null
}) {
  const settings = await db.getAllSettings();
  if (settings.maintenance_mode && settings.maintenance_mode.active) {
    return {
      httpStatus: 503,
      body: {
        success: false,
        error: settings.maintenance_mode.message || 'Storefront is currently undergoing scheduled maintenance. Please check back shortly.'
      }
    };
  }

  if (externalRef) {
    const existingByRef = await db.getOrderByExternalRef(user.id, externalRef);
    if (existingByRef) {
      const latestUser = await db.getUser(user.id);
      return {
        httpStatus: 200,
        body: {
          success: true,
          idempotent: true,
          message: 'Existing order returned for reference.',
          order: sanitizeOrderForCustomer(existingByRef),
          walletBalance: latestUser ? latestUser.walletBalance : user.walletBalance
        }
      };
    }
  }

  const game = await db.getGame(gameId);
  if (!game || game.isActive === false) {
    return { httpStatus: 404, body: { success: false, error: 'Selected game is unavailable' } };
  }

  const pack = (game.packages || []).find(p => p.id === packId || String(p.denom || '') === String(packId || ''));
  if (!pack) {
    return { httpStatus: 404, body: { success: false, error: 'Selected package invalid' } };
  }

  const isVoucher = Boolean(game.isVoucher);
  const schema = Array.isArray(game.inputSchema) ? game.inputSchema : [];
  const userField = schema.find(f => f.key === 'userid');
  const serverField = schema.find(f => f.key === 'serverid');
  const charField = schema.find(f => f.key === 'charname');
  const needsUser = !isVoucher && (schema.length === 0 || Boolean(userField && userField.required !== false));
  const needsZone = !isVoucher && Boolean(serverField ? serverField.required !== false : game.requiresZone);
  const needsChar = !isVoucher && Boolean(charField ? charField.required !== false : game.requiresCharname);

  const effectivePlayerId = (playerId && String(playerId).trim())
    ? String(playerId).trim()
    : (isVoucher ? (user.email || user.username || user.id || 'VOUCHER') : '');
  const effectiveZoneId = zoneId ? String(zoneId).trim() : '';

  if (needsUser && effectivePlayerId.length < 2) {
    return { httpStatus: 400, body: { success: false, error: `${userField ? userField.label : 'Player ID'} is required` } };
  }
  if (needsZone && !effectiveZoneId) {
    return { httpStatus: 400, body: { success: false, error: `${serverField ? serverField.label : 'Server / Zone ID'} is required` } };
  }
  if (needsChar && (!charname || !String(charname).trim())) {
    return { httpStatus: 400, body: { success: false, error: `${charField ? charField.label : 'Character Name'} is required` } };
  }

  const isReseller = String(user?.role || '').toLowerCase() === 'reseller';
  const unitPrice = (isReseller && pack.resellerPrice !== undefined && pack.resellerPrice !== null && Number(pack.resellerPrice) > 0)
    ? Number(pack.resellerPrice)
    : Number(pack.price);
  const baseAmount = parseFloat(unitPrice.toFixed(2));
  let finalAmount = baseAmount;
  let appliedCoupon = null;

  if (couponCode && String(couponCode).trim()) {
    const couponResult = await db.validateCoupon(couponCode, baseAmount);
    if (!couponResult.valid) {
      return { httpStatus: 400, body: { success: false, error: couponResult.error } };
    }
    appliedCoupon = couponResult;
    finalAmount = couponResult.finalAmount;
  }

  const deductedUser = await db.atomicDeductBalance(user.id, finalAmount);
  if (!deductedUser) {
    const latestUser = await db.getUser(user.id);
    const bal = latestUser ? Number(latestUser.walletBalance).toFixed(2) : '0.00';
    return {
      httpStatus: 400,
      body: {
        success: false,
        error: `Insufficient wallet balance! Current balance is ${bal} USDT, order requires ${finalAmount.toFixed(2)} USDT.`
      }
    };
  }

  const walletTxId = `TX-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
  await db.insertTransaction({
    id: walletTxId,
    userId: user.id,
    type: 'Debit',
    title: `${game.name} Top-Up (${pack.name})${viaApi ? ' [API]' : ''}${appliedCoupon ? ` [Coupon: ${appliedCoupon.code}]` : ''}`,
    amount: finalAmount,
    currency: 'USDT',
    status: 'Completed'
  });

  if (appliedCoupon) {
    await db.incrementCouponUsage(appliedCoupon.code);
  }

  const newOrderId = generate1TopupZoneOrderId();
  const reference = newOrderId;
  const provider = String(game.apiProvider || 'topix').trim().toLowerCase();
  const topixGameCode = game.topixGameCode || (provider === 'smileone' ? game.id : (TOPIX_GAME_MAP[game.id] || game.id));
  const denom = pack.denom || String(pack.amount);

  let topixOrderId = null;
  let orderStatus = 'Processing';
  let topixStatus = 'pending';
  let apiLatency = '0.9s';
  let dispatchErrorMsg = null;

  if (provider === 'smileone') {
    if (smileOne.isConfigured()) {
      try {
        const startTime = Date.now();
        const smileRegion = smileOne.normalizeRegion(game.smileRegion) || 'br';
        console.log(`[Wholesale Gateway] Submitting order ref: ${reference}, product: ${topixGameCode} (${smileRegion}), productid: ${denom}...`);
        const smileRes = await smileOne.createOrder({
          product: topixGameCode,
          productid: denom,
          userid: isVoucher ? '' : effectivePlayerId,
          zoneid: (!isVoucher && effectiveZoneId) ? effectiveZoneId : '',
          region: smileRegion
        });

        apiLatency = `${((Date.now() - startTime) / 1000).toFixed(1)}s`;
        await db.logTopixEvent('smileone_createorder', { reference, product: topixGameCode, productid: denom, userid: playerId }, smileRes);

        if (smileRes && smileRes.ok && smileRes.orderId) {
          topixOrderId = smileRes.orderId;
          orderStatus = 'Completed';
          topixStatus = 'successful';
        } else {
          const rawErr = String((smileRes && smileRes.message) || '').trim();
          dispatchErrorMsg = (rawErr && !/smile|uid|sign/i.test(rawErr))
            ? rawErr
            : 'Automated fulfillment gateway rejected dispatch.';
        }
      } catch (dispatchErr) {
        console.error('[Wholesale Gateway] Exception:', dispatchErr.message);
        dispatchErrorMsg = 'Automated fulfillment gateway unreachable.';
      }
    } else if (process.env.ALLOW_DEMO_MODE === 'true' && !IS_PRODUCTION) {
      topixOrderId = `DEMO${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
      orderStatus = 'Completed';
      topixStatus = 'successful';
    } else {
      dispatchErrorMsg = 'Top-up fulfillment gateway is not configured on this server.';
    }
  } else if (TOPIX_CONFIG.apiKey) {
    try {
      const startTime = Date.now();
      console.log(`[Wholesale Gateway] Submitting order ref: ${reference}, game: ${topixGameCode}, denom: ${denom}...`);
      const topixRes = await topix.submitOrder({
        game: topixGameCode,
        userid: isVoucher ? undefined : effectivePlayerId,
        serverid: (!isVoucher && effectiveZoneId) ? effectiveZoneId : undefined,
        charname: charname || ign || undefined,
        denom: denom,
        reference: reference
      });

      apiLatency = `${((Date.now() - startTime) / 1000).toFixed(1)}s`;
      await db.logTopixEvent('submit_order', { reference, game: topixGameCode, denom, userid: playerId }, topixRes);

      if (topixRes && topixRes.status === 'success') {
        topixOrderId = topixRes.order_id;
        orderStatus = 'Processing';
        topixStatus = 'pending';
      } else {
        dispatchErrorMsg = (topixRes && topixRes.message) ? topixRes.message : 'Automated fulfillment gateway rejected dispatch.';
      }
    } catch (dispatchErr) {
      console.error('[Wholesale Gateway] Exception:', dispatchErr.message);
      dispatchErrorMsg = 'Automated fulfillment gateway unreachable.';
    }
  } else if (process.env.ALLOW_DEMO_MODE === 'true' && !IS_PRODUCTION) {
    topixOrderId = `DEMO${Math.random().toString(36).substring(2, 9).toUpperCase()}`;
    orderStatus = 'Completed';
    topixStatus = 'successful';
  } else {
    dispatchErrorMsg = 'Top-up fulfillment gateway is not configured on this server.';
  }

  const cleanWebhookUrl = isSafeWebhookUrl(webhookUrl) ? String(webhookUrl).trim() : null;

  if (dispatchErrorMsg) {
    const refundedUser = await db.atomicCreditBalance(user.id, finalAmount);
    await db.insertTransaction({
      userId: user.id,
      type: 'Credit',
      title: `Auto Refund: Failed Order ${newOrderId}`,
      amount: finalAmount,
      currency: 'USDT',
      status: 'Completed'
    });

    const failedOrder = await db.insertOrder({
      orderId: newOrderId,
      reference,
      topixOrderId: null,
      userId: user.id,
      gameId: game.id,
      gameName: game.name,
      packageTitle: pack.name,
      amount: finalAmount,
      currency: 'USDT',
      playerId: effectivePlayerId,
      zoneId: effectiveZoneId || null,
      ign: ign || (isVoucher ? 'Digital Voucher' : 'In-Game User'),
      paymentMethod: viaApi ? '1Topupzone API Wallet' : '1Topupzone USDT Wallet',
      status: 'Failed',
      topixStatus: 'error',
      apiLatency,
      refunded: true,
      externalRef: externalRef || null,
      viaApi: Boolean(viaApi),
      apiKeyId: apiKeyId || null,
      webhookUrl: cleanWebhookUrl,
      webhookSecret: webhookSecret || null,
      deliverySteps: [
        { step: 'Order Created & Wallet Debited', status: 'done', timestamp: new Date().toLocaleTimeString() },
        { step: `Fulfillment Failed & Refunded Automatically: ${dispatchErrorMsg}`, status: 'failed', timestamp: new Date().toLocaleTimeString() }
      ]
    });

    if (failedOrder && failedOrder.webhookUrl) {
      dispatchOrderWebhook(failedOrder, 'order.failed').catch(() => {});
    }

    return {
      httpStatus: 400,
      body: {
        success: false,
        orderId: newOrderId,
        reference: externalRef || newOrderId,
        refunded: true,
        refundAmount: finalAmount,
        error: `${dispatchErrorMsg} Your ${finalAmount.toFixed(2)} USDT has been automatically refunded to your wallet.`,
        walletBalance: refundedUser ? refundedUser.walletBalance : deductedUser.walletBalance
      }
    };
  }

  const orderRecord = {
    orderId: newOrderId,
    reference: reference,
    topixOrderId: topixOrderId,
    userId: user.id,
    gameId: game.id,
    gameName: game.name,
    packageTitle: pack.name,
    amount: finalAmount,
    currency: 'USDT',
    playerId: effectivePlayerId,
    zoneId: effectiveZoneId || null,
    ign: ign || (isVoucher ? 'Digital Voucher' : 'In-Game User'),
    paymentMethod: viaApi ? '1Topupzone API Wallet' : '1Topupzone USDT Wallet',
    status: orderStatus,
    topixStatus: topixStatus,
    apiLatency: apiLatency,
    txHash: walletTxId,
    refunded: false,
    externalRef: externalRef || null,
    viaApi: Boolean(viaApi),
    apiKeyId: apiKeyId || null,
    webhookUrl: cleanWebhookUrl,
    webhookSecret: webhookSecret || null,
    deliverySteps: [
      { step: 'Order Created & Payment Secured from USDT Wallet', status: 'done', timestamp: new Date().toLocaleTimeString() },
      { step: `Player ID Verified (${ign || 'In-Game User'})`, status: 'done', timestamp: new Date().toLocaleTimeString() },
      { step: '1Topupzone Direct Gateway Handshake & Dispatch', status: 'done', timestamp: new Date().toLocaleTimeString() },
      { step: orderStatus === 'Completed' ? `Credited ${pack.name} to Account` : 'Processing via 1Topupzone High-Speed Gateway', status: 'done', timestamp: new Date().toLocaleTimeString() }
    ]
  };

  await db.insertOrder(orderRecord);
  if (orderRecord.webhookUrl && orderStatus === 'Completed') {
    dispatchOrderWebhook(orderRecord, 'order.completed').catch(() => {});
  }
  const updatedUser = await db.getUser(user.id);

  return {
    httpStatus: 200,
    body: {
      success: true,
      message: orderStatus === 'Completed' ? 'Top-up successfully automated and delivered!' : 'Order submitted and processing for instant delivery!',
      order: sanitizeOrderForCustomer(orderRecord),
      walletBalance: updatedUser ? updatedUser.walletBalance : deductedUser.walletBalance
    }
  };
}

async function refreshOrderStatusIfPending(order) {
  if (!order) return null;
  if (TOPIX_CONFIG.apiKey && order.topixOrderId && order.status === 'Processing') {
    try {
      const trackRes = await topix.trackOrder(order.topixOrderId);
      if (trackRes && trackRes.order_status) {
        const steps = order.deliverySteps ? [...order.deliverySteps] : [];
        let newStatus = order.status;

        if (trackRes.order_status === 'successful') {
          newStatus = 'Completed';
          steps.push({ step: 'Publisher Delivery Verified', status: 'done', timestamp: new Date().toLocaleTimeString() });
        } else if (trackRes.order_status === 'error' || trackRes.order_status === 'cancelled') {
          newStatus = trackRes.order_status === 'cancelled' ? 'Cancelled' : 'Failed';
          steps.push({ step: `Gateway Status: ${trackRes.order_status}`, status: 'failed', timestamp: new Date().toLocaleTimeString() });

          if (!order.refunded && order.userId) {
            await db.updateOrder(order.orderId, { refunded: true });
            const refundedUser = await db.atomicCreditBalance(order.userId, order.amount);
            if (refundedUser) {
              await db.insertTransaction({
                userId: refundedUser.id,
                type: 'Credit',
                title: `Auto Refund: ${order.gameName} (${order.packageTitle})`,
                amount: order.amount,
                currency: 'USDT',
                status: 'Completed'
              });
            }
          }
        }

        const updated = await db.updateOrder(order.orderId, {
          status: newStatus,
          topixStatus: trackRes.order_status,
          voucher: trackRes.voucher || order.voucher,
          sn: trackRes.sn || order.sn,
          deliverySteps: steps
        });
        if (updated && updated.webhookUrl && newStatus !== order.status) {
          dispatchOrderWebhook(updated).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('[Topix track_order] Error polling status:', e.message);
    }
  }
  return db.getOrder(order.orderId);
}

// 4. Create Top-Up Order API (Authenticated, Atomic Balance Deduction, Server-Side Coupon & Strict Gateway Handling)
app.post('/api/orders/create', requireCustomerAuth, checkoutLimiter, async (req, res) => {
  try {
    const result = await executeCustomerOrder({
      user: req.user,
      gameId: req.body.gameId,
      packId: req.body.packId || req.body.packageId,
      playerId: req.body.playerId,
      zoneId: req.body.zoneId,
      ign: req.body.ign,
      charname: req.body.charname,
      couponCode: req.body.couponCode
    });
    res.status(result.httpStatus).json(result.body);
  } catch (err) {
    console.error('[Order Create] Error:', err);
    res.status(500).json({ success: false, error: 'Order processing error' });
  }
});

// 5. Track Order API (/api/orders/:orderId) — masks sensitive player/voucher fields for non-owners
app.get('/api/orders/:orderId', orderTrackLimiter, async (req, res) => {
  const queryId = String(req.params.orderId || '').trim();
  const order = await db.getOrder(queryId);

  if (!order) {
    return res.status(404).json({ success: false, error: 'Order not found. Please verify your Order ID.' });
  }

  const latest = await refreshOrderStatusIfPending(order);
  const safeOrder = sanitizeOrderForCustomer(latest);
  const auth = await getCustomerFromRequest(req).catch(() => null);
  const isOwnerOrAdmin = Boolean(
    auth && ((latest.userId && auth.user.id === latest.userId) || isAuthorizedAdminEmail(auth.user.email))
  );

  if (!isOwnerOrAdmin && safeOrder) {
    const pid = String(safeOrder.playerId || '');
    safeOrder.playerId = pid.length > 4 ? `${pid.slice(0, 3)}***${pid.slice(-1)}` : '****';
    if (safeOrder.zoneId) safeOrder.zoneId = '***';
    if (safeOrder.ign) {
      const ignStr = String(safeOrder.ign);
      safeOrder.ign = ignStr.length > 2 ? `${ignStr.slice(0, 2)}***` : '***';
    }
    delete safeOrder.voucher;
    delete safeOrder.sn;
  }

  res.json({ success: true, order: safeOrder });
});

// 6. Get Logged-In Customer Orders
app.get('/api/orders', requireCustomerAuth, async (req, res) => {
  const result = await db.getOrders({ userId: req.user.id, limit: 50 });
  res.json({
    success: true,
    total: result.total,
    orders: (result.orders || []).map(o => sanitizeOrderForCustomer(o))
  });
});

// 7. Customer Wallet Balance, Inbuilt Crypto Gateway Info & Ledger API
app.get('/api/wallet', requireCustomerAuth, async (req, res) => {
  const [user, userTransactions, settings, recentDeposits, activeIntent] = await Promise.all([
    db.getUser(req.user.id),
    db.getTransactions(req.user.id, 50),
    db.getAllSettings(),
    db.getDepositRequests({ userId: req.user.id, limit: 20 }),
    db.getLatestUserActiveIntent(req.user.id)
  ]);

  const networks = getConfiguredCryptoNetworks(settings);
  const cgCfg = settings.crypto_gateway_config || {};
  const cryptoEnabled = Boolean(cgCfg.enabled) && networks.length > 0;

  res.json({
    success: true,
    wallet: {
      userId: user.id,
      username: user.username,
      balance: user.walletBalance,
      currency: user.currency,
      transactions: userTransactions,
      support: settings.support_contacts || {},
      manualTopup: settings.manual_topup_config || {
        enabled: true,
        instructions: 'Send your Account ID & Username to the Admin via WhatsApp, Telegram, Discord, or Support Ticket to add funds manually.'
      },
      cryptoGateway: {
        enabled: cryptoEnabled,
        networkOnly: 'BEP20',
        autoCreditVerified: cgCfg.autoCreditVerified !== false,
        minDepositUSDT: Number(cgCfg.minDepositUSDT || 1),
        maxAutoCreditUSDT: Number(cgCfg.maxAutoCreditUSDT || 2500),
        intentTtlMinutes: Number(cgCfg.intentTtlMinutes || 15),
        networks,
        activeIntent: activeIntent
          ? {
              id: activeIntent.id,
              networkKey: activeIntent.networkKey,
              networkLabel: activeIntent.networkLabel,
              recipientAddress: activeIntent.recipientAddress,
              requestedAmount: activeIntent.requestedAmount,
              exactAmount: activeIntent.exactAmount,
              status: activeIntent.status,
              confirmations: Number(activeIntent.confirmations || 0),
              confirmationsRequired: Number(activeIntent.requiredConfirmations || 15),
              matchedTxHash: activeIntent.matchedTxHash || '',
              depositId: activeIntent.depositId || '',
              expiresAt: activeIntent.expiresAt,
              createdAt: activeIntent.createdAt
            }
          : null,
        recentDeposits
      }
    }
  });
});

// ==================== AUTOMATIC BEP20 MICRO-DECIMAL SCANNER ENGINE ====================
let bep20ScanInFlight = null;
let lastBep20ScanAt = 0;

async function scanBep20DepositsOnce({ force = false } = {}) {
  if (bep20ScanInFlight) return bep20ScanInFlight;
  const nowMs = Date.now();
  if (!force && nowMs - lastBep20ScanAt < 2500) return { skipped: true };

  bep20ScanInFlight = (async () => {
    lastBep20ScanAt = Date.now();
    const activeIntents = await db.getActiveBep20Intents();
    if (!activeIntents || activeIntents.length === 0) return { scanned: 0 };

    const settings = await db.getAllSettings();
    const cgCfg = settings.crypto_gateway_config || {};
    if (!cgCfg.enabled) return { scanned: 0 };

    const autoCreditEnabled = cgCfg.autoCreditVerified !== false;
    const maxAutoCredit = Number(cgCfg.maxAutoCreditUSDT || 2500);
    const cfg = cryptoVerifier.NETWORK_CONFIGS.BEP20;

    // Group active intents by merchant BEP20 recipient address
    const byRecipient = new Map();
    for (const intent of activeIntents) {
      const addr = String(intent.recipientAddress || '').trim();
      if (!addr) continue;
      if (!byRecipient.has(addr)) byRecipient.set(addr, []);
      byRecipient.get(addr).push(intent);
    }

    const existingDeposits = await db.getDepositRequests({ status: 'all', limit: 250 });
    const claimedTxHashes = new Set((existingDeposits || []).map(d => String(d.txHash || '').toLowerCase()));

    for (const [recipientAddress, intents] of byRecipient.entries()) {
      const validStartBlocks = intents.map(i => Number(i.startBlock || 0)).filter(n => n > 0);
      const minStartBlock = validStartBlocks.length > 0 ? Math.min(...validStartBlocks) : 0;

      let scanRes;
      try {
        scanRes = await cryptoVerifier.scanIncomingBep20Transfers({
          expectedRecipient: recipientAddress,
          fromBlock: minStartBlock
        });
      } catch (err) {
        console.warn('[BEP20 Scanner] RPC scan warning:', err.message);
        continue;
      }

      const transfers = (scanRes?.transfers || []).slice().sort((a, b) => a.blockNumber - b.blockNumber);
      if (transfers.length === 0) continue;

      // 1. Progress Confirming intents already tied to a txHash (Dual-RPC quorum required before credit)
      for (const intent of intents) {
        if (intent.status !== 'Confirming' || !intent.matchedTxHash) continue;
        let matched = transfers.find(t => t.txHash === String(intent.matchedTxHash).toLowerCase());
        if (!matched) {
          // Direct TX receipt lookup fallback so Confirming TXs never stall even after long ranges
          const direct = await cryptoVerifier
            .verifyCryptoDepositOnChain({
              network: 'BEP20',
              txHash: intent.matchedTxHash,
              expectedRecipient: intent.recipientAddress,
              intentCreatedAtMs: new Date(intent.createdAt).getTime()
            })
            .catch(() => null);
          if (direct && direct.verdict === 'VERIFIED_CONFIRMED') {
            matched = {
              txHash: direct.txHash,
              blockNumber: direct.blockNumber,
              confirmations: direct.confirmations,
              blockTimestampMs: direct.blockTimestamp,
              amount4: direct.receivedAmount,
              senderAddress: direct.senderAddress || '',
              primaryRpcUrl: ''
            };
          } else if (direct && direct.verdict === 'PENDING_CONFIRMATIONS') {
            matched = {
              txHash: direct.txHash,
              blockNumber: direct.blockNumber,
              confirmations: direct.confirmations,
              blockTimestampMs: direct.blockTimestamp,
              amount4: direct.receivedAmount,
              senderAddress: direct.senderAddress || '',
              primaryRpcUrl: ''
            };
          }
        }
        if (!matched) continue;

        if (matched.confirmations >= cfg.minConfirmations && Math.abs(matched.amount4 - Number(intent.exactAmount)) < 0.00005) {
          const quorum = await cryptoVerifier.verifyBep20ReceiptQuorum({
            txHash: matched.txHash,
            expectedRecipient: intent.recipientAddress,
            expectedAmount4: matched.amount4,
            expectedBlockNumber: matched.blockNumber,
            excludeRpcUrl: matched.primaryRpcUrl || ''
          });

          if (!quorum.consensus) {
            if (quorum.rejected && intent.depositId) {
              await db.rejectDepositRequest(intent.depositId, `Dual-RPC security check failed: ${quorum.reason}`);
              await db.updateDepositIntentState(intent.id, { status: 'Expired' });
            } else if (intent.depositId) {
              await db.updateDepositVerificationState(intent.depositId, {
                status: 'Confirming',
                confirmations: Math.min(matched.confirmations, quorum.confirmations ?? matched.confirmations),
                requiredConfirmations: cfg.minConfirmations,
                verificationDetails: quorum.reason || 'Awaiting second independent BSC RPC verification.'
              });
            }
            continue;
          }

          if (intent.depositId) {
            if (autoCreditEnabled && matched.amount4 <= maxAutoCredit) {
              await db.approveDepositRequest(
                intent.depositId,
                `Dual-RPC verified via BSC BEP20 (${quorum.confirmations} confirmations)`,
                {
                  autoCredited: true,
                  verifiedMeta: {
                    amount: matched.amount4,
                    confirmations: quorum.confirmations,
                    verificationStatus: 'Verified',
                    verificationDetails: `Dual-RPC consensus verified (${quorum.confirmations} confirmations)`,
                    blockNumber: matched.blockNumber,
                    senderAddress: matched.senderAddress
                  }
                }
              );
              await db.updateDepositIntentState(intent.id, {
                status: 'Completed',
                confirmations: quorum.confirmations,
                senderAddress: matched.senderAddress
              });
            } else {
              await db.updateDepositVerificationState(intent.depositId, {
                status: 'Pending',
                confirmations: quorum.confirmations,
                requiredConfirmations: cfg.minConfirmations,
                verificationStatus: 'Verified',
                verificationDetails: `Dual-RPC verified (${matched.amount4.toFixed(4)} USDT); awaiting Admin sign-off (above $${maxAutoCredit}).`
              });
              await db.updateDepositIntentState(intent.id, {
                status: 'Submitted',
                confirmations: quorum.confirmations,
                senderAddress: matched.senderAddress
              });
            }
          }
        } else {
          if (intent.depositId) {
            await db.updateDepositVerificationState(intent.depositId, {
              status: 'Confirming',
              confirmations: matched.confirmations,
              requiredConfirmations: cfg.minConfirmations,
              verificationDetails: `Waiting for BNB Smart Chain finality (${matched.confirmations}/${cfg.minConfirmations} confirmations).`
            });
          }
          await db.updateDepositIntentState(intent.id, {
            confirmations: matched.confirmations
          });
        }
      }

      // 2. Match Active intents strictly: fail-closed timestamp + post-intent block + exact micro-decimal + Dual-RPC quorum
      for (const intent of intents) {
        if (intent.status !== 'Active') continue;
        const intentCreatedMs = new Date(intent.createdAt).getTime();
        const intentExpiresMs = new Date(intent.expiresAt).getTime() + 180_000;
        const intentStartBlock = Number(intent.startBlock || 0);
        const targetAmt = Number(intent.exactAmount);

        const matchTx = transfers.find(tx => {
          if (claimedTxHashes.has(tx.txHash)) return false;
          if (Math.abs(tx.amount4 - targetAmt) >= 0.00005) return false;
          if (!tx.blockTimestampMs || tx.blockTimestampMs <= 0) return false; // Fail-closed on missing timestamp
          if (intentStartBlock > 0 && tx.blockNumber <= intentStartBlock) return false; // Strictly mined after session start
          if (tx.blockTimestampMs < intentCreatedMs - 5_000) return false; // Max 5s clock tolerance
          if (tx.blockTimestampMs > intentExpiresMs) return false;
          return true;
        });

        if (!matchTx) continue;
        claimedTxHashes.add(matchTx.txHash);

        const user = await db.getUser(intent.userId);
        let reachedFinality = matchTx.confirmations >= cfg.minConfirmations;
        let quorumConfirmations = matchTx.confirmations;
        let quorumNote = '';

        if (reachedFinality) {
          const quorum = await cryptoVerifier.verifyBep20ReceiptQuorum({
            txHash: matchTx.txHash,
            expectedRecipient: intent.recipientAddress,
            expectedAmount4: matchTx.amount4,
            expectedBlockNumber: matchTx.blockNumber,
            excludeRpcUrl: matchTx.primaryRpcUrl || ''
          });
          if (quorum.rejected) {
            await db.logAuditEvent({
              action: 'DEPOSIT_SECURITY_REJECTED',
              category: 'Security',
              actor: user?.username || intent.userId,
              details: `Dual-RPC rejected suspicious BEP20 transfer (${matchTx.txHash}): ${quorum.reason}`,
              metadata: { intentId: intent.id, txHash: matchTx.txHash }
            });
            continue;
          }
          if (!quorum.consensus) {
            reachedFinality = false;
            quorumConfirmations = quorum.confirmations ?? matchTx.confirmations;
            quorumNote = quorum.reason || 'Awaiting second independent BSC RPC confirmation.';
          } else {
            quorumConfirmations = quorum.confirmations;
            quorumNote = `Dual-RPC consensus verified on BNB Smart Chain (${quorumConfirmations} confirmations)`;
          }
        }

        const shouldAutoCredit = reachedFinality && autoCreditEnabled && matchTx.amount4 <= maxAutoCredit;

        try {
          const depRes = await db.createDepositRequest({
            userId: intent.userId,
            username: user?.username || '',
            intentId: intent.id,
            amount: matchTx.amount4,
            expectedAmount: targetAmt,
            network: cfg.label,
            networkKey: cfg.key,
            recipientAddress: intent.recipientAddress,
            txHash: matchTx.txHash,
            senderAddress: matchTx.senderAddress || '',
            explorerUrl: matchTx.explorerUrl,
            confirmations: quorumConfirmations,
            requiredConfirmations: cfg.minConfirmations,
            blockNumber: matchTx.blockNumber,
            blockTimestamp: matchTx.blockTimestampMs || null,
            verificationStatus: reachedFinality ? 'Verified' : 'Confirming',
            verificationDetails: reachedFinality
              ? quorumNote
              : quorumNote || `Payment detected on BNB Smart Chain (${quorumConfirmations}/${cfg.minConfirmations} confirmations)`,
            initialStatus: shouldAutoCredit ? 'Approved' : reachedFinality ? 'Pending' : 'Confirming',
            autoCredit: shouldAutoCredit,
            adminNote: shouldAutoCredit
              ? `Dual-RPC auto-credited after ${quorumConfirmations} BEP20 confirmations`
              : reachedFinality
              ? `Dual-RPC verified (${matchTx.amount4.toFixed(4)} USDT); exceeds $${maxAutoCredit} auto-credit limit`
              : ''
          });

          await db.updateDepositIntentState(intent.id, {
            status: shouldAutoCredit ? 'Completed' : reachedFinality ? 'Submitted' : 'Confirming',
            matchedTxHash: matchTx.txHash,
            confirmations: quorumConfirmations,
            requiredConfirmations: cfg.minConfirmations,
            depositId: depRes?.deposit?.id || '',
            senderAddress: matchTx.senderAddress || ''
          });
        } catch (dupErr) {
          // Unique txHash race lock prevented any duplicate claim
          console.warn('[BEP20 Scanner] Duplicate claim skipped safely:', dupErr.message);
        }
      }
    }

    return { scanned: activeIntents.length };
  })().finally(() => {
    bep20ScanInFlight = null;
  });

  return bep20ScanInFlight;
}

// 8A. Start 15-Minute BEP20 Deposit Session With Unique Micro-Decimal Amount (Strict Block Anchor & Rate Limit)
app.post('/api/wallet/deposit-intent', requireCustomerAuth, cryptoIntentCreateLimiter, async (req, res) => {
  try {
    const { amount } = req.body || {};
    const settings = await db.getAllSettings();
    const cgCfg = settings.crypto_gateway_config || {};
    const networks = getConfiguredCryptoNetworks(settings);

    if (!cgCfg.enabled || networks.length === 0) {
      return res.status(403).json({
        success: false,
        error: 'USDT (BEP20) crypto payment gateway is currently disabled by Administrator.'
      });
    }

    const chosenNet = networks[0]; // Strictly BEP20
    const minDep = Number(cgCfg.minDepositUSDT || 1);
    const numAmt = parseFloat(Number(amount).toFixed(2));
    if (isNaN(numAmt) || numAmt < minDep || numAmt > 50000) {
      return res.status(400).json({
        success: false,
        error: `Deposit amount must be between ${minDep} and 50,000 USDT.`
      });
    }

    let currentBlock = 0;
    try {
      currentBlock = await cryptoVerifier.getLatestBep20BlockNumber();
    } catch {
      currentBlock = 0;
    }
    if (!currentBlock || currentBlock <= 0) {
      return res.status(503).json({
        success: false,
        error: 'BNB Smart Chain RPC node is temporarily unreachable. Please try again in a few seconds.'
      });
    }

    const intent = await db.createDepositIntent({
      userId: req.user.id,
      networkKey: chosenNet.key,
      networkLabel: chosenNet.label,
      recipientAddress: chosenNet.address,
      requestedAmount: numAmt,
      startBlock: currentBlock,
      senderAddress: '',
      ttlMinutes: 15
    });

    res.json({
      success: true,
      intent: {
        id: intent.id,
        networkKey: intent.networkKey,
        networkLabel: intent.networkLabel,
        recipientAddress: intent.recipientAddress,
        requestedAmount: intent.requestedAmount,
        exactAmount: intent.exactAmount,
        confirmations: 0,
        confirmationsRequired: chosenNet.confirmationsRequired,
        status: intent.status,
        expiresAt: intent.expiresAt,
        createdAt: intent.createdAt
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message || 'Could not start deposit session' });
  }
});

// 8A-2. Live Auto-Scan Status Endpoint Polled by Customer Wallet Screen (Cooldown Protected)
app.get('/api/wallet/deposit-intent/:id/status', requireCustomerAuth, cryptoStatusLimiter, async (req, res) => {
  try {
    const initialIntent = await db.getDepositIntent(req.params.id, req.user.id);
    if (!initialIntent) {
      return res.status(404).json({ success: false, error: 'Deposit session not found.' });
    }

    if (initialIntent.status === 'Active' || initialIntent.status === 'Confirming') {
      let allowForce = false;
      if (req.query.force === '1') {
        const lastManual = lastManualBep20CheckByUser.get(req.user.id) || 0;
        if (Date.now() - lastManual >= 10_000) {
          allowForce = true;
          lastManualBep20CheckByUser.set(req.user.id, Date.now());
        }
      }
      await scanBep20DepositsOnce({ force: allowForce }).catch(() => {});
    }

    const latestIntent = await db.getDepositIntent(req.params.id, req.user.id);
    const user = await db.getUser(req.user.id);

    res.json({
      success: true,
      intent: {
        id: latestIntent.id,
        networkKey: latestIntent.networkKey,
        networkLabel: latestIntent.networkLabel,
        recipientAddress: latestIntent.recipientAddress,
        requestedAmount: latestIntent.requestedAmount,
        exactAmount: latestIntent.exactAmount,
        status: latestIntent.status,
        confirmations: Number(latestIntent.confirmations || 0),
        confirmationsRequired: Number(latestIntent.requiredConfirmations || 15),
        matchedTxHash: latestIntent.matchedTxHash || '',
        depositId: latestIntent.depositId || '',
        expiresAt: latestIntent.expiresAt,
        createdAt: latestIntent.createdAt
      },
      newBalance: user?.walletBalance
    });
  } catch (err) {
    console.error('[Wallet Intent Status] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

app.post('/api/wallet/deposit-intent/:id/cancel', requireCustomerAuth, async (req, res) => {
  try {
    const intent = await db.getDepositIntent(req.params.id, req.user.id);
    if (!intent) return res.status(404).json({ success: false, error: 'Deposit session not found.' });
    if (intent.status === 'Active') {
      await db.updateDepositIntentState(intent.id, { status: 'Expired' });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('[Wallet Intent Cancel] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

// 8B. Legacy Direct TxHash Submission Permanently Disabled (Prevents Cross-Account Payment Hijacking)
app.post('/api/wallet/deposit-request', requireCustomerAuth, cryptoDepositLimiter, (req, res) => {
  return res.status(410).json({
    success: false,
    error: 'Direct TxHash submission is disabled for security. Start a BEP20 payment session and your exact transfer will be credited automatically.'
  });
});

// 8C. Poll Confirmations & Dual-RPC Quorum Auto-Credit Once Finality Reached
app.post('/api/wallet/deposits/:id/check', requireCustomerAuth, cryptoDepositLimiter, async (req, res) => {
  try {
    const dep = await db.getDepositById(req.params.id);
    if (!dep || dep.userId !== req.user.id || !dep.intentId) {
      return res.status(404).json({ success: false, error: 'Deposit record not found' });
    }
    if (dep.status === 'Approved') {
      const user = await db.getUser(req.user.id);
      return res.json({ success: true, status: 'Approved', newBalance: user?.walletBalance, deposit: dep });
    }
    if (dep.status === 'Rejected') {
      return res.status(400).json({ success: false, error: dep.adminNote || 'Deposit was rejected' });
    }

    const settings = await db.getAllSettings();
    const cgCfg = settings.crypto_gateway_config || {};
    const netKey = 'BEP20';
    const cfg = cryptoVerifier.NETWORK_CONFIGS.BEP20;
    const expectedRecipient = dep.recipientAddress || settings.deposit_addresses?.bep20 || '';
    const intent = await db.getDepositIntent(dep.intentId, req.user.id);
    if (!intent) {
      return res.status(400).json({ success: false, error: 'Linked deposit session not found.' });
    }

    const verification = await cryptoVerifier.verifyCryptoDepositOnChain({
      network: netKey,
      txHash: dep.txHash,
      expectedRecipient,
      intentCreatedAtMs: new Date(intent.createdAt).getTime()
    });

    if (verification.verdict === 'VERIFIED_CONFIRMED') {
      const receivedAmt = Number(verification.receivedAmount || 0);
      if (Math.abs(receivedAmt - Number(intent.exactAmount)) >= 0.00005) {
        return res.status(400).json({ success: false, error: 'On-chain amount does not match deposit session amount.' });
      }
      const quorum = await cryptoVerifier.verifyBep20ReceiptQuorum({
        txHash: dep.txHash,
        expectedRecipient,
        expectedAmount4: receivedAmt,
        expectedBlockNumber: verification.blockNumber
      });
      if (quorum.rejected) {
        return res.status(400).json({ success: false, error: quorum.reason });
      }
      if (!quorum.consensus) {
        const updated = await db.updateDepositVerificationState(dep.id, {
          status: 'Confirming',
          confirmations: quorum.confirmations ?? verification.confirmations,
          requiredConfirmations: cfg.minConfirmations,
          verificationStatus: 'Confirming',
          verificationDetails: quorum.reason
        });
        return res.json({ success: true, status: 'Confirming', message: quorum.reason, deposit: updated || dep });
      }

      const maxAuto = Number(cgCfg.maxAutoCreditUSDT || 2500);
      if (cgCfg.autoCreditVerified !== false && receivedAmt <= maxAuto) {
        const approved = await db.approveDepositRequest(
          dep.id,
          `Dual-RPC auto-credited after ${quorum.confirmations} BEP20 confirmations`,
          {
            autoCredited: true,
            verifiedMeta: {
              amount: receivedAmt,
              confirmations: quorum.confirmations,
              verificationStatus: 'Verified',
              verificationDetails: `Dual-RPC consensus verified (${quorum.confirmations} confirmations)`,
              blockNumber: verification.blockNumber,
              senderAddress: verification.senderAddress
            }
          }
        );
        await db.updateDepositIntentState(intent.id, {
          status: 'Completed',
          confirmations: quorum.confirmations
        });
        return res.json({
          success: true,
          status: 'Approved',
          autoCredited: true,
          newBalance: approved?.user?.walletBalance,
          message: `Confirmed on-chain! +${receivedAmt.toFixed(4)} USDT credited to your wallet.`,
          deposit: approved?.deposit || dep
        });
      }
      const updated = await db.updateDepositVerificationState(dep.id, {
        status: 'Pending',
        confirmations: quorum.confirmations,
        requiredConfirmations: cfg.minConfirmations,
        verificationStatus: 'Verified',
        verificationDetails: `Dual-RPC verified (${receivedAmt.toFixed(4)} USDT); awaiting Admin sign-off (above $${maxAuto} threshold).`
      });
      return res.json({
        success: true,
        status: 'Pending',
        message: 'Verified on-chain; awaiting Admin sign-off for high-value deposit.',
        deposit: updated || dep
      });
    }

    if (verification.verdict === 'PENDING_CONFIRMATIONS') {
      const updated = await db.updateDepositVerificationState(dep.id, {
        status: 'Confirming',
        confirmations: verification.confirmations,
        requiredConfirmations: cfg.minConfirmations,
        verificationStatus: 'Confirming',
        verificationDetails: verification.reason
      });
      return res.json({
        success: true,
        status: 'Confirming',
        message: verification.reason,
        deposit: updated || dep
      });
    }

    return res.status(400).json({ success: false, error: verification.reason });
  } catch (err) {
    console.error('[Wallet Deposit Check] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

// Legacy direct instant wallet topup endpoint disabled for production security
app.post('/api/wallet/topup', requireCustomerAuth, (req, res) => {
  return res.status(403).json({
    success: false,
    error: 'Self-serve wallet top-up is disabled. Please contact the Admin to add balance to your wallet manually.'
  });
});

// 9. Real-time Live Stats for Dashboard Widgets (Real Database Metrics Only)
app.get('/api/stats', async (req, res) => {
  const [stats, recent] = await Promise.all([
    db.getOverviewStats(),
    db.getOrders({ status: 'Completed', limit: 6 })
  ]);

  const liveFeed = (recent.orders || []).map(o => {
    const pid = String(o.playerId || '');
    const maskedId = pid.length > 4 ? `${pid.slice(0, 4)}***` : '***';
    return {
      game: o.gameName,
      pack: o.packageTitle,
      id: maskedId,
      time: o.apiLatency || '1.1s'
    };
  });

  res.json({
    success: true,
    stats: {
      activeOrders: stats.processingOrders || 0,
      totalOrdersToday: stats.totalOrders || 0,
      totalMonthlyVolume: `${Number(stats.totalVolumeUSDT || 0).toFixed(2)} USDT`,
      apiSuccessRate: stats.totalOrders > 0 ? `${Math.round(((stats.completedOrders || 0) / stats.totalOrders) * 100)}%` : '100%',
      averageDeliverySpeed: 'Instant',
      liveFeed
    }
  });
});

// ==================== TOPIX SPECIFIC ADMIN ENDPOINTS (PROTECTED) ====================

// Topix Integration Health & Status (Admin Only)
app.get('/api/topix/status', requireAdminAuth, (req, res) => {
  res.json({
    success: true,
    provider: 'Topix Reseller API',
    baseUrl: TOPIX_CONFIG.baseUrl,
    configured: Boolean(TOPIX_CONFIG.apiKey),
    domain: TOPIX_CONFIG.domain,
    prefix: TOPIX_CONFIG.prefix,
    hasWebhookSecret: Boolean(TOPIX_CONFIG.webhookSecret && !TOPIX_CONFIG.webhookSecret.includes('your_webhook_secret_here'))
  });
});

// Topix Reseller Balance Check (Admin Only)
app.get('/api/topix/balance', requireAdminAuth, async (req, res) => {
  if (!TOPIX_CONFIG.apiKey) {
    return res.status(400).json({ success: false, error: 'Topix API key not configured' });
  }

  try {
    const data = await topix.getBalance();
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Topix Games Catalog (Admin Only)
app.get('/api/topix/games', requireAdminAuth, async (req, res) => {
  if (!TOPIX_CONFIG.apiKey) {
    return res.json({ success: true, configured: false, games: TOPIX_GAME_MAP });
  }

  try {
    const data = await topix.getGamesData();
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Topix Game Input Fields (Admin Only)
app.get('/api/topix/fields/:game', requireAdminAuth, async (req, res) => {
  const game = req.params.game;
  const topixGame = TOPIX_GAME_MAP[game] || game;

  try {
    const data = await topix.getGameFields(topixGame);
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Topix Servers List (Admin Only)
app.get('/api/topix/servers/:game', requireAdminAuth, async (req, res) => {
  const game = req.params.game;
  const topixGame = TOPIX_GAME_MAP[game] || game;

  try {
    const data = await topix.getServerData(topixGame);
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Topix Denominations & Prices (Admin Only)
app.get('/api/topix/denominations/:game', requireAdminAuth, async (req, res) => {
  const game = req.params.game;
  const topixGame = TOPIX_GAME_MAP[game] || game;

  try {
    const data = await topix.getPricelist(topixGame);
    res.json({ success: true, denominations: data, currency: 'USD' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==================== ADMIN OUTBOUND IP DIAGNOSTIC (PROTECTED) ====================
function fetchTextWithTimeout(url, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, { headers: { 'User-Agent': '1Topupzone-Admin/1.0' } }, (resp) => {
      let body = '';
      resp.on('data', (chunk) => {
        body += chunk;
      });
      resp.on('end', () => {
        if (resp.statusCode >= 200 && resp.statusCode < 300) resolve(body.trim());
        else reject(new Error(`HTTP ${resp.statusCode}`));
      });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', reject);
  });
}

app.get('/api/admin/outbound-ip', requireAdminAuth, async (req, res) => {
  const probes = ['https://api.ipify.org', 'https://icanhazip.com', 'https://ifconfig.me/ip'];
  for (const url of probes) {
    try {
      const ip = String(await fetchTextWithTimeout(url, 4500)).trim();
      if (/^[0-9a-fA-F:.]{7,45}$/.test(ip)) {
        return res.json({ success: true, ip, checkedAt: new Date().toISOString() });
      }
    } catch {
      // Try next probe
    }
  }
  res.status(502).json({ success: false, error: 'Could not determine server outbound IP right now.' });
});

// ==================== SMILE.ONE SPECIFIC ADMIN ENDPOINTS (PROTECTED) ====================

app.get('/api/admin/smileone/status', requireAdminAuth, (req, res) => {
  const summary = smileOne.getConfigSummary();
  res.json({
    success: true,
    provider: 'Smile.One Reseller API',
    ...summary
  });
});

app.get('/api/admin/smileone/balance', requireAdminAuth, async (req, res) => {
  if (!smileOne.isConfigured()) {
    return res.status(400).json({
      success: false,
      error: 'Smile.One credentials (SMILEONE_UID, SMILEONE_EMAIL, SMILEONE_KEY) are not configured in .env'
    });
  }
  try {
    const product = req.query.product ? String(req.query.product).trim() : 'mobilelegends';
    const region = smileOne.normalizeRegion(req.query.region) || 'br';
    const data = await smileOne.queryPoints({ product, region });
    if (!data.ok) {
      return res.status(400).json({ success: false, error: data.message, region, raw: data.raw });
    }
    res.json({ success: true, region, balance: data.balance, message: data.message, raw: data.raw });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/smileone/products', requireAdminAuth, async (req, res) => {
  if (!smileOne.isConfigured()) {
    return res.status(400).json({
      success: false,
      error: 'Smile.One credentials (SMILEONE_UID, SMILEONE_EMAIL, SMILEONE_KEY) are not configured in .env'
    });
  }
  try {
    const product = String(req.body?.product || 'mobilelegends').trim();
    const region = smileOne.normalizeRegion(req.body?.region) || 'br';
    const data = await smileOne.getProductList({ product, region });
    if (!data.ok) {
      return res.status(400).json({ success: false, error: data.message, product, region, raw: data.raw });
    }
    res.json({
      success: true,
      region,
      product: data.product,
      products: data.products,
      raw: data.raw
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/smileone/verify-id', requireAdminAuth, async (req, res) => {
  if (!smileOne.isConfigured()) {
    return res.status(400).json({
      success: false,
      error: 'Smile.One credentials (SMILEONE_UID, SMILEONE_EMAIL, SMILEONE_KEY) are not configured in .env'
    });
  }
  try {
    const product = String(req.body?.product || 'mobilelegends').trim();
    const productid = String(req.body?.productid || '').trim();
    const region = smileOne.normalizeRegion(req.body?.region) || 'br';
    const userid = String(req.body?.userid || '').trim();
    const zoneid = String(req.body?.zoneid || '').trim();
    if (!userid) {
      return res.status(400).json({ success: false, error: 'userid is required' });
    }
    const result = await smileOne.getRole({ product, productid, userid, zoneid, region });
    if (!result.ok) {
      return res.status(404).json({ success: false, error: result.message || 'Player not found', region, raw: result.raw });
    }
    res.json({
      success: true,
      region,
      username: result.username,
      zone: result.zone,
      raw: result.raw
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Topix Direct Order Tracking (Admin Only)
app.get('/api/topix/track/:orderId', requireAdminAuth, async (req, res) => {
  const orderId = req.params.orderId;

  try {
    const data = await topix.trackOrder(orderId);
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==================== CUSTOMER & ADMIN API KEY MANAGEMENT ====================
app.get('/api/user/api-keys', requireCustomerAuth, async (req, res) => {
  try {
    const keys = await db.listUserApiKeys(req.user.id);
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('host');
    res.json({
      success: true,
      baseUrl: host ? `${proto}://${host}/api/v1` : '/api/v1',
      keys
    });
  } catch (err) {
    console.error('[API Keys List] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

app.post('/api/user/api-keys', apiKeyManageLimiter, requireCustomerAuth, async (req, res) => {
  try {
    const { label, allowedIps, webhookUrl } = req.body || {};
    const cleanWebhook = String(webhookUrl || '').trim();
    if (cleanWebhook && !isSafeWebhookUrl(cleanWebhook)) {
      return res.status(400).json({ success: false, error: 'Webhook URL must be a valid public http(s) URL' });
    }
    const created = await db.createUserApiKey(req.user.id, {
      label,
      allowedIps,
      webhookUrl: cleanWebhook
    });
    res.json({
      success: true,
      message: 'API key created! Copy and store your raw API key safely — it will not be shown again.',
      ...created
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.put('/api/user/api-keys/:keyId', apiKeyManageLimiter, requireCustomerAuth, async (req, res) => {
  try {
    const { label, allowedIps, webhookUrl, isActive, regenerateKey, regenerateWebhookSecret } = req.body || {};
    if (webhookUrl !== undefined && String(webhookUrl).trim() && !isSafeWebhookUrl(webhookUrl)) {
      return res.status(400).json({ success: false, error: 'Webhook URL must be a valid public http(s) URL' });
    }
    const updated = await db.updateUserApiKey(req.params.keyId, req.user.id, {
      label,
      allowedIps,
      webhookUrl,
      isActive,
      regenerateKey: Boolean(regenerateKey),
      regenerateWebhookSecret: Boolean(regenerateWebhookSecret)
    });
    if (!updated) {
      return res.status(404).json({ success: false, error: 'API key not found' });
    }
    res.json({
      success: true,
      message: updated.apiKey ? 'API key regenerated! Copy the new secret key now.' : 'API key settings updated.',
      ...updated
    });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete('/api/user/api-keys/:keyId', apiKeyManageLimiter, requireCustomerAuth, async (req, res) => {
  try {
    const ok = await db.revokeUserApiKey(req.params.keyId, req.user.id);
    if (!ok) return res.status(404).json({ success: false, error: 'API key not found' });
    res.json({ success: true, message: 'API key revoked permanently.' });
  } catch (err) {
    console.error('[API Key Revoke] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

app.get('/api/admin/api-keys', requireAdminAuth, async (req, res) => {
  try {
    const [keys, users] = await Promise.all([db.listAllApiKeys(), db.getAllUsers()]);
    const userMap = new Map(users.map(u => [u.id, u]));
    const enriched = keys.map(k => {
      const owner = userMap.get(k.userId);
      return {
        ...k,
        username: owner ? owner.username : k.userId,
        email: owner ? owner.email : '',
        role: owner ? owner.role : 'Customer',
        walletBalance: owner ? Number(owner.walletBalance || 0) : 0
      };
    });
    res.json({ success: true, keys: enriched });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch('/api/admin/api-keys/:keyId', requireAdminAuth, async (req, res) => {
  try {
    const updated = await db.updateUserApiKey(req.params.keyId, null, {
      isActive: req.body?.isActive,
      allowedIps: req.body?.allowedIps
    });
    if (!updated) return res.status(404).json({ success: false, error: 'API key not found' });
    res.json({ success: true, ...updated });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete('/api/admin/api-keys/:keyId', requireAdminAuth, async (req, res) => {
  try {
    const ok = await db.revokeUserApiKey(req.params.keyId, null);
    if (!ok) return res.status(404).json({ success: false, error: 'API key not found' });
    res.json({ success: true, message: 'API key revoked.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==================== PUBLIC RESELLER / PARTNER API (/api/v1/*) ====================
app.get('/api/v1/balance', apiV1Limiter, requireApiKeyAuth, async (req, res) => {
  res.json({
    success: true,
    account: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role || 'Customer',
      pricingTier: String(req.user.role || '').toLowerCase() === 'reseller' ? 'reseller' : 'standard',
      walletBalance: Number(Number(req.user.walletBalance || 0).toFixed(2)),
      currency: 'USDT'
    }
  });
});

app.get('/api/v1/games', apiV1Limiter, requireApiKeyAuth, async (req, res) => {
  try {
    const { category, search } = req.query;
    const [allGames, settings] = await Promise.all([db.getGames(), db.getAllSettings()]);
    const isReseller = String(req.user?.role || '').toLowerCase() === 'reseller';
    const customCategories = Array.isArray(settings.custom_categories)
      ? settings.custom_categories.map(c => String(c || '').trim()).filter(Boolean)
      : [];

    let results = allGames.map(g => {
      const clean = sanitizeGameForCustomer(g, { isReseller });
      clean.isTrending = Boolean(g.isTrending);
      clean.category = resolveStoreCategory(g.category, customCategories);
      return clean;
    });

    if (category && category !== 'all') {
      const catLower = String(category).trim().toLowerCase();
      results = results.filter(g => String(g.category || '').toLowerCase() === catLower);
    }
    if (search) {
      const q = String(search).toLowerCase();
      results = results.filter(g => (g.name && g.name.toLowerCase().includes(q)) || (g.id && g.id.toLowerCase().includes(q)));
    }

    res.json({
      success: true,
      pricingTier: isReseller ? 'reseller' : 'standard',
      total: results.length,
      games: results
    });
  } catch (err) {
    console.error('[API v1 Games] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

app.get('/api/v1/games/:id', apiV1Limiter, requireApiKeyAuth, async (req, res) => {
  try {
    const [game, settings] = await Promise.all([db.getGame(req.params.id), db.getAllSettings()]);
    if (!game) {
      return res.status(404).json({ success: false, error: 'Game not found' });
    }
    const isReseller = String(req.user?.role || '').toLowerCase() === 'reseller';
    const customCategories = Array.isArray(settings.custom_categories)
      ? settings.custom_categories.map(c => String(c || '').trim()).filter(Boolean)
      : [];
    const clean = sanitizeGameForCustomer(game, { isReseller });
    clean.isTrending = Boolean(game.isTrending);
    clean.category = resolveStoreCategory(game.category, customCategories);
    res.json({ success: true, pricingTier: isReseller ? 'reseller' : 'standard', game: clean });
  } catch (err) {
    console.error('[API v1 Game Detail] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

app.post('/api/v1/check-id', apiV1Limiter, requireApiKeyAuth, handleVerifyPlayer);

app.post('/api/v1/orders', apiV1Limiter, requireApiKeyAuth, async (req, res) => {
  try {
    const reqWebhook = req.body.webhookUrl !== undefined ? String(req.body.webhookUrl).trim() : (req.apiKeyDoc?.webhookUrl || '');
    if (reqWebhook && !isSafeWebhookUrl(reqWebhook)) {
      return res.status(400).json({ success: false, error: 'Invalid webhookUrl: must be a public http(s) URL' });
    }
    const extRef = req.body.reference ? String(req.body.reference).trim().slice(0, 80) : null;
    const result = await executeCustomerOrder({
      user: req.user,
      gameId: req.body.gameId,
      packId: req.body.packId || req.body.packageId,
      playerId: req.body.playerId,
      zoneId: req.body.zoneId,
      ign: req.body.ign,
      charname: req.body.charname,
      externalRef: extRef,
      viaApi: true,
      apiKeyId: req.apiKeyDoc?.id || null,
      webhookUrl: reqWebhook || null,
      webhookSecret: req.apiKeyDoc?.webhookSecret || null
    });
    res.status(result.httpStatus).json(result.body);
  } catch (err) {
    console.error('[API v1 Order] Error:', err);
    res.status(500).json({ success: false, error: 'Order processing error' });
  }
});

app.get('/api/v1/orders/:identifier', apiV1Limiter, requireApiKeyAuth, async (req, res) => {
  try {
    const query = String(req.params.identifier || '').trim();
    if (!query) return res.status(400).json({ success: false, error: 'Order ID or reference is required' });
    let order = await db.getOrder(query);
    if (!order || order.userId !== req.user.id) {
      const byRef = await db.getOrderByExternalRef(req.user.id, query);
      order = byRef && byRef.userId === req.user.id ? byRef : null;
    }
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found for this account' });
    }
    const latest = await refreshOrderStatusIfPending(order);
    res.json({ success: true, order: sanitizeOrderForCustomer(latest) });
  } catch (err) {
    console.error('[API v1 Order Detail] Error:', err);
    res.status(500).json({ success: false, error: publicErrorMessage(err) });
  }
});

// Ensure API routes always respond with structured JSON on unexpected errors
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (req.path.startsWith('/api') || req.path.startsWith('/webhook')) {
    const status = err.status || err.statusCode || 500;
    const isServerErr = status >= 500;
    if (isServerErr) console.error('[API Error]', err);
    return res.status(status).json({
      success: false,
      error: isServerErr ? publicErrorMessage(err) : (err.message || 'Request error')
    });
  }
  next(err);
});

// ==================== HEALTH CHECK (Oracle Load Balancer / Reverse Proxy / PM2) ====================
app.get(['/healthz', '/api/health'], (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    status: 'healthy',
    uptimeSeconds: Math.round(process.uptime()),
    mongoConnected: Boolean(db.isMongoConnected),
    timestamp: new Date().toISOString()
  });
});

// ==================== API 404 & SPA FALLBACK (React Vite Build) ====================
app.all('/api/*', (req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found' });
});

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/webhook')) {
    return next();
  }
  if (HAS_CLIENT_BUILD()) {
    return res.sendFile(CLIENT_INDEX_HTML);
  }
  return next();
});

// ==================== SERVER START ====================
const DEFAULT_PORT = parseInt(process.env.PORT || '3000', 10);
const DEFAULT_HOST = process.env.HOST || '0.0.0.0';
let activeHttpServer = null;
let bep20ScannerTimer = null;

function startServer(port) {
  const server = app.listen(port, DEFAULT_HOST, () => {
    console.log(`1Topupzone Gaming Platform running at http://${DEFAULT_HOST}:${port}`);
    console.log(`Database engine initialized [MongoDB Atlas / Fallback Active]`);
    console.log(`Topix Reseller API Integration initialized [Base: ${TOPIX_CONFIG.baseUrl}, Domain: ${TOPIX_CONFIG.domain}]`);
    // Warm up keep-alive TLS socket to Topix so first customer IGN check doesn't pay cold TLS latency
    if (TOPIX_CONFIG.apiKey) {
      topix.getBalance().catch(() => {});
    }
    // Start hourly auto-rate update scheduler & background BEP20 deposit auto-scanner
    db.ensureReady()
      .then(() => {
        rescheduleAutoRateSync();
        if (bep20ScannerTimer) clearInterval(bep20ScannerTimer);
        bep20ScannerTimer = setInterval(() => {
          scanBep20DepositsOnce().catch(() => {});
        }, 8000);
        if (typeof bep20ScannerTimer.unref === 'function') bep20ScannerTimer.unref();
      })
      .catch(err => console.warn('[AutoRateSync] Scheduler init warning:', err.message));
  });

  activeHttpServer = server;

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Port ${port} is already in use, trying port ${port + 1}...`);
      startServer(port + 1);
    } else {
      console.error('Server error:', err);
    }
  });
}

function shutdownGracefully(signal) {
  console.log(`[Server] Received ${signal}. Shutting down gracefully...`);
  if (autoRateSyncTimer) {
    clearInterval(autoRateSyncTimer);
    autoRateSyncTimer = null;
  }
  if (bep20ScannerTimer) {
    clearInterval(bep20ScannerTimer);
    bep20ScannerTimer = null;
  }
  if (!activeHttpServer) {
    process.exit(0);
    return;
  }
  const forceTimer = setTimeout(() => {
    console.error('[Server] Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
  if (typeof forceTimer.unref === 'function') forceTimer.unref();

  activeHttpServer.close(() => {
    clearTimeout(forceTimer);
    console.log('[Server] HTTP server closed cleanly.');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdownGracefully('SIGTERM'));
process.on('SIGINT', () => shutdownGracefully('SIGINT'));

if (require.main === module) {
  startServer(DEFAULT_PORT);
}

module.exports = app;
