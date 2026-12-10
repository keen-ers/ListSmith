// Everything that decides which songs go in a playlist, shared by the Vibe Builder and by Refresh.
import { withVisibleSubs } from './subvis';
import { db, subcratesOf, type Album, type Artist, type Features, type SavedPlaylist, type Track } from './db';
import { isHoliday, type HolidayMode } from './filters';
import { hitScores } from './hits';
import { loadPool, type PoolRange, type Source } from './listening';
import { replacePlaylistItems } from './spotify';
import { buildPlaylist, inRanges, scoreTrack, type Flow, type Scored, type Vibe } from './vibes';
import { EMPTY, isBlocked, loadBlocked, type Blocked } from './blocks';
import { fitsLanguages, getLanguages } from './language';

export type Settings = {
  source: Source; range: PoolRange;
  crates: string[]; offSubs: string[]; subMode: 'any' | 'strict';
  skipLive: boolean; skipRemix: boolean; holiday: HolidayMode; allowExplicit: boolean;
  vibe: Vibe;
  length: number; byTime: boolean; perArtist: number; spacing: number; hits: number;
  flowOn: boolean; flow: Flow;
  languages?: string[]; // only songs in these languages (unknown language is kept); empty or missing = any
  years?: [number, number] | null; // release years to keep, both ends included; null = any
  fullLength?: boolean; // leave out songs under a minute; missing = on
  strict?: boolean; // every song must be inside every checked range
  minScore?: number; // with strict: how closely a song must match (0.5 loose … 0.7 strict); without strict MIN_SCORE is used
  artists?: string[]; // only these artists (Spotify ids); empty or missing = any. Overrides the crate filter.
};

export const MIN_SCORE = 0.6;
export const STRICT_MIN = 0.5, STRICT_MAX = 0.7;
export const minOf = (s: Pick<Settings, 'minScore' | 'strict'>) =>
  s.strict ? Math.min(STRICT_MAX, Math.max(STRICT_MIN, s.minScore ?? MIN_SCORE)) : MIN_SCORE;

export const crateOfTrack = (t: Track, artists: Map<string, Artist>) => { const a = artists.get(t.artistId); return a ? a.crate || 'No crate' : 'Not in library'; };
export const subsOfTrack = (t: Track, artists: Map<string, Artist>) => { const s = subcratesOf(artists.get(t.artistId)); return s.length ? s : ['Other']; };

/** Songs that pass the crate and song filters, scored against the vibe. */
export function gatherCandidates(tracks: Track[], features: Map<string, Features>, artists: Map<string, Artist>, s: Settings, blocked: Blocked = EMPTY): Scored[] {
  return scoreTracks(filterTracks(tracks, artists, s, blocked), features, s);
}

/** The filter half of gatherCandidates: everything that doesn't depend on the vibe sliders. */
export function filterTracks(tracks: Track[], artists: Map<string, Artist>, s: Settings, blocked: Blocked = EMPTY): Track[] {
  const present = new Set(tracks.map((t) => crateOfTrack(t, artists)));
  const sel = s.crates.filter((c) => present.has(c));
  const shown = sel.length ? new Set(sel) : present;
  const off = new Set(s.offSubs);
  const only = s.artists?.length ? new Set(s.artists) : null;
  return tracks
    .filter((t) => {
      if (only) return only.has(t.artistId); // picked artists replace the crate filters
      const c = crateOfTrack(t, artists);
      if (!shown.has(c)) return false;
      const subs = subsOfTrack(t, artists);
      // "any": keep the artist if at least one of its sub-crates is on. "strict": drop it if any is off.
      return s.subMode === 'any' ? subs.some((sc) => !off.has(`${c}::${sc}`)) : subs.every((sc) => !off.has(`${c}::${sc}`));
    })
    .filter((t) => !isBlocked(t, blocked)) // never-play lists
    .filter((t) => !s.languages?.length || fitsLanguages(t, artists.get(t.artistId), s.languages))
    .filter((t) => !(s.skipLive && t.flags.live) && !(s.skipRemix && t.flags.remix))
    .filter((t) => s.fullLength === false || !(t.durationMs > 0 && t.durationMs < 60_000))
    .filter((t) => s.holiday === 'include' || (s.holiday === 'only') === isHoliday(t))
    .filter((t) => s.allowExplicit || !t.explicit)
    .filter((t) => !s.years || (t.releaseYear >= s.years[0] && t.releaseYear <= s.years[1]));
}

/** The scoring half of gatherCandidates: songs with audio data, scored against the vibe. */
export function scoreTracks(tracks: Track[], features: Map<string, Features>, s: Pick<Settings, 'vibe' | 'strict'>): Scored[] {
  return tracks
    .flatMap((t) => { const f = features.get(t.id); return f && (!s.strict || inRanges(f, s.vibe)) ? [{ track: t, f, score: scoreTrack(f, s.vibe) }] : []; });
}

export type AlbumPick = { album: Album; artistName: string; total: number; fit: number; match: number };

/**
 * Full albums in your library that fit the vibe best as a whole, using the same filters as the playlist.
 * An album ranks on how well its songs match on average and on how many of them clear the bar,
 * so one great song on an otherwise different album doesn't win. At most one album per artist.
 */
export async function closestAlbums(s: Settings, n = 3, onlyArtists?: Set<string>): Promise<AlbumPick[]> {
  const [artists, albums, tracks, feats] = await Promise.all([
    db.artists.toArray(), db.albums.filter((a) => a.albumType === 'album').toArray(),
    db.tracks.toArray(), db.features.where('status').equals('ok').toArray(),
  ]);
  const artistById = new Map(withVisibleSubs(artists).map((a) => [a.id, a]));
  const albumById = new Map(albums.map((a) => [a.id, a]));
  const crates = new Set(s.artists?.length ? [] : s.crates); // checked here too, so a crate with no albums can't fall back to every crate
  // Only albums by artists in the "Pick songs from" source (for example your top artists), when one is set.
  const onAlbums = tracks.filter((t) => { const al = albumById.get(t.albumId); return al && (!onlyArtists || onlyArtists.has(al.artistId)) && (!crates.size || crates.has(crateOfTrack(t, artistById))); });
  // Audio data is stored once per song; copies on other releases borrow it from the kept copy.
  const featById = new Map(feats.map((f) => [f.id, f]));
  const mainByKey = new Map(tracks.filter((t) => t.isMain).map((t) => [t.dupeKey, t.id]));
  const fmap = new Map<string, Features>();
  for (const t of onAlbums) { const f = featById.get(t.id) ?? featById.get(mainByKey.get(t.dupeKey) ?? ''); if (f) fmap.set(t.id, f); }

  const totals = new Map<string, number>();
  onAlbums.forEach((t) => totals.set(t.albumId, (totals.get(t.albumId) ?? 0) + 1));
  const byAlbum = new Map<string, Scored[]>();
  for (const c of gatherCandidates(onAlbums, fmap, artistById, s, await loadBlocked())) {
    byAlbum.set(c.track.albumId, [...(byAlbum.get(c.track.albumId) ?? []), c]);
  }
  const picks: AlbumPick[] = [];
  for (const [id, list] of byAlbum) {
    const total = totals.get(id) ?? list.length;
    if (list.length < 4 || list.length < total * 0.6) continue; // too few songs to judge, or the filters cut most of it
    const mean = list.reduce((a, c) => a + c.score, 0) / list.length;
    const fit = list.filter((c) => c.score >= minOf(s)).length;
    if (fit < Math.max(3, list.length / 2)) continue; // most of the album has to fit, or it isn't a match
    const album = albumById.get(id)!;
    picks.push({ album, artistName: artistById.get(album.artistId)?.name ?? list[0].track.artistNames, total, fit, match: Math.max(0, Math.min(1, 0.6 * mean + 0.4 * (fit / list.length))) });
  }
  picks.sort((a, b) => b.match - a.match);
  const seen = new Set<string>();
  return picks.filter((p) => !seen.has(p.album.artistId) && seen.add(p.album.artistId)).slice(0, n);
}

/** Adds the hit score to candidates that match the vibe (only needed when the slider is off center). */
export async function withHits(cands: Scored[], hits: number, onProgress?: (m: string) => void, minScore = MIN_SCORE): Promise<Scored[]> {
  if (!hits) return cands;
  const good = cands.filter((c) => c.score >= minScore);
  const h = await hitScores(good.map((c) => c.track), onProgress);
  return cands.map((c) => ({ ...c, hit: h.get(c.track.id) ?? 0 }));
}

export function build(cands: Scored[], s: Settings, extra: { pinned?: Scored[]; avoid?: Set<string> } = {}) {
  return buildPlaylist(cands, {
    length: s.length, byTime: s.byTime, perArtist: s.perArtist, spacing: s.spacing, minScore: minOf(s),
    hits: s.hits, flow: s.flowOn ? s.flow : null, ...extra,
  });
}

/** Makes a new version of a saved playlist with the same settings, keeps pinned songs, and replaces it on Spotify. */
export async function refreshPlaylist(p: SavedPlaylist, onProgress: (m: string) => void): Promise<number> {
  // Your current language choice applies to refreshes too, including playlists saved before it existed.
  const s = p.settings && { ...p.settings, languages: getLanguages() };
  if (!s) throw new Error('This playlist was saved before Refresh existed, so its settings are unknown. Make it again in the Vibe Builder and save it.');
  onProgress('Gathering songs…');
  const [artists, libTracks] = await Promise.all([db.artists.toArray(), db.tracks.where('isMain').equals(1).toArray()]);
  const artistById = new Map(withVisibleSubs(artists).map((a) => [a.id, a]));
  let tracks = libTracks;
  if (s.source !== 'crates') {
    const seen = new Set<string>();
    tracks = (await loadPool(s.source, s.range, onProgress, true)).tracks.filter((t) => !seen.has(t.id) && seen.add(t.id));
  }
  const pinnedIds = p.pinned ?? [];
  const extraPinned = pinnedIds.filter((id) => !tracks.some((t) => t.id === id));
  const pinnedTracks = (await db.tracks.bulkGet(extraPinned)).filter(Boolean) as Track[];
  const feats = await db.features.bulkGet([...tracks, ...pinnedTracks].map((t) => t.id));
  const features = new Map(feats.filter((f) => f?.status === 'ok').map((f) => [f!.id, f!]));

  const blocked = await loadBlocked();
  let cands = gatherCandidates(tracks, features, artistById, s, blocked);
  cands = await withHits(cands, s.hits, onProgress, minOf(s));
  const byId = new Map(cands.map((c) => [c.track.id, c]));
  const pinned = pinnedIds.filter((id) => !blocked.songs.has(id)).flatMap((id) => {
    if (byId.has(id)) return [byId.get(id)!];
    const t = pinnedTracks.find((x) => x.id === id) ?? tracks.find((x) => x.id === id);
    const f = features.get(id);
    return t && f ? [{ track: t, f, score: 1 }] : [];
  });
  const list = build(cands, s, { pinned, avoid: new Set(p.trackIds) });
  if (!list.length) throw new Error('No songs match these settings any more.');
  onProgress('Updating the playlist on Spotify…');
  await replacePlaylistItems(p.spotifyId, list.map((x) => `spotify:track:${x.track.id}`));
  await db.playlists.update(p.id, { trackIds: list.map((x) => x.track.id), refreshedAt: Date.now(), refreshError: undefined });
  // A cover made in the cover designer can be redrawn with the new songs' album covers.
  if (p.design?.redraw) await import('../cover/save').then((m) => m.redrawAfterRefresh(p, list.map((x) => x.track.id))).catch(() => undefined);
  onProgress('');
  return list.length;
}
