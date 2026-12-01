/**
 * Shared API client with cookie credentials, timeout protection, and classified error normalization.
 */
function classifyHttpStatus(status, fallbackMsg) {
  if (status === 401) return 'Your session expired or you are not signed in. Please sign in to continue.';
  if (status === 403) return fallbackMsg || 'You do not have permission to perform this action.';
  if (status === 404) return fallbackMsg || 'Requested resource was not found.';
  if (status === 429) return fallbackMsg || 'Too many requests. Please wait a moment before trying again.';
  if (status >= 500) return fallbackMsg || 'Server gateway is temporarily unavailable. Please try again shortly.';
  return fallbackMsg || `Request failed (${status})`;
}

export async function apiRequest(url, options = {}) {
  const { headers, body, timeoutMs = 25000, signal: externalSignal, ...rest } = options;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineErr = new Error('You appear to be offline. Please check your internet connection and retry.');
    offlineErr.code = 'OFFLINE';
    offlineErr.status = 0;
    throw offlineErr;
  }

  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  const init = {
    credentials: 'same-origin',
    signal: controller.signal,
    ...rest,
    headers: {
      ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined
      ? { body: body instanceof FormData || typeof body === 'string' ? body : JSON.stringify(body) }
      : {}),
  };

  try {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || data.message || classifyHttpStatus(res.status);
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      err.code =
        res.status === 401
          ? 'UNAUTHORIZED'
          : res.status === 403
          ? 'FORBIDDEN'
          : res.status === 404
          ? 'NOT_FOUND'
          : res.status === 429
          ? 'RATE_LIMIT'
          : res.status >= 500
          ? 'SERVER_ERROR'
          : 'BAD_REQUEST';
      throw err;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error('Request timed out while waiting for the server. Please try again.');
      timeoutErr.code = 'TIMEOUT';
      timeoutErr.status = 408;
      throw timeoutErr;
    }
    if (err instanceof TypeError) {
      const netErr = new Error('Unable to reach server. Please check your internet connection.');
      netErr.code = 'NETWORK';
      netErr.status = 0;
      throw netErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
