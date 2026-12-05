import { getAccessToken } from './auth';
import { Queue, RateLimitError } from './queue';
import { db } from './db';

// ~4 requests per second, one at a time.
const q = new Queue('Spotify', 250);
const API = 'https://api.spotify.com/v1';

// Newer Spotify developer apps reject page sizes above 10 on some endpoints (400 "Invalid limit"),
// while older apps still allow 50. When one is refused we retry with 10 and remember it per endpoint.
const LS_CAPS = 'listsmith.limitCaps';
const caps: Record<string, number> = (() => { try { return JSON.parse(localStorage.getItem(LS_CAPS) || '{}'); } catch { return {}; } })();
const endpointOf = (u: URL) => u.pathname.replace(/^\/v1/, '').replace(/\/[A-Za-z0-9]{22}(?=\/|$)/g, '/{id}');
function capLimit(url: string): string {
  const u = new URL(url);
  const cap = caps[endpointOf(u)];
  const lim = Number(u.searchParams.get('limit'));
  if (!cap || !lim || lim <= cap) return url;
  u.searchParams.set('limit', String(cap));
  return u.toString();
}
const rememberCap = (url: string, cap: number) => {
  caps[endpointOf(new URL(url))] = cap;
  try { localStorage.setItem(LS_CAPS, JSON.stringify(caps)); } catch { /* storage blocked */ }
};

// Set when Spotify says to slow down for more than a minute. Imports switch to ReccoBeats until then,
// and background loading (top lists, favorites) waits.
let limitedUntil = 0;
export const spotifyLimitedUntil = () => limitedUntil;

/** background: wait until nothing on screen needs Spotify, so preloading never slows you down. */
export async function sp<T = any>(path: string, init: RequestInit = {}, background = false): Promise<T> {
  if (background && Date.now() < limitedUntil) throw new RateLimitError(Math.ceil((limitedUntil - Date.now()) / 1000), 'Spotify');
  try {
    return await spOnce<T>(path, init, background);
  } catch (e: any) {
    if (e instanceof RateLimitError) { limitedUntil = Math.max(limitedUntil, Date.now() + e.retryAfterSec * 1000); throw e; }
    const url = capLimit(path.startsWith('http') ? path : API + path);
    const lim = Number(new URL(url).searchParams.get('limit'));
    if (e.status !== 400 || !(lim > 10)) throw e;
    rememberCap(url, 10);
    return spOnce<T>(path, init, background);
  }
}

async function spOnce<T>(path: string, init: RequestInit, background: boolean): Promise<T> {
  const url = capLimit(path.startsWith('http') ? path : API + path);
  if (background) await q.idle();
  return q.run(
    async () => fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${await getAccessToken()}`, 'Content-Type': 'application/json', ...init.headers },
    }),
    async (res) => {
      if (res.status === 204) return undefined as T;
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json?.error?.message || res.statusText;
        if (res.status === 403) throw new Error(`Spotify said no (403): ${msg}. Is your account added under Users Management in the Spotify dashboard?`);
        throw Object.assign(new Error(`Spotify ${res.status}: ${msg}`), { status: res.status });
      }
      return json as T;
    },
    background,
  );
}

/** Follows `next` links until done. */
export async function spAll<T = any>(path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path;
  while (next) {
    const page: any = await sp(next);
    const p = page.items ? page : page.artists ?? page; // /me/following wraps in { artists }
    out.push(...p.items);
    next = p.next;
  }
  return out;
}

export type Me = { id: string; display_name: string; images?: { url: string }[]; product?: string; country?: string; external_urls?: { spotify?: string } };
let meP: Promise<Me> | null = null;
/** Your Spotify profile (loaded once per session). */
export const me = () => (meP ??= sp<Me>('/me').catch((e) => { meP = null; throw e; }));

// Dev-mode apps can request at most 10 search results per page.
export const searchArtists = (q: string, offset = 0) =>
  sp<any>(`/search?type=artist&limit=10&offset=${offset}&q=${encodeURIComponent(q)}`).then((r) => r.artists);

export type TimeRange = 'short_term' | 'medium_term' | 'long_term';
// Your top songs and artists are saved on this device and refreshed at most once a day.
// The song pools, suggestions and favorites slider all share them.
const DAY = 24 * 3600 * 1000;
const slimTrack = (t: any) => t && ({
  id: t.id, name: t.name, duration_ms: t.duration_ms, explicit: t.explicit, external_ids: t.external_ids,
  artists: (t.artists ?? []).map((a: any) => ({ id: a.id, name: a.name })),
  album: t.album && { id: t.album.id, name: t.album.name, album_type: t.album.album_type, release_date: t.album.release_date, images: t.album.images },
});
const slimArtist = (a: any) => a && ({ id: a.id, name: a.name, genres: a.genres, images: a.images });

const mem = new Map<string, Promise<any[]>>();
const refreshing = new Map<string, Promise<any[]>>();
function fetchTop(path: string, background: boolean): Promise<any[]> {
  if (refreshing.has(path)) return refreshing.get(path)!;
  // Pages of 50 up to a cap (250 songs, 100 artists): Spotify will keep offering more, but past that
  // it's mostly things you barely play.
  const isArtists = path.includes('/artists');
  const cap = isArtists ? 100 : 250;
  const p = (async () => {
    const all: any[] = [];
    let next: string | null = path;
    while (next && all.length < cap) {
      const r: any = await sp<any>(next, {}, background);
      all.push(...(r?.items ?? []));
      next = r?.next ?? null;
    }
    return all.slice(0, cap);
  })()
    .then(async (raw) => {
      const items = raw.map(isArtists ? slimArtist : slimTrack).filter(Boolean);
      await db.kv.put({ key: path, at: Date.now(), data: items });
      mem.set(path, Promise.resolve(items));
      return items;
    })
    .finally(() => refreshing.delete(path));
  refreshing.set(path, p);
  return p;
}
/**
 * Saved copy if there is one (refreshing it in the background when it's over a day old), otherwise fetch.
 * waitForFresh: when the copy is old, wait for the new one instead (used by the startup preload).
 */
async function cachedTop(path: string, opts: { background?: boolean; waitForFresh?: boolean } = {}): Promise<any[]> {
  const row = await db.kv.get(path).catch(() => undefined);
  const fresh = row && Date.now() - row.at < DAY;
  if (fresh) {
    if (!mem.has(path)) mem.set(path, Promise.resolve(row!.data));
    return mem.get(path)!;
  }
  if (row) {
    const p = fetchTop(path, true);
    if (opts.waitForFresh) return p.catch(() => row.data);
    p.catch(() => undefined);
    return row.data;
  }
  return fetchTop(path, !!opts.background);
}
export type TopOpts = { background?: boolean; waitForFresh?: boolean };
export const topArtists = (range: TimeRange = 'medium_term', o?: TopOpts) => cachedTop(`/me/top/artists?limit=50&offset=0&time_range=${range}`, o);
export const topTracks = (range: TimeRange = 'medium_term', o?: TopOpts) => cachedTop(`/me/top/tracks?limit=50&offset=0&time_range=${range}`, o);

/** An album with its tracks. Album contents don't change, so they're saved for good. */
export async function albumWithTracks(id: string, background = false): Promise<any> {
  const key = `album:${id}`;
  const row = await db.kv.get(key).catch(() => undefined);
  if (row) return row.data;
  const full = await sp<any>(`/albums/${id}`, {}, background);
  let items: any[] = full.tracks?.items ?? [];
  if (full.tracks?.next) items = items.concat(await spAll<any>(full.tracks.next));
  const data = {
    id: full.id, name: full.name, album_type: full.album_type, release_date: full.release_date, images: full.images,
    tracks: { items: items.map((t) => ({ id: t.id, name: t.name, duration_ms: t.duration_ms, explicit: t.explicit, artists: (t.artists ?? []).map((a: any) => ({ id: a.id, name: a.name })) })) },
  };
  await db.kv.put({ key, at: Date.now(), data });
  return data;
}
export const followedArtists = () => spAll<any>('/me/following?type=artist&limit=50');

export async function createPlaylist(name: string, description: string, isPublic: boolean, uris: string[]) {
  const pl = await sp<any>('/me/playlists', { method: 'POST', body: JSON.stringify({ name, description, public: isPublic }) });
  for (let i = 0; i < uris.length; i += 100) {
    await sp(`/playlists/${pl.id}/items`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
  }
  return { id: pl.id as string, url: pl.external_urls?.spotify as string };
}

/** Replaces everything in a playlist you own (used by Refresh). */
export async function replacePlaylistItems(id: string, uris: string[]) {
  await sp(`/playlists/${id}/items`, { method: 'PUT', body: JSON.stringify({ uris: uris.slice(0, 100) }) });
  for (let i = 100; i < uris.length; i += 100) {
    await sp(`/playlists/${id}/items`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
  }
}
