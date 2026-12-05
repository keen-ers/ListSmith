// Spotify login with Authorization Code + PKCE (no client secret needed).
// Each person can use their own Spotify developer app (pasted in during setup), or the one this
// copy of ListSmith was built with, if the owner added them to it.
const BUILT_IN = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined;
const OWN_KEY = 'listsmith.clientId';
const CHOICE_KEY = 'listsmith.appChoice'; // 'own' | 'shared'
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } } };
export const builtInClientId = () => (BUILT_IN && !BUILT_IN.startsWith('paste-') ? BUILT_IN : '');
export const ownClientId = () => ls.get(OWN_KEY) ?? '';
export const appChoice = () => ls.get(CHOICE_KEY) as 'own' | 'shared' | null;
/** The Client ID to log in with, or '' when this person hasn't set one up yet. */
export const clientId = () => (appChoice() === 'own' ? ownClientId() : appChoice() === 'shared' ? builtInClientId() : '');
export const isValidClientId = (id: string) => /^[0-9a-f]{32}$/i.test(id.trim());
export function useOwnApp(id: string) { ls.set(OWN_KEY, id.trim()); ls.set(CHOICE_KEY, 'own'); }
export function useSharedApp() { ls.set(CHOICE_KEY, 'shared'); }
export function resetAppChoice() { ls.set(CHOICE_KEY, null); }
const SCOPES = [
  'playlist-modify-private',
  'ugc-image-upload', // cover art for saved playlists
  'playlist-modify-public',
  'user-top-read',
  'user-follow-read',
  // "How much you listen" for the deep cuts ↔ favorites slider
  'user-library-read',
  'user-read-recently-played',
  // Playback in the app (Spotify Web Playback SDK) and on your other devices
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
].join(' ');
const KEY = 'listsmith.auth';

export const redirectUri = () => `${window.location.origin}/callback`;
export const hasClientId = () => !!clientId();

type Tokens = { accessToken: string; refreshToken: string; expiresAt: number; scope?: string };

function load(): Tokens | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
function save(t: Tokens | null) {
  if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY);
}

const b64url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function login() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)).buffer);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  sessionStorage.setItem('listsmith.verifier', verifier);
  const params = new URLSearchParams({
    client_id: clientId(),
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES,
  });
  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...body }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error_description || json.error || `Token error ${res.status}`);
  const prev = load();
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? prev?.refreshToken ?? '',
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
    scope: json.scope ?? prev?.scope,
  };
}

/** Call on page load. Finishes the login if Spotify just redirected back with ?code=. */
export async function handleCallback(): Promise<void> {
  const url = new URL(window.location.href);
  if (url.pathname !== '/callback') return;
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  window.history.replaceState({}, '', '/');
  if (error) throw new Error(`Spotify login was cancelled (${error}).`);
  if (!code) return;
  const verifier = sessionStorage.getItem('listsmith.verifier') || '';
  save(await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier }));
}

let refreshing: Promise<Tokens> | null = null;

export async function getAccessToken(): Promise<string> {
  const t = load();
  if (!t) throw new Error('Not logged in');
  if (Date.now() < t.expiresAt) return t.accessToken;
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refreshToken })
    .then((n) => { save(n); return n; })
    .catch((e) => { save(null); throw e; })
    .finally(() => { refreshing = null; });
  return (await refreshing).accessToken;
}

export const isLoggedIn = () => !!load();
export const logout = () => save(null);

/** True when the current login allowed this permission (older logins may be missing newer ones). */
export const hasScope = (s: string) => (load()?.scope ?? '').split(' ').includes(s);
export const canPlay = () => (load()?.scope ?? '').split(' ').includes('streaming');

// Already logged in from before this setup step existed: keep using the built-in app.
if (!appChoice() && load() && builtInClientId()) useSharedApp();
