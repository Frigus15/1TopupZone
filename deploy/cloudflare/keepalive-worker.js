/**
 * 1TopupZone Keep-Alive Cloudflare Worker
 * Pings /api/health every 5 minutes (via Cron Trigger) so Render stays awake
 * and background tasks (BEP20 deposit scanner + Topix Auto-Rate Sync) keep running.
 */
async function pingOrigin(env) {
  const baseTarget = String(env?.TARGET_URL || 'https://1topupzone.com/api/health').trim();
  const sep = baseTarget.includes('?') ? '&' : '?';
  const url = `${baseTarget}${sep}ping=${Date.now()}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': '1TopupZone-KeepAlive/1.0',
      'Cache-Control': 'no-store',
    },
    cf: {
      cacheTtl: 0,
      cacheEverything: false,
    },
  });

  const text = await res.text();
  return {
    ok: res.ok,
    status: res.status,
    target: baseTarget,
    body: text.slice(0, 300),
    checkedAt: new Date().toISOString(),
  };
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      pingOrigin(env).then((result) => {
        console.log('[KeepAlive]', JSON.stringify(result));
      })
    );
  },

  async fetch(_request, env) {
    const result = await pingOrigin(env);
    return new Response(JSON.stringify(result, null, 2), {
      status: result.ok ? 200 : 502,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  },
};
