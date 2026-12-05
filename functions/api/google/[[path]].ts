// Cloudflare Pages Function: Google sign-in for Drive sync.
// The browser can't hold the Google client secret, so it sends the one-time code (and later the
// refresh token) here, and this adds the secret. Nothing is stored on the server.
//   GET  /api/google/config   -> { clientId }
//   POST /api/google/token    { code, verifier, redirectUri } -> { access_token, expires_in, refresh_token, email }
//   POST /api/google/refresh  { refresh_token } -> { access_token, expires_in }
//   POST /api/google/revoke   { token }
// Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Cloudflare (see README, "Google Drive sync").
interface Env { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Only this site (and the local dev server) may use these endpoints.
function allowed(req: Request): boolean {
  const origin = req.headers.get('Origin');
  if (!origin) return req.method === 'GET';
  const self = new URL(req.url).origin;
  return origin === self || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}

function emailFrom(idToken?: string): string | undefined {
  try { return JSON.parse(atob(idToken!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email; } catch { return undefined; }
}

async function google(body: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  const j: any = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, j };
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }) => {
  const action = new URL(request.url).pathname.split('/').pop();
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: 'not_configured' }, 501);
  if (!allowed(request)) return json({ error: 'forbidden' }, 403);
  if (action === 'config') return json({ clientId: env.GOOGLE_CLIENT_ID });
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404);
  const b: any = await request.json().catch(() => ({}));
  const base = { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET };

  if (action === 'token') {
    if (!b.code || !b.redirectUri) return json({ error: 'bad_request' }, 400);
    const r = await google({ ...base, grant_type: 'authorization_code', code: b.code, redirect_uri: b.redirectUri, ...(b.verifier ? { code_verifier: b.verifier } : {}) });
    if (!r.ok) return json({ error: r.j.error ?? 'token_failed', message: r.j.error_description }, r.status === 429 ? 429 : 400);
    return json({ access_token: r.j.access_token, expires_in: r.j.expires_in, refresh_token: r.j.refresh_token, scope: r.j.scope, email: emailFrom(r.j.id_token) });
  }
  if (action === 'refresh') {
    if (!b.refresh_token) return json({ error: 'bad_request' }, 400);
    const r = await google({ ...base, grant_type: 'refresh_token', refresh_token: b.refresh_token });
    // invalid_grant = the person removed access or the token expired: they need to sign in again.
    if (!r.ok) return json({ error: r.j.error ?? 'refresh_failed' }, r.j.error === 'invalid_grant' ? 401 : r.status === 429 ? 429 : 502);
    return json({ access_token: r.j.access_token, expires_in: r.j.expires_in });
  }
  if (action === 'revoke') {
    if (b.token) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(b.token)}`, { method: 'POST' }).catch(() => undefined);
    return json({ ok: true });
  }
  return json({ error: 'not_found' }, 404);
};
