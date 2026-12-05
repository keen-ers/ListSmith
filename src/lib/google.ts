// Google sign-in, used only to keep your ListSmith data in your own Google Drive (a hidden app folder).
// Sign-in is a normal Google page (same as the Spotify login). The one-time code goes to our small
// server function (functions/api/google), which adds the Google client secret and returns a refresh
// token, so sync keeps working in the background. If that function is unreachable, a "quick" sign-in
// gets a one-hour token straight from Google with no server.
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const SCOPES = `openid email ${DRIVE_SCOPE}`;
const KEY = 'listsmith.google';
const SKIP_KEY = 'listsmith.googleSkip';
const PATH = '/google-callback';

type Tokens = { accessToken: string; expiresAt: number; refreshToken?: string; email?: string };

const read = (): Tokens | null => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const write = (t: Tokens | null) => { try { t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY); } catch { /* blocked */ } };

export const isGoogleSignedIn = () => !!read();
export const googleEmail = () => read()?.email ?? '';
export const skippedGoogle = () => { try { return localStorage.getItem(SKIP_KEY) === '1'; } catch { return false; } };
export const skipGoogle = (v = true) => { try { v ? localStorage.setItem(SKIP_KEY, '1') : localStorage.removeItem(SKIP_KEY); } catch { /* blocked */ } };

const redirectUri = () => `${location.origin}${PATH}`;

let cfg: Promise<string> | null = null;
/** The Google client ID: from the build (VITE_GOOGLE_CLIENT_ID) or from the server function. '' when not set up. */
export function googleClientId(): Promise<string> {
  const built = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  if (built) return Promise.resolve(built);
  cfg ??= fetch('/api/google/config')
    .then((r) => (r.ok && r.headers.get('Content-Type')?.includes('json') ? r.json() : null))
    .then((j) => j?.clientId ?? '')
    .catch(() => '');
  return cfg;
}

const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Goes to Google's sign-in page. full = ask for lasting access (a refresh token, via our server);
 * quick = just a one-hour token, used when the server can't renew it.
 */
export async function googleSignIn(mode: 'full' | 'quick' = 'full') {
  const clientId = await googleClientId();
  if (!clientId) throw new Error('Google sign-in isn’t set up for this copy of ListSmith yet (see README).');
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)).buffer);
  const p = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(), scope: SCOPES, state, include_granted_scopes: 'true' });
  const hint = googleEmail();
  if (hint) p.set('login_hint', hint);
  if (mode === 'full') {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)).buffer);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    sessionStorage.setItem('listsmith.gverifier', verifier);
    // prompt=consent makes Google hand out a refresh token for this device even if you agreed before.
    p.set('response_type', 'code'); p.set('access_type', 'offline'); p.set('prompt', 'consent');
    p.set('code_challenge', challenge); p.set('code_challenge_method', 'S256');
  } else {
    p.set('response_type', 'token');
  }
  sessionStorage.setItem('listsmith.gstate', state);
  sessionStorage.setItem('listsmith.greturn', location.pathname === PATH ? '/' : location.pathname + location.search);
  location.href = `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

/** Call on page load. Finishes a Google sign-in if Google just sent us back. Returns true if it did. */
export async function handleGoogleCallback(): Promise<boolean> {
  if (location.pathname !== PATH) return false;
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.slice(1));
  const back = sessionStorage.getItem('listsmith.greturn') || '/';
  history.replaceState({}, '', back);
  const state = q.get('state') ?? h.get('state');
  if (!state || state !== sessionStorage.getItem('listsmith.gstate')) throw new Error('Google sign-in didn’t finish. Try again.');
  const err = q.get('error') ?? h.get('error');
  if (err) throw new Error(err === 'access_denied' ? 'Google sign-in was cancelled.' : `Google sign-in failed (${err}).`);
  const prev = read();
  if (h.get('access_token')) {
    write({ ...prev, accessToken: h.get('access_token')!, expiresAt: Date.now() + (Number(h.get('expires_in') || 3600) - 60) * 1000 });
    skipGoogle(false);
    return true;
  }
  const code = q.get('code');
  if (!code) return false;
  const res = await fetch('/api/google/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier: sessionStorage.getItem('listsmith.gverifier'), redirectUri: redirectUri() }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google sign-in failed (${j.error ?? res.status}).`);
  write({ accessToken: j.access_token, expiresAt: Date.now() + (j.expires_in - 60) * 1000, refreshToken: j.refresh_token ?? prev?.refreshToken, email: j.email ?? prev?.email });
  skipGoogle(false);
  return true;
}

/** Thrown when sync needs you: 'signin' = sign in again, 'tap' = one tap to renew (the server couldn't). */
export class GoogleNeeded extends Error { constructor(public need: 'signin' | 'tap', msg: string) { super(msg); } }

let renewing: Promise<string> | null = null;
/** A working Drive access token, renewing it through the server when it has expired. */
export async function googleToken(): Promise<string> {
  const t = read();
  if (!t) throw new GoogleNeeded('signin', 'Sign in with Google to sync.');
  if (Date.now() < t.expiresAt) return t.accessToken;
  if (!t.refreshToken) throw new GoogleNeeded('tap', 'Tap to keep syncing.');
  renewing ??= (async () => {
    let res: Response;
    try {
      res = await fetch('/api/google/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: t.refreshToken }) });
    } catch { throw new GoogleNeeded('tap', 'Tap to keep syncing.'); }
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) { write({ ...t, refreshToken: undefined, expiresAt: 0 }); throw new GoogleNeeded('signin', 'Google access ended. Sign in again to sync.'); }
    if (!res.ok || !j.access_token) throw new GoogleNeeded('tap', 'Tap to keep syncing.'); // e.g. the server's free daily limit
    write({ ...t, accessToken: j.access_token, expiresAt: Date.now() + (j.expires_in - 60) * 1000 });
    return j.access_token as string;
  })().finally(() => { renewing = null; });
  return renewing;
}

/** Drive said the token is no longer good: renew it on the next call. */
export function expireGoogleToken() { const t = read(); if (t) write({ ...t, expiresAt: 0 }); }

/** Forget Google on this device (and tell Google to drop the access when revoke is true). */
export async function googleSignOut(revoke = false) {
  const t = read();
  write(null);
  if (revoke && t) await fetch('/api/google/revoke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t.refreshToken ?? t.accessToken }) }).catch(() => undefined);
}
