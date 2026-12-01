/**
 * Admin API helper attaching Bearer token from localStorage and normalized error handling.
 */
const ADMIN_TOKEN_KEY = '1topup_admin_token';

export function getAdminToken() {
  return localStorage.getItem(ADMIN_TOKEN_KEY) || '';
}

export function setAdminToken(token) {
  if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
  else localStorage.removeItem(ADMIN_TOKEN_KEY);
}

export async function adminRequest(url, options = {}, { timeoutMs = 25000, onUnauthorized = null } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineErr = new Error('You appear to be offline. Check your connection.');
    offlineErr.code = 'OFFLINE';
    throw offlineErr;
  }

  const token = getAdminToken();
  const { headers, body, ...rest } = options;

  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...(controller ? { signal: controller.signal } : {}),
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Requested-With': '1Topupzone-Admin',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body !== undefined
        ? { body: typeof body === 'string' ? body : JSON.stringify(body) }
        : {}),
    });

    if (res.status === 401 || res.status === 403) {
      setAdminToken('');
      if (typeof onUnauthorized === 'function') onUnauthorized();
      const err = new Error('Unauthorized');
      err.status = res.status;
      throw err;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok && data && !data.error) {
      data.error =
        res.status === 429
          ? 'Rate limit reached — please wait a few seconds.'
          : res.status >= 500
          ? 'Admin API server error. Please retry.'
          : `Request failed (${res.status})`;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error('Admin request timed out. Please retry.');
      timeoutErr.name = 'AbortError';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
