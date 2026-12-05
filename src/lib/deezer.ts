// Deezer, called straight from the browser. Its API doesn't allow normal cross-site requests,
// but it officially supports JSONP (output=jsonp), which does work. Preview MP3s can be fetched directly.
import { Queue } from './queue';

const q = new Queue('Deezer', 120); // Deezer allows about 50 requests per 5 seconds
let n = 0;

function jsonp(path: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const cb = `__dz${Date.now().toString(36)}${n++}`;
    const s = document.createElement('script');
    const done = () => { clearTimeout(timer); delete (window as any)[cb]; s.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error('Deezer timed out')); }, 15000);
    (window as any)[cb] = (data: any) => { done(); resolve(data); };
    s.onerror = () => { done(); reject(new Error('Deezer unreachable')); };
    s.src = `https://api.deezer.com${path}${path.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
    document.head.appendChild(s);
  });
}

/** One Deezer call. Returns null when Deezer has no such item. */
export function deezer(path: string, background = false): Promise<any> {
  return q.run(
    // Error code 4 is Deezer's "too many requests"; shown to the queue as a 429 so it slows down.
    async () => { const d = await jsonp(path); return new Response(JSON.stringify(d), { status: d?.error?.code === 4 ? 429 : 200 }); },
    async (r) => { const d = await r.json(); return d?.error ? null : d; },
    background,
  );
}

export const norm = (s: string) =>
  s.toLowerCase().replace(/\s*[-(\[].*?(remaster|version|edit|mono|stereo|deluxe|demo|feat|ft\.|with |radio|single|explicit|clean).*$/i, '').replace(/[^a-z0-9]/g, '');
const kind = (s: string) => `${/\blive\b/i.test(s)}${/remix|mix\)/i.test(s)}${/acoustic/i.test(s)}`;

export type SongRef = { isrc?: string; artist: string; title: string; ms?: number };

/**
 * Finds a song on Deezer: by ISRC first, then by search. A search hit only counts when the artist,
 * title, kind of version (live, remix, acoustic) and length (within 4 s) all match.
 */
export async function findTrack(s: SongRef, background = false): Promise<any | null> {
  // An ISRC can point at a copy that isn't playable in your country (readable: false, no preview);
  // then a search usually finds a playable copy. The unplayable one is the last resort.
  let byIsrc: any = null;
  if (s.isrc) {
    byIsrc = await deezer(`/track/isrc:${encodeURIComponent(s.isrc)}`, background);
    if (byIsrc?.id && byIsrc.preview) return byIsrc;
    if (byIsrc?.id && !s.artist && byIsrc.artist?.name) s = { ...s, artist: byIsrc.artist.name, title: s.title || byIsrc.title };
  }
  if (!s.artist || !s.title) return byIsrc?.id ? byIsrc : null;
  const a = norm(s.artist), ms = s.ms ?? 0;
  const pick = (list: any[]) => list.find((x: any) =>
    norm(x.title) === norm(s.title) && kind(x.title) === kind(s.title) && (!ms || Math.abs(x.duration * 1000 - ms) <= 4000)
    && (!a || norm(String(x.artist?.name ?? '')) === a));
  // The strict search often comes back empty, so a plain search is the backup.
  let hit = pick((await deezer(`/search?limit=10&q=${encodeURIComponent(`artist:"${s.artist}" track:"${s.title}"`)}`, background))?.data ?? []);
  if (!hit) hit = pick((await deezer(`/search?limit=15&q=${encodeURIComponent(`${s.artist} ${s.title}`)}`, background))?.data ?? []);
  return hit ? deezer(`/track/${hit.id}`, background) : byIsrc?.id ? byIsrc : null; // the full track has the BPM
}

/** The 30-second preview's audio. Preview links expire, so pass a freshly looked-up track. */
export async function previewBytes(track: any): Promise<ArrayBuffer | null> {
  if (!track?.preview) return null;
  const r = await fetch(track.preview).catch(() => null);
  return r?.ok ? r.arrayBuffer() : null;
}
