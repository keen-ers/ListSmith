import { Queue } from './queue';

// Called straight from the browser; ReccoBeats allows cross-site requests.
export const RB = 'https://api.reccobeats.com/v1';
const q = new Queue('ReccoBeats', 250);
export const BATCH_SIZE = 40; // Tested: 40 works, 50 returns HTTP 400.

export interface RBFeatures {
  id: string; href?: string; isrc?: string; key?: number; mode?: number;
  acousticness: number; danceability: number; energy: number; instrumentalness: number;
  liveness: number; loudness: number; speechiness: number; tempo: number; valence: number;
}

/** Returns features keyed by Spotify track id. Tracks ReccoBeats doesn't know are simply absent. */
/** background: wait until nothing on screen needs ReccoBeats, so library clean-up never slows you down. */
export async function audioFeatures(spotifyIds: string[], background = false): Promise<Map<string, RBFeatures>> {
  if (background) await q.idle();
  const json = await q.run(
    () => fetch(`${RB}/audio-features?ids=${spotifyIds.join(',')}`, { headers: { Accept: 'application/json' } }),
    async (res) => {
      if (res.status === 404) return { content: [] };
      if (!res.ok) throw new Error(`ReccoBeats ${res.status}: ${await res.text()}`);
      return res.json();
    },
    background,
  );
  const out = new Map<string, RBFeatures>();
  const items: RBFeatures[] = json.content ?? [];
  items.forEach((f, i) => {
    // href looks like https://open.spotify.com/track/<spotifyId>
    const sid = f.href?.match(/track\/([A-Za-z0-9]+)/)?.[1] ?? (items.length === spotifyIds.length ? spotifyIds[i] : undefined);
    if (sid) out.set(sid, f);
  });
  return out;
}

/** Any ReccoBeats GET (path after /v1). Returns null for 404. */
export function rb<T = any>(path: string): Promise<T | null> {
  return q.run(
    () => fetch(`${RB}${path}`, { headers: { Accept: 'application/json' } }),
    async (res) => {
      if (res.status === 404) return null;
      if (!res.ok) throw Object.assign(new Error(`ReccoBeats ${res.status}: ${(await res.text()).slice(0, 200)}`), { status: res.status });
      return res.json();
    },
  );
}

export const spotifyIdIn = (href: unknown, kind: 'artist' | 'album' | 'track') =>
  typeof href === 'string' ? href.match(new RegExp(`${kind}/([A-Za-z0-9]{22})`))?.[1] : undefined;

/** All pages of a ReccoBeats list. Page size and limits aren't documented, so this stays defensive. */
export async function rbAll(path: string, maxPages = 20): Promise<any[]> {
  const out: any[] = [];
  const seen = new Set<string>();
  let size = 50;
  for (let page = 0; page < maxPages; page++) {
    let r: any;
    try {
      r = await rb(`${path}${path.includes('?') ? '&' : '?'}size=${size}&page=${page}`);
    } catch (e: any) {
      if (e.status === 400 && page === 0 && size > 20) { size = 20; page--; continue; } // too big a page
      throw e;
    }
    const items: any[] = r?.content ?? (Array.isArray(r) ? r : []);
    const fresh = items.filter((x) => x?.id && !seen.has(x.id) && seen.add(x.id));
    out.push(...fresh);
    if (items.length < size || !fresh.length) break;
  }
  return out;
}

/** Raw call, for the Diagnostics page. */
export async function rawAudioFeatures(ids: string[]) {
  const res = await fetch(`${RB}/audio-features?ids=${ids.join(',')}`);
  return { status: res.status, body: await res.text() };
}
