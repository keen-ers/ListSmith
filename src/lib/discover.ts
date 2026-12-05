// Discovery: artists like the ones in your library that you haven't added yet.
// Spotify no longer gives apps "related artists", so this uses Deezer's (free, no key, called from
// the browser like the previews). Each of your artists is looked up on Deezer by name, its related
// artists are pooled, and the ones that show up for several of yours rank first.
import { db, type Artist } from './db';
import { deezer } from './deezer';
import { loadBlocked } from './blocks';
import { searchArtists } from './spotify';
import { load, store } from './persist';

export type Find = {
  name: string; key: string; dzId: number; image?: string; fans?: number;
  because: string[]; // your artists it's like
  score: number;
};

const HIDDEN = 'listsmith.discover.hidden'; // names you said no to (syncs, so other devices skip them too)
const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');

export const hiddenFinds = () => new Set(load<string[]>(HIDDEN, []));
export function hideFind(name: string) { store(HIDDEN, [...new Set([...load<string[]>(HIDDEN, []), key(name)])]); }
export function unhideAll() { store(HIDDEN, []); }

/** Deezer's id for one of your artists, remembered on this device. */
async function deezerId(a: Artist): Promise<number | null> {
  const k = `dz.artist.${a.id}`;
  const hit = await db.kv.get(k);
  if (hit) return hit.data;
  const r = await deezer(`/search/artist?q=${encodeURIComponent(a.name)}&limit=5`);
  const exact = (r?.data ?? []).find((x: any) => key(x.name) === key(a.name));
  const id = exact?.id ?? null;
  await db.kv.put({ key: k, at: Date.now(), data: id });
  return id;
}

/** Up to `seeds` of your artists (from one crate, or all), mixing your biggest artists with a few random ones. */
function pickSeeds(artists: Artist[], crate: string, seeds: number): Artist[] {
  const pool = artists.filter((a) => a.importStatus === 'done' && (!crate || a.crate === crate));
  const big = [...pool].sort((a, b) => (b.trackCount ?? 0) - (a.trackCount ?? 0));
  const top = big.slice(0, Math.ceil(seeds / 2));
  const rest = big.slice(top.length).sort(() => Math.random() - 0.5).slice(0, seeds - top.length);
  return [...top, ...rest];
}

export async function discover(crate: string, onMsg: (m: string) => void, seeds = 16): Promise<Find[]> {
  const artists = await db.artists.toArray();
  const have = new Set(artists.map((a) => key(a.name)));
  const blocked = await loadBlocked();
  const hidden = hiddenFinds();
  const picked = pickSeeds(artists, crate, seeds);
  if (!picked.length) throw new Error(crate ? `No imported artists in ${crate} yet.` : 'Import a few artists first.');
  const found = new Map<string, Find>();
  for (const [i, a] of picked.entries()) {
    onMsg(`Looking for artists like ${a.name} (${i + 1} of ${picked.length})…`);
    const id = await deezerId(a).catch(() => null);
    if (!id) continue;
    const rel = await deezer(`/artist/${id}/related?limit=25`).catch(() => null);
    for (const [rank, r] of (rel?.data ?? []).entries()) {
      const k = key(r.name);
      if (!k || have.has(k) || hidden.has(k) || blocked.artistNames.has(r.name.toLowerCase())) continue;
      const f: Find = found.get(k) ?? { name: r.name, key: k, dzId: r.id, image: r.picture_medium, fans: r.nb_fan, because: [], score: 0 };
      f.score += 1 - rank / 30; // near the top of their list counts more
      if (!f.because.includes(a.name)) f.because.push(a.name);
      found.set(k, f);
    }
  }
  // Liked by several of your artists first; then a little lift for artists with more listeners.
  return [...found.values()]
    .map((f) => ({ ...f, score: f.score + Math.log10((f.fans ?? 0) + 10) * 0.05 }))
    .sort((a, b) => b.score - a.score).slice(0, 24);
}

/** The Spotify artist for a find, by exact name if possible. */
export async function spotifyArtistFor(f: Find): Promise<any> {
  const r = await searchArtists(f.name);
  const items: any[] = r?.items ?? [];
  const hit = items.find((a) => key(a.name) === f.key) ?? items[0];
  if (!hit) throw new Error(`Couldn't find ${f.name} on Spotify.`);
  return hit;
}

let audio: HTMLAudioElement | null = null;
/** Plays 30 seconds of the artist's top song on Deezer, or stops it. Returns the song title, or null when stopped. */
export async function sample(f: Find): Promise<string | null> {
  if (audio && audio.dataset.artist === f.key && !audio.paused) { audio.pause(); return null; }
  audio?.pause();
  const top = await deezer(`/artist/${f.dzId}/top?limit=3`);
  const t = (top?.data ?? []).find((x: any) => x.preview);
  if (!t) throw new Error(`No sample found for ${f.name}.`);
  audio = new Audio(t.preview); audio.dataset.artist = f.key; audio.volume = 0.8;
  await audio.play();
  return t.title;
}
export const stopSample = () => { audio?.pause(); };
