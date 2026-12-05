// "Never play" lists: artists, albums and songs that never go into a playlist, a refresh, the
// closest-album pick or the vibe map. They sync between devices like saved vibes.
import { db, deleteSynced, type Block, type Track } from './db';

export type Blocked = { artists: Set<string>; artistNames: Set<string>; albums: Set<string>; songs: Set<string>; songKeys: Set<string> };
const norm = (s: string) => s.toLowerCase().replace(/\s*[([].*?[)\]]\s*/g, ' ').replace(/\s+-\s+.*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const songKey = (artistId: string, name: string) => `${artistId}|${norm(name)}`;

export function blockedFrom(rows: Block[]): Blocked {
  const b: Blocked = { artists: new Set(), artistNames: new Set(), albums: new Set(), songs: new Set(), songKeys: new Set() };
  for (const r of rows) {
    if (r.kind === 'artist') { b.artists.add(r.spotifyId); b.artistNames.add(r.name.toLowerCase()); }
    else if (r.kind === 'album') b.albums.add(r.spotifyId);
    else { b.songs.add(r.spotifyId); if (r.artistId) b.songKeys.add(songKey(r.artistId, r.name)); }
  }
  return b;
}
export const loadBlocked = async () => blockedFrom(await db.blocks.toArray());
export const EMPTY: Blocked = blockedFrom([]);

/** True when a song, its album, or any of its artists is on a never-play list. Other versions of a blocked song count too. */
export function isBlocked(t: Track, b: Blocked): boolean {
  if (b.songs.has(t.id) || b.albums.has(t.albumId) || b.artists.has(t.artistId)) return true;
  if (b.songKeys.size && b.songKeys.has(songKey(t.artistId, t.name))) return true;
  if (b.artistNames.size && t.artistNames) for (const n of t.artistNames.split(', ')) if (b.artistNames.has(n.toLowerCase())) return true;
  return false;
}

export async function block(kind: Block['kind'], spotifyId: string, name: string, extra: { artistName?: string; artistId?: string; imageUrl?: string } = {}) {
  await db.blocks.put({ id: `${kind}:${spotifyId}`, kind, spotifyId, name, ...extra, addedAt: Date.now() });
}
export const unblock = (id: string) => deleteSynced('blocks', [id]);
export function blockTrack(t: Track, kind: Block['kind']) {
  if (kind === 'artist') return block('artist', t.artistId, t.artistNames.split(', ')[0] || 'Unknown artist', { imageUrl: undefined });
  if (kind === 'album') return block('album', t.albumId, t.albumName, { artistName: t.artistNames, artistId: t.artistId, imageUrl: t.imageUrl });
  return block('song', t.id, t.name, { artistName: t.artistNames, artistId: t.artistId, imageUrl: t.imageUrl });
}
