import Dexie, { type Table } from 'dexie';

export interface Artist {
  id: string; name: string; imageUrl?: string; spotifyGenres: string[];
  crate: string; // e.g. "Country". Your own genre label, since Spotify genres are often empty.
  subcrate?: string; // older single value, replaced by subcrates
  subcrates?: string[]; // e.g. ["Outlaw Country", "Americana"] inside Country
  mbGenres?: string[]; // older cache, no longer used
  genreTags?: { name: string; weight: number; src?: string }[]; // combined Spotify + Wikidata + Discogs + MusicBrainz tags
  autoGenre?: { crate: string; subcrate?: string; subcrates?: string[] }; // what auto-fill last set, so it knows what you changed
  importStatus: 'new' | 'importing' | 'done' | 'error'; importedAt?: number; importError?: string;
  trackCount?: number; featureCount?: number;
  releasesCheckedAt?: number; releaseTotal?: number; // weekly new-release check (lib/newreleases.ts)
}
export interface Album { id: string; artistId: string; name: string; albumType: string; releaseDate: string; imageUrl?: string }
export interface Track {
  id: string; isrc?: string; name: string; artistId: string; artistNames: string; albumId: string;
  albumName: string; imageUrl?: string; releaseYear: number; durationMs: number;
  dupeKey: string; isMain: 0 | 1; // 1 = the copy we keep after dedupe
  flags: { live: boolean; remix: boolean; acoustic: boolean };
  explicit?: boolean; // undefined for songs imported before this was saved
}
export interface Features {
  id: string; // Spotify track id
  status: 'ok' | 'missing';
  acousticness?: number; danceability?: number; energy?: number; instrumentalness?: number;
  liveness?: number; loudness?: number; speechiness?: number; tempo?: number; valence?: number;
  key?: number; mode?: number; isrc?: string;
  estimated?: boolean; // true = guessed from other songs on the same album, not measured
  clip?: boolean; // true = analyzed from a 30-second preview (Deezer), then adjusted to match measured data
  clipTriedAt?: number; // last time we looked for a preview, so songs without one aren't retried every day
  fetchedAt: number;
}
export interface SavedVibe { id: string; name: string; description: string; ranges: Record<string, { min: number; max: number; ideal: number; weight?: number }> }
export interface SavedPlaylist {
  id: string; spotifyId: string; url: string; name: string; vibe: string; trackIds: string[]; createdAt: number;
  settings?: import('./generate').Settings; // how it was made, so it can be refreshed later
  pinned?: string[]; // songs kept on every refresh
  refreshedAt?: number;
  schedule?: 'daily' | 'weekly'; // auto-refresh (lib/autorefresh.ts)
  refreshError?: string; // why the last automatic refresh failed
  description?: string; imageUrl?: string; // as Spotify has them now (lib/playlistmeta.ts keeps these in step)
  design?: import('../cover/design').Design; // a cover made in the cover designer, so it can be edited or redrawn later
}

class ListSmithDB extends Dexie {
  artists!: Table<Artist, string>;
  albums!: Table<Album, string>;
  tracks!: Table<Track, string>;
  features!: Table<Features, string>;
  get playlists(): Table<SavedPlaylist, string> { return this.table('playlists2'); }
  get blocks(): Table<Block, string> { return this.table('blocks'); }
  get vibes(): Table<SavedVibe, string> { return this.table('vibes2'); }
  get journal(): Table<JournalRow, string> { return this.table('journal'); }
  tombstones!: Table<Tombstone, string>;
  kv!: Table<{ key: string; at: number; data: any }, string>; // this device only: cached Spotify lists, not synced
  constructor() {
    super('listsmith');
    this.version(1).stores({
      artists: 'id, crate, importStatus',
      albums: 'id, artistId',
      tracks: 'id, artistId, albumId, dupeKey, isMain, isrc',
      features: 'id, status',
      playlists: '++id, createdAt',
    });
    // v2 adds your saved custom vibes. Existing data is kept.
    this.version(2).stores({ vibes: '++id, name' });
    // v3 removes tags that are just the artist's own name (some sources have them, like "luke combs").
    this.version(3).stores({}).upgrade((tx) =>
      tx.table('artists').toCollection().modify((a: Artist) => {
        if (a.subcrates) a.subcrates = a.subcrates.filter((s) => !isOwnName(s, a.name));
        if (a.autoGenre?.subcrates) a.autoGenre.subcrates = a.autoGenre.subcrates.filter((s) => !isOwnName(s, a.name));
        if (a.genreTags) a.genreTags = a.genreTags.filter((t) => !isOwnName(t.name, a.name));
      }));
    // v4: sync. Saved vibes and playlists get text ids so two devices never pick the same number,
    // and deletions are remembered so they can sync too.
    this.version(4).stores({ tombstones: 'key, u' });
    this.version(5).stores({ vibes2: 'id, name', playlists2: 'id, createdAt' }).upgrade(async (tx) => {
      const old = await tx.table('vibes').toArray().catch(() => []);
      await tx.table('vibes2').bulkPut(old.map((v: any) => ({ ...v, id: `v${v.id}-${Math.random().toString(36).slice(2, 8)}` })));
      const pls = await tx.table('playlists').toArray().catch(() => []);
      await tx.table('playlists2').bulkPut(pls.map((p: any) => ({ ...p, id: p.spotifyId || `p${p.id}` })));
    });
    this.version(6).stores({ vibes: null, playlists: null });
    // v7 indexes the change timestamp so sync can find recent changes quickly.
    this.version(7).stores({
      artists: 'id, crate, importStatus, _u', albums: 'id, artistId, _u', tracks: 'id, artistId, albumId, dupeKey, isMain, isrc, _u',
      features: 'id, status, _u', playlists2: 'id, createdAt, _u', vibes2: 'id, name, _u',
    });
    // v8: a small cache of your top songs/artists and album contents, so those lists open instantly.
    this.version(8).stores({ kv: 'key' });
    // v9: never-play lists.
    this.version(9).stores({ blocks: 'id, kind, _u' });
    // v10: which vibes you used and when, for day-and-time suggestions (lib/rhythm.ts).
    this.version(10).stores({ journal: 'id, kind, at, _u' });
  }
}

/** A never-play entry (lib/blocks.ts). id = "artist:<spotifyId>", "album:<id>" or "song:<id>". */
export interface Block { id: string; kind: 'artist' | 'album' | 'song'; spotifyId: string; name: string; artistName?: string; artistId?: string; imageUrl?: string; addedAt: number }

/** A vibe you built a playlist from, and when (lib/rhythm.ts). id = "use:<random>". */
export interface JournalRow {
  id: string; kind: 'use'; at: number;
  vibe?: import('./vibes').Vibe;
}

export interface Tombstone { key: string; tbl: string; id: string; u: number }

export const db = new ListSmithDB();

// Tables that sync between devices, and the Dexie table that holds each one.
export const SYNCED = { artists: 'artists', albums: 'albums', tracks: 'tracks', features: 'features', playlists: 'playlists2', vibes: 'vibes2', blocks: 'blocks', journal: 'journal' } as const;
export type SyncedName = keyof typeof SYNCED;
export const syncTable = (name: SyncedName) => db.table(SYNCED[name]);

// Every change gets a timestamp (_u) so sync knows what's new. Changes that arrive from
// another device are applied with `applyingRemote` on, so they aren't sent straight back.
export const syncState = { applyingRemote: false, onLocalChange: () => {} };
for (const name of Object.keys(SYNCED) as SyncedName[]) {
  const t = syncTable(name);
  t.hook('creating', (_pk, obj: any) => { if (!syncState.applyingRemote) { obj._u = Date.now(); queueMicrotask(syncState.onLocalChange); } });
  t.hook('updating', (mods: any, _pk, obj: any) => {
    if (syncState.applyingRemote) return undefined;
    // Saving the same values again isn't a change, so it doesn't make sync upload anything.
    const same = Object.keys(mods).every((k) => k === '_u' || JSON.stringify(Dexie.getByKeyPath(obj, k)) === JSON.stringify(mods[k]));
    if (same) return { _u: obj._u };
    queueMicrotask(syncState.onLocalChange);
    return { _u: Date.now() };
  });
}

/** Deletes rows and remembers the deletion so other devices delete them too. */
export async function deleteSynced(name: SyncedName, ids: string[]) {
  if (!ids.length) return;
  const u = Date.now();
  await db.transaction('rw', syncTable(name), db.tombstones, async () => {
    await syncTable(name).bulkDelete(ids);
    await db.tombstones.bulkPut(ids.map((id) => ({ key: `${name}:${id}`, tbl: name, id, u })));
  });
  syncState.onLocalChange();
}

/** An artist's sub-crates, including ones saved by older versions as a single value. */
export const subcratesOf = (a?: Artist): string[] => a?.subcrates ?? (a?.subcrate ? [a.subcrate] : []);

const squashName = (x: string) => x.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
/** True when a tag is really the artist's name, e.g. "Luke Combs" or "the luke combs band". */
export function isOwnName(tag: string, artistName: string): boolean {
  const t = squashName(tag), n = squashName(artistName);
  return !!n && (t === n || (n.length >= 4 && t.includes(n)));
}
