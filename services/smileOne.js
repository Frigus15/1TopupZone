const crypto = require('crypto');
const http = require('http');
const https = require('https');

const smileHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 25, keepAliveMsecs: 30000 });
const smileHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 25, keepAliveMsecs: 30000 });

function getConfig() {
  return {
    baseUrl: String(process.env.SMILEONE_BASE_URL || 'https://www.smile.one').trim().replace(/\/+$/, ''),
    uid: String(process.env.SMILEONE_UID || '').trim(),
    email: String(process.env.SMILEONE_EMAIL || '').trim(),
    key: String(process.env.SMILEONE_KEY || '').trim()
  };
}

function normalizeRegion(region) {
  const clean = String(region || '').trim().toLowerCase();
  if (clean === 'br' || clean === 'brl' || clean === 'brazil') return 'br';
  if (clean === 'ph' || clean === 'php' || clean === 'philippines') return 'ph';
  return '';
}

function resolveBaseUrl(region) {
  const cfg = getConfig();
  const slug = normalizeRegion(region);
  if (!slug) return cfg.baseUrl;
  try {
    const parsed = new URL(cfg.baseUrl);
    return `${parsed.origin}/${slug}`;
  } catch {
    return `${cfg.baseUrl}/${slug}`;
  }
}

function isConfigured() {
  const cfg = getConfig();
  return Boolean(cfg.uid && cfg.email && cfg.key);
}

function getConfigSummary() {
  const cfg = getConfig();
  let emailMasked = '';
  if (cfg.email) {
    const [local, domain] = cfg.email.split('@');
    emailMasked = domain ? `${local.slice(0, 2)}***@${domain}` : `${cfg.email.slice(0, 2)}***`;
  }
  return {
    configured: isConfigured(),
    baseUrl: cfg.baseUrl,
    uid: cfg.uid || null,
    emailMasked: emailMasked || null
  };
}

function md5Hex(input) {
  return crypto.createHash('md5').update(String(input), 'utf8').digest('hex');
}

/**
 * Smile.One signature algorithm:
 * 1. Sort parameter keys ascending (ksort)
 * 2. Concatenate `key=value&` for every parameter (with trailing `&`)
 * 3. Append reseller secret `m_key`
 * 4. Compute double MD5: md5(md5(str))
 */
function signSmileOneParams(params = {}, apiKey = '') {
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null)
    .sort();
  let str = '';
  for (const k of keys) {
    str += `${k}=${String(params[k])}&`;
  }
  str += String(apiKey || '');
  return md5Hex(md5Hex(str));
}

function smileOnePost(endpoint, extraParams = {}, optionsOrTimeout = {}) {
  const timeoutMs = typeof optionsOrTimeout === 'number'
    ? optionsOrTimeout
    : (optionsOrTimeout && optionsOrTimeout.timeoutMs ? optionsOrTimeout.timeoutMs : 20000);
  const region = typeof optionsOrTimeout === 'object' && optionsOrTimeout !== null
    ? optionsOrTimeout.region
    : '';
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    try {
      const cfg = getConfig();
      if (!cfg.uid || !cfg.email || !cfg.key) {
        return finish({
          status: 500,
          message: 'Smile.One API credentials (SMILEONE_UID, SMILEONE_EMAIL, SMILEONE_KEY) are not configured.'
        });
      }

      const payload = {
        uid: cfg.uid,
        email: cfg.email,
        time: String(Math.floor(Date.now() / 1000))
      };

      for (const [k, v] of Object.entries(extraParams || {})) {
        if (v !== undefined && v !== null) {
          payload[k] = String(v);
        }
      }

      payload.sign = signSmileOneParams(payload, cfg.key);

      const encoded = new URLSearchParams(payload).toString();
      const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
      const baseUrl = resolveBaseUrl(region);
      const targetUrl = new URL(`${baseUrl}${normalizedPath}`);
      const isHttps = targetUrl.protocol === 'https:';
      const client = isHttps ? https : http;

      const req = client.request(
        targetUrl,
        {
          method: 'POST',
          agent: isHttps ? smileHttpsAgent : smileHttpAgent,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(encoded),
            'User-Agent': '1Topupzone-SmileOne-Gateway/1.0'
          }
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(raw);
              if (parsed && typeof parsed === 'object') {
                Object.defineProperty(parsed, '_httpStatus', {
                  value: res.statusCode,
                  enumerable: false,
                  configurable: true
                });
              }
              finish(parsed);
            } catch (e) {
              finish({
                status: res.statusCode || 500,
                message: raw || `Invalid JSON response (${res.statusCode})`,
                _httpStatus: res.statusCode
              });
            }
          });
        }
      );

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Smile.One gateway timed out after ${timeoutMs}ms`));
        finish({ status: 504, message: 'Smile.One verification/fulfillment timed out. Please try again.' });
      });

      req.on('error', (err) => {
        finish({ status: 500, message: err.message });
      });

      req.write(encoded);
      req.end();
    } catch (err) {
      finish({ status: 500, message: err.message });
    }
  });
}

function isSmileOk(res) {
  return Boolean(res && (res.status === 200 || res.status === '200' || res.code === 200 || res.code === '200'));
}

async function queryPoints({ product = 'mobilelegends', region } = {}) {
  const cleanProduct = String(product || 'mobilelegends').trim();
  const params = { product: cleanProduct };
  const res = await smileOnePost('/smilecoin/api/querypoints', params, { region });
  const ok = isSmileOk(res);
  const rawBalance =
    res?.smile_points ??
    res?.points ??
    res?.data?.smile_points ??
    res?.data?.points ??
    res?.data?.balance ??
    res?.balance ??
    null;
  return {
    ok,
    region: normalizeRegion(region) || 'default',
    balance: rawBalance !== null && rawBalance !== undefined ? Number(rawBalance) : null,
    message: res?.message || res?.error || (ok ? 'OK' : 'Smile.One querypoints failed'),
    raw: res
  };
}

async function getProductList({ product = 'mobilelegends', region } = {}) {
  const cleanProduct = String(product || 'mobilelegends').trim();
  let res = await smileOnePost('/smilecoin/api/productlist', { product: cleanProduct }, { region });
  if (!isSmileOk(res) && (res?._httpStatus === 404 || res?.status === 404)) {
    res = await smileOnePost('/smilecoin/api/product', { product: cleanProduct }, { region });
  }
  const ok = isSmileOk(res);
  const rawCandidate =
    res?.data?.product ??
    res?.data?.products ??
    res?.data?.list ??
    res?.data?.lists ??
    res?.data?.items ??
    res?.product_list ??
    res?.product ??
    res?.data ??
    [];
  const list = Array.isArray(rawCandidate)
    ? rawCandidate
    : (rawCandidate && typeof rawCandidate === 'object' ? Object.values(rawCandidate).filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);
  return {
    ok,
    region: normalizeRegion(region) || 'default',
    product: cleanProduct,
    products: list.map((item) => ({
      id: String(item.id ?? item.productid ?? item.pid ?? '').trim(),
      spu: String(item.spu ?? item.name ?? item.title ?? '').trim(),
      price: Number(item.price ?? item.discount_price ?? item.cost ?? 0),
      originalPrice: Number(item.price_original ?? item.original_price ?? item.price ?? 0),
      raw: item
    })),
    message: res?.message || res?.error || (ok ? 'OK' : 'Smile.One productlist failed'),
    raw: res
  };
}

async function getRole({ product, productid = '', userid, zoneid = '', region }) {
  const cleanProduct = String(product || '').trim();
  const cleanProductId = productid !== undefined && productid !== null ? String(productid).trim() : '';
  const cleanUser = String(userid || '').trim();
  const cleanZone = zoneid !== undefined && zoneid !== null ? String(zoneid).trim() : '';
  const params = {
    product: cleanProduct,
    userid: cleanUser,
    zoneid: cleanZone
  };
  if (cleanProductId) {
    params.productid = cleanProductId;
  }
  const res = await smileOnePost('/smilecoin/api/getrole', params, { region });
  const ok = isSmileOk(res);
  const username = String(
    res?.username ??
    res?.nickname ??
    res?.rolename ??
    res?.role_name ??
    res?.data?.username ??
    res?.data?.nickname ??
    res?.data?.rolename ??
    res?.data?.role_name ??
    res?.data?.role ??
    res?.role ??
    ''
  ).trim();

  return {
    ok: Boolean(ok && username),
    region: normalizeRegion(region) || 'default',
    status: res?.status,
    username,
    zone: String(res?.zone ?? res?.data?.zone ?? cleanZone ?? '').trim(),
    message: res?.message || res?.error || (ok && !username ? 'Player not found' : ''),
    raw: res
  };
}

async function createOrder({ product, productid, userid, zoneid = '', region }) {
  const cleanProduct = String(product || '').trim();
  const cleanProductId = String(productid || '').trim();
  const cleanUser = String(userid || '').trim();
  const cleanZone = zoneid !== undefined && zoneid !== null ? String(zoneid).trim() : '';

  const params = {
    product: cleanProduct,
    productid: cleanProductId,
    userid: cleanUser,
    zoneid: cleanZone
  };

  const res = await smileOnePost('/smilecoin/api/createorder', params, { region });
  const ok = isSmileOk(res);
  const orderId = String(
    res?.order_id ??
    res?.orderid ??
    res?.game_order ??
    res?.data?.order_id ??
    res?.data?.orderid ??
    res?.data?.game_order ??
    res?.data?.orderId ??
    res?.orderId ??
    ''
  ).trim();

  return {
    ok: Boolean(ok && orderId),
    region: normalizeRegion(region) || 'default',
    status: res?.status,
    orderId: orderId || null,
    message: res?.message || res?.error || (ok ? 'Order created' : 'Smile.One order creation failed'),
    raw: res
  };
}

module.exports = {
  getConfig,
  normalizeRegion,
  resolveBaseUrl,
  isConfigured,
  getConfigSummary,
  signSmileOneParams,
  smileOnePost,
  queryPoints,
  getProductList,
  getRole,
  createOrder
};
