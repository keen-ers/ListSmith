import { db, type Album, type Artist, type Track } from './db';
import { sp, spAll, spotifyLimitedUntil } from './spotify';
import { audioFeatures, BATCH_SIZE, rb, rbAll, spotifyIdIn } from './reccobeats';
import { RateLimitError } from './queue';
import { estimateMissing } from './estimate';
import { fillFromCopies } from './copies';
import { fillFromClips } from './clip';
import { autoFillGenres } from './genres';

export type Progress = (msg: string) => void;

export async function addArtist(a: any, crate = '') {
  const existing = await db.artists.get(a.id);
  if (existing) return existing;
  const artist: Artist = {
    id: a.id, name: a.name, imageUrl: a.images?.[a.images.length - 1]?.url ?? a.images?.[0]?.url,
    spotifyGenres: a.genres ?? [], crate: crate || guessCrate(a.genres ?? []), importStatus: 'new',
  };
  // A guessed crate counts as auto-filled, so the genre lookup after import can still improve it.
  if (!crate && artist.crate) artist.autoGenre = { crate: artist.crate };
  await db.artists.put(artist);
  return artist;
}

function guessCrate(genres: string[]): string {
  const g = genres.join(' ');
  if (/christian|worship|gospel|\bccm\b|praise/.test(g)) return 'Christian';
  if (/country|americana|bluegrass/.test(g)) return 'Country';
  if (/hip hop|rap|trap/.test(g)) return 'Hip-Hop';
  if (/rock|grunge|punk/.test(g)) return 'Rock';
  if (/pop/.test(g)) return 'Pop';
  if (/r&b|soul/.test(g)) return 'R&B';
  return '';
}

/** "Song - 2011 Remaster", "Song (feat. X)" and "Song" all become "song". */
export const norm = (s: string) =>
  s.toLowerCase()
    .replace(/\s*[-(\[].*?(remaster|version|edit|mono|stereo|deluxe|demo|feat|ft\.|with |radio|single|explicit|clean).*$/i, '')
    .replace(/[^a-z0-9]/g, '');

/** "Album (Deluxe Edition)" and "Album" become the same key. */
const normAlbum = (s: string) =>
  s.toLowerCase()
    .replace(/\s*[-(\[].*?(deluxe|expanded|edition|remaster|anniversary|bonus|version|special|complete).*$/i, '')
    .replace(/[^a-z0-9]/g, '');

const LIVE_RELEASE = /\blive (at|from|in|on)\b|[(\[]live[)\]]|- live\b|\blive edition\b|\bunplugged\b/i;

/**
 * Phase 1 (Spotify): pick the releases worth fetching, fetch them, dedupe.
 * Saves calls by skipping live albums, keeping only the biggest edition of each album,
 * and skipping singles whose songs are already on an album.
 */
export async function importReleases(artistId: string, onProgress: Progress) {
  const artist = await db.artists.get(artistId);
  if (!artist) return;
  await db.artists.update(artistId, { importStatus: 'importing', importError: undefined });
  try {
    if (Date.now() < spotifyLimitedUntil()) return await releasesFromRecco(artist, onProgress);
    try {
      await releasesFromSpotify(artist, onProgress);
    } catch (e) {
      if (!(e instanceof RateLimitError)) throw e;
      // Spotify's allowance for this app is used up (new developer apps get a small one).
      // ReccoBeats knows most of the same songs, with their Spotify IDs, so carry on from there.
      onProgress(`${artist.name}: Spotify is limiting requests, so getting the songs from ReccoBeats instead…`);
      await releasesFromRecco(artist, onProgress);
    }
  } catch (e: any) {
    await db.artists.update(artistId, { importStatus: 'error', importError: e.message });
    throw e;
  }
}

async function releasesFromSpotify(artist: Artist, onProgress: Progress) {
  const artistId = artist.id;
  {
    onProgress(`${artist.name}: listing releases…`);
    const releases = (await spAll<any>(`/artists/${artistId}/albums?include_groups=album,single&limit=50`))
      .filter((r) => !LIVE_RELEASE.test(r.name));
    const known = new Set((await db.albums.where('artistId').equals(artistId).toArray()).map((a) => a.id));

    // Albums: one per normalized title, the edition with the most tracks.
    const bestAlbum = new Map<string, any>();
    for (const r of releases.filter((r) => r.album_type === 'album')) {
      const k = normAlbum(r.name);
      const cur = bestAlbum.get(k);
      if (!cur || r.total_tracks > cur.total_tracks) bestAlbum.set(k, r);
    }
    const albums = [...bestAlbum.values()];
    const singles = releases.filter((r) => r.album_type !== 'album');

    const titles = new Set((await db.tracks.where('artistId').equals(artistId).toArray()).map((t) => norm(t.name)));
    let skipped = 0;
    const skippedSingles: Album[] = [];
    const toFetch = albums.filter((r) => !known.has(r.id));
    let done = 0;

    const fetchRelease = async (r: any) => {
      done++;
      onProgress(`${artist.name}: release ${done} (${r.name})`);
      const full = await sp<any>(`/albums/${r.id}`); // includes the first 50 tracks
      let items: any[] = full.tracks?.items ?? [];
      if (full.tracks?.next) items = items.concat(await spAll<any>(full.tracks.next));
      const year = parseInt(String(full.release_date).slice(0, 4)) || 0;
      const album: Album = {
        id: full.id, artistId, name: full.name, albumType: full.album_type, releaseDate: full.release_date,
        imageUrl: full.images?.[1]?.url ?? full.images?.[0]?.url,
      };
      const tracks: Track[] = items
        .filter((t) => t.artists?.some((a: any) => a.id === artistId))
        .map((t) => ({
          id: t.id, isrc: t.external_ids?.isrc, name: t.name, artistId,
          artistNames: t.artists.map((a: any) => a.name).join(', '), albumId: full.id, albumName: full.name,
          imageUrl: album.imageUrl, releaseYear: year, durationMs: t.duration_ms,
          dupeKey: `${artistId}:${norm(t.name)}`, isMain: 0, explicit: !!t.explicit,
          flags: { live: /\blive\b/i.test(t.name), remix: /remix|mix\)/i.test(t.name), acoustic: /acoustic/i.test(t.name) },
        }));
      tracks.forEach((t) => titles.add(norm(t.name)));
      await db.transaction('rw', db.albums, db.tracks, async () => {
        await db.albums.put(album);
        await db.tracks.bulkPut(tracks);
      });
    };

    for (const r of toFetch) await fetchRelease(r);
    // Singles and EPs: only fetch ones that might have a song we don't have yet.
    for (const r of singles) {
      if (known.has(r.id)) continue;
      if (r.total_tracks <= 3 && titles.has(norm(r.name))) {
        // Not fetched, but remember the release: knowing a song came out as a single helps the hits slider.
        skippedSingles.push({ id: r.id, artistId, name: r.name, albumType: r.album_type, releaseDate: r.release_date, imageUrl: r.images?.[1]?.url ?? r.images?.[0]?.url });
        skipped++; continue;
      }
      await fetchRelease(r);
    }

    if (skippedSingles.length) await db.albums.bulkPut(skippedSingles);
    await dedupe(artistId);
    onProgress(`${artist.name}: songs saved (${done} releases fetched, ${skipped} duplicate singles skipped).`);
  }
}

// ---------- ReccoBeats backup ----------
// ReccoBeats has its own copy of artists, albums and songs, each with a link to Spotify. It has no
// explicit flag, track numbers or album art, so those stay blank (explicit can be filled in later
// from Settings once Spotify allows it again). Only songs ReccoBeats knows come through, which is
// about the same set that has audio data anyway.
async function releasesFromRecco(artist: Artist, onProgress: Progress) {
  const artistId = artist.id;
  onProgress(`${artist.name}: finding the artist on ReccoBeats…`);
  const found = await rb<any>(`/artist?ids=${artistId}`);
  const list: any[] = found?.content ?? [];
  const rbArtist = list.find((a) => spotifyIdIn(a.href, 'artist') === artistId) ?? list[0];
  if (!rbArtist?.id) throw new Error(`Spotify is limiting requests right now and ReccoBeats doesn't know ${artist.name}. Try this artist again later.`);

  onProgress(`${artist.name}: listing releases (ReccoBeats)…`);
  const releases = (await rbAll(`/artist/${rbArtist.id}/album`))
    .map((a) => ({
      rid: String(a.id), id: spotifyIdIn(a.href, 'album') ?? `rb:${a.id}`, name: String(a.albumTitle ?? a.name ?? ''),
      type: typeof a.albumType === 'string' ? a.albumType : undefined, releaseDate: String(a.releaseDate ?? ''),
    }))
    .filter((r) => r.name && !LIVE_RELEASE.test(r.name));
  const known = new Set((await db.albums.where('artistId').equals(artistId).toArray()).map((a) => a.id));
  const titles = new Set((await db.tracks.where('artistId').equals(artistId).toArray()).map((t) => norm(t.name)));

  // ReccoBeats doesn't say how many songs a release has, so fetch the song lists first, then decide.
  const fetched: { r: (typeof releases)[number]; tracks: Track[]; album: Album }[] = [];
  let n = 0;
  for (const r of releases.filter((r) => !known.has(r.id))) {
    onProgress(`${artist.name}: release ${++n} of ${releases.length} (${r.name})`);
    const items = await rbAll(`/album/${r.rid}/track`, 5);
    const year = parseInt(r.releaseDate.slice(0, 4)) || 0;
    const album: Album = { id: r.id, artistId, name: r.name, albumType: r.type ?? (items.length >= 6 ? 'album' : 'single'), releaseDate: r.releaseDate, imageUrl: artist.imageUrl };
    const tracks: Track[] = items
      .filter((t) => !t.artists?.length || t.artists.some((a: any) => a.id === rbArtist.id || spotifyIdIn(a.href, 'artist') === artistId))
      .flatMap((t) => {
        const id = spotifyIdIn(t.href, 'track');
        const name = String(t.trackTitle ?? t.name ?? '');
        if (!id || !name) return [];
        return [{
          id, isrc: t.isrc || undefined, name, artistId,
          artistNames: t.artists?.length ? t.artists.map((a: any) => a.name).join(', ') : artist.name,
          albumId: r.id, albumName: r.name, imageUrl: artist.imageUrl, releaseYear: year, durationMs: Number(t.durationMs) || 0,
          dupeKey: `${artistId}:${norm(name)}`, isMain: 0 as const,
          flags: { live: /\blive\b/i.test(name), remix: /remix|mix\)/i.test(name), acoustic: /acoustic/i.test(name) },
        }];
      });
    if (tracks.length) fetched.push({ r, tracks, album });
  }

  // Same rules as the Spotify import: the biggest edition of each album, and singles only when they add a song.
  const best = new Map<string, (typeof fetched)[number]>();
  for (const f of fetched.filter((f) => f.album.albumType === 'album')) {
    const k = normAlbum(f.r.name);
    if (!best.has(k) || f.tracks.length > best.get(k)!.tracks.length) best.set(k, f);
  }
  const keep = [...best.values()];
  keep.forEach((f) => f.tracks.forEach((t) => titles.add(norm(t.name))));
  const skippedSingles: Album[] = [];
  for (const f of fetched.filter((f) => f.album.albumType !== 'album')) {
    if (f.tracks.length <= 3 && f.tracks.every((t) => titles.has(norm(t.name)))) { skippedSingles.push(f.album); continue; }
    f.tracks.forEach((t) => titles.add(norm(t.name)));
    keep.push(f);
  }
  await db.transaction('rw', db.albums, db.tracks, async () => {
    await db.albums.bulkPut([...keep.map((f) => f.album), ...skippedSingles]);
    await db.tracks.bulkPut(keep.flatMap((f) => f.tracks));
  });
  await dedupe(artistId);
  onProgress(`${artist.name}: songs saved from ReccoBeats (${keep.length} releases, ${skippedSingles.length} duplicate singles skipped).`);
}

/** Phase 2 (ReccoBeats): audio features for every main track that doesn't have them yet. */
export async function importFeatures(artistId: string, onProgress: Progress) {
  const artist = await db.artists.get(artistId);
  if (!artist) return;
  try {
    const mains = await db.tracks.where({ artistId, isMain: 1 }).toArray();
    const have = new Set((await db.features.bulkGet(mains.map((t) => t.id))).filter(Boolean).map((f) => f!.id));
    const need = mains.filter((t) => !have.has(t.id)).map((t) => t.id);
    for (let i = 0; i < need.length; i += BATCH_SIZE) {
      onProgress(`${artist.name}: audio features ${Math.min(i + BATCH_SIZE, need.length)} of ${need.length}`);
      const batch = need.slice(i, i + BATCH_SIZE);
      const got = await audioFeatures(batch);
      await db.features.bulkPut(batch.map((id) => {
        const f = got.get(id);
        return f
          ? { id, status: 'ok' as const, acousticness: f.acousticness, danceability: f.danceability, energy: f.energy,
              instrumentalness: f.instrumentalness, liveness: f.liveness, loudness: f.loudness,
              speechiness: f.speechiness, tempo: f.tempo, valence: f.valence, key: f.key, mode: f.mode, isrc: f.isrc,
              fetchedAt: Date.now() }
          : { id, status: 'missing' as const, fetchedAt: Date.now() };
      }));
      // Spotify's album data has no ISRC, but ReccoBeats does. Copy it onto the track for dedupe.
      const withIsrc = batch.flatMap((id) => { const isrc = got.get(id)?.isrc; return isrc ? [{ key: id, changes: { isrc } }] : []; });
      if (withIsrc.length) await db.tracks.bulkUpdate(withIsrc);
    }
    await dedupeByIsrc(artistId);
    await fillFromCopies([artistId], (m) => onProgress(`${artist.name}: ${m}`));
    const estimated = await estimateMissing([artistId]);

    const finalMains = await db.tracks.where({ artistId, isMain: 1 }).toArray();
    const featureCount = (await db.features.bulkGet(finalMains.map((t) => t.id))).filter((f) => f?.status === 'ok').length;
    await db.artists.update(artistId, { importStatus: 'done', importedAt: Date.now(), trackCount: finalMains.length, featureCount });
    onProgress(`${artist.name}: done. ${finalMains.length} songs, ${featureCount} with audio features${estimated ? ` (${estimated} estimated from their album)` : ''}.`);
    // Songs still without measured data get a preview analyzed, in the background.
    if (featureCount < finalMains.length || estimated) fillFromClips([artistId]).catch(() => 0);
  } catch (e: any) {
    await db.artists.update(artistId, { importStatus: 'error', importError: e.message });
    throw e;
  }
}

/** The same song appears on singles, albums and deluxe editions. Keep the earliest album copy. */
async function dedupe(artistId: string) {
  const tracks = await db.tracks.where('artistId').equals(artistId).toArray();
  const albums = new Map((await db.albums.where('artistId').equals(artistId).toArray()).map((a) => [a.id, a]));
  const rank = (t: Track) => {
    const a = albums.get(t.albumId);
    return `${a?.albumType === 'album' ? 0 : 1}${a?.releaseDate ?? '9'}`;
  };
  const groups = new Map<string, Track[]>();
  for (const t of tracks) groups.set(t.dupeKey, [...(groups.get(t.dupeKey) ?? []), t]);
  const updates: Track[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => rank(a).localeCompare(rank(b)));
    g.forEach((t, i) => updates.push({ ...t, isMain: i === 0 ? 1 : 0 }));
  }
  await db.tracks.bulkPut(updates);
}

/** Catches copies with different titles but the same recording (same ISRC). */
async function dedupeByIsrc(artistId: string) {
  const mains = await db.tracks.where({ artistId, isMain: 1 }).toArray();
  const seen = new Map<string, Track>();
  const demote: string[] = [];
  for (const t of mains.sort((a, b) => a.releaseYear - b.releaseYear)) {
    if (!t.isrc) continue;
    if (seen.has(t.isrc)) demote.push(t.id); else seen.set(t.isrc, t);
  }
  if (demote.length) await db.tracks.bulkUpdate(demote.map((id) => ({ key: id, changes: { isMain: 0 as const } })));
}

/** Songs imported before explicit info was saved: re-reads their albums once to fill it in. */
export async function backfillExplicit(onProgress: (m: string) => void) {
  const missing = await db.tracks.filter((t) => t.explicit === undefined).toArray();
  const albumIds = [...new Set(missing.map((t) => t.albumId))];
  for (const [i, id] of albumIds.entries()) {
    onProgress(`Checking explicit songs: album ${i + 1} of ${albumIds.length}`);
    const full = await sp<any>(`/albums/${id}`).catch(() => null);
    let items: any[] = full?.tracks?.items ?? [];
    if (full?.tracks?.next) items = items.concat(await spAll<any>(full.tracks.next));
    const known = new Map(items.map((t) => [t.id, !!t.explicit]));
    const updates = missing.filter((t) => t.albumId === id).map((t) => ({ key: t.id, changes: { explicit: known.get(t.id) ?? false } }));
    if (updates.length) await db.tracks.bulkUpdate(updates);
  }
  onProgress(`Explicit info filled in for ${missing.length} songs.`);
}

/** Imports several Spotify artists the fast way: genres start right away, and each artist's audio data
 *  loads while the next artist's releases come in. Used by "Import them" and first-run setup. */
export async function importMany(list: { id: string; name: string }[], onMsg: (m: string) => void) {
  for (const a of list) await addArtist(a);
  const ids = list.map((a) => a.id);
  const genres = autoFillGenres(ids, false).catch(() => undefined);
  let features: Promise<unknown> = Promise.resolve();
  for (const [i, a] of list.entries()) {
    onMsg(`Importing artists: ${i} of ${list.length} done. Now: ${a.name}…`);
    await importReleases(a.id, () => undefined);
    features = features.then(() => importFeatures(a.id, () => undefined)).catch(() => undefined);
  }
  onMsg(`Finishing audio data for ${list.length} artists…`);
  await features;
  genres.then(() => autoFillGenres(ids, false)).catch(() => undefined); // year-based sub-genres, now that releases are in
}
