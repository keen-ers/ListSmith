// Song pools based on what you actually listen to (Spotify "top items").
import { db, type Features, type Track } from './db';
import { albumWithTracks, topArtists, topTracks, type TimeRange } from './spotify';
import { audioFeatures, BATCH_SIZE } from './reccobeats';

export type Source = 'crates' | 'topTracks' | 'topArtists' | 'topAlbums';
export const SOURCE_LABELS: Record<Source, string> = {
  crates: 'My crates', topTracks: 'My top songs', topArtists: 'My top artists', topAlbums: 'My top albums',
};
export type PoolRange = TimeRange | 'all';
export const RANGE_LABELS: Record<PoolRange, string> = {
  short_term: 'Last 4 weeks', medium_term: 'Last 6 months', long_term: 'Last year', all: 'All time ranges',
};

export type Pool = { tracks: Track[]; note?: string; missingArtists?: any[] };
const cache = new Map<string, Promise<Pool>>(); // shared, so the preload and the screen never load the same list twice

function toTrack(t: any, album?: any): Track {
  const al = album ?? t.album;
  const artistId = t.artists?.[0]?.id ?? '';
  return {
    id: t.id, isrc: t.external_ids?.isrc, name: t.name, artistId,
    artistNames: (t.artists ?? []).map((a: any) => a.name).join(', '), albumId: al?.id ?? '', albumName: al?.name ?? '',
    imageUrl: al?.images?.[1]?.url ?? al?.images?.[0]?.url, releaseYear: parseInt(String(al?.release_date ?? '').slice(0, 4)) || 0,
    durationMs: t.duration_ms, dupeKey: `${artistId}:${t.name.toLowerCase()}`, isMain: 1, explicit: !!t.explicit,
    flags: { live: /\blive\b/i.test(t.name), remix: /remix|mix\)/i.test(t.name), acoustic: /acoustic/i.test(t.name) },
  };
}

/** Fetches and caches audio features for any of these tracks that don't have them yet. */
export async function ensureFeatures(ids: string[], onProgress?: (m: string) => void, background = false) {
  const have = new Set((await db.features.bulkGet(ids)).filter(Boolean).map((f) => f!.id));
  const need = [...new Set(ids.filter((id) => !have.has(id)))];
  for (let i = 0; i < need.length; i += BATCH_SIZE) {
    onProgress?.(`Getting audio features ${Math.min(i + BATCH_SIZE, need.length)} of ${need.length}…`);
    const batch = need.slice(i, i + BATCH_SIZE);
    const got = await audioFeatures(batch, background);
    await db.features.bulkPut(batch.map((id): Features => {
      const f = got.get(id);
      return f ? { id, status: 'ok', acousticness: f.acousticness, danceability: f.danceability, energy: f.energy,
        instrumentalness: f.instrumentalness, liveness: f.liveness, loudness: f.loudness, speechiness: f.speechiness,
        tempo: f.tempo, valence: f.valence, key: f.key, mode: f.mode, isrc: f.isrc, fetchedAt: Date.now() }
        : { id, status: 'missing', fetchedAt: Date.now() };
    }));
  }
}

/** refresh: rebuild from saved data (e.g. after importing artists). background: low priority, for the startup preload. */
export async function loadPool(source: Exclude<Source, 'crates'>, range: PoolRange, onProgress?: (m: string) => void, refresh = false, background = false): Promise<Pool> {
  const key = `${source}:${range}`;
  if (!refresh && cache.has(key)) return cache.get(key)!;
  const p = buildPool(source, range, onProgress, background);
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

const ALL: TimeRange[] = ['short_term', 'medium_term', 'long_term'];
/** Top songs or artists for one range, or all three combined without duplicates. */
async function tops(kind: 'tracks' | 'artists', range: PoolRange, o: { background: boolean }): Promise<any[]> {
  const get = kind === 'tracks' ? topTracks : topArtists;
  if (range !== 'all') return get(range, o);
  const seen = new Set<string>();
  const out: any[] = [];
  for (const r of ALL) for (const x of await get(r, o)) if (x?.id && !seen.has(x.id)) { seen.add(x.id); out.push(x); }
  return out;
}

async function buildPool(source: Exclude<Source, 'crates'>, range: PoolRange, onProgress: ((m: string) => void) | undefined, background: boolean): Promise<Pool> {
  const o = { background };
  let pool: Pool;

  if (source === 'topTracks') {
    onProgress?.('Loading your top songs from Spotify…');
    const tracks = (await tops('tracks', range, o)).filter((t) => t?.id).map((t) => toTrack(t));
    await ensureFeatures(tracks.map((t) => t.id), onProgress, background);
    pool = { tracks, note: `${tracks.length} of your most-played songs${range === 'all' ? ' across all time ranges' : ''}.` };
  } else if (source === 'topArtists') {
    onProgress?.('Loading your top artists from Spotify…');
    const artists = await tops('artists', range, o);
    const ids = new Set(artists.map((a) => a.id));
    const imported = new Set((await db.artists.bulkGet([...ids])).filter((a) => a?.importStatus === 'done').map((a) => a!.id));
    const tracks = (await db.tracks.where('isMain').equals(1).toArray()).filter((t) => imported.has(t.artistId));
    const missingArtists = artists.filter((a) => !imported.has(a.id));
    pool = { tracks, missingArtists, note: `Every imported song by ${imported.size} of your ${artists.length} top artists.` };
  } else {
    // Spotify has no "top albums", so rank albums by how many of your top songs are on them.
    onProgress?.('Finding your top albums…');
    const top = range === 'all' || range === 'long_term' ? await tops('tracks', range, o) : [...(await topTracks(range, o)), ...(await topTracks('long_term', o))];
    const counts = new Map<string, { album: any; n: number }>();
    for (const t of top.filter((t) => t?.album?.album_type === 'album')) {
      const c = counts.get(t.album.id) ?? { album: t.album, n: 0 };
      c.n++; counts.set(t.album.id, c);
    }
    const albums = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 15);
    const tracks: Track[] = [];
    for (const [i, { album }] of albums.entries()) {
      const local = await db.tracks.where('albumId').equals(album.id).toArray();
      if (local.length) { tracks.push(...local); continue; }
      onProgress?.(`Loading album ${i + 1} of ${albums.length} (${album.name})…`);
      const full = await albumWithTracks(album.id, background);
      tracks.push(...(full.tracks?.items ?? []).map((t: any) => toTrack(t, full)));
    }
    await ensureFeatures(tracks.map((t) => t.id), onProgress, background);
    pool = { tracks, note: `Songs from your ${albums.length} most-played albums: ${albums.slice(0, 5).map((a) => a.album.name).join(', ')}${albums.length > 5 ? '…' : ''}` };
  }
  return pool;
}

const RANGE_KEY = 'listsmith.lastRange';
export const lastRange = (): PoolRange => { try { return (localStorage.getItem(RANGE_KEY) as PoolRange) || 'medium_term'; } catch { return 'medium_term'; } };
export const rememberRange = (r: PoolRange) => { try { localStorage.setItem(RANGE_KEY, r); } catch { /* private mode */ } };

/**
 * Runs quietly after the app opens: brings your top songs and artists (all 3 ranges) and your
 * top albums (the range you last used) up to date, at most once a day, so those lists open instantly.
 * Everything here waits its turn behind anything you're doing on screen.
 */
export async function preloadPools() {
  const ranges: TimeRange[] = ['short_term', 'medium_term', 'long_term'];
  for (const r of ranges) {
    await topTracks(r, { background: true, waitForFresh: true });
    await topArtists(r, { background: true, waitForFresh: true });
  }
  for (const r of ranges) await loadPool('topTracks', r, undefined, false, true);
  await loadPool('topAlbums', lastRange(), undefined, false, true);
}
