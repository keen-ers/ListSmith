// About a quarter of songs have no ReccoBeats data. For songs on a full album, we estimate
// them from the other songs on that album (the median of each feature), which is usually
// close because an album tends to share a sound. Singles and EPs are left alone: one or two
// other songs aren't enough to go on.
import { db, type Features } from './db';

const KEYS = ['acousticness', 'danceability', 'energy', 'instrumentalness', 'liveness', 'loudness', 'speechiness', 'tempo', 'valence'] as const;
const MIN_KNOWN = 3; // need at least this many measured songs on the album

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Fills in estimated features for songs ReccoBeats doesn't know. Pass artist ids to limit it, or nothing for the whole library. */
export async function estimateMissing(artistIds?: string[]): Promise<number> {
  const tracks = artistIds
    ? (await Promise.all(artistIds.map((id) => db.tracks.where('artistId').equals(id).toArray()))).flat()
    : await db.tracks.toArray();
  if (!tracks.length) return 0;
  const albums = new Map((await db.albums.bulkGet([...new Set(tracks.map((t) => t.albumId))])).filter(Boolean).map((a) => [a!.id, a!]));
  const feats = new Map((await db.features.bulkGet(tracks.map((t) => t.id))).filter(Boolean).map((f) => [f!.id, f!]));

  const byAlbum = new Map<string, typeof tracks>();
  for (const t of tracks) byAlbum.set(t.albumId, [...(byAlbum.get(t.albumId) ?? []), t]);

  const out: Features[] = [];
  for (const [albumId, list] of byAlbum) {
    if (albums.get(albumId)?.albumType !== 'album') continue;
    const known = list.map((t) => feats.get(t.id)).filter((f): f is Features => f?.status === 'ok' && !f.estimated);
    if (known.length < MIN_KNOWN) continue;
    const est: Partial<Features> = {};
    for (const k of KEYS) {
      const vals = known.map((f) => f[k]).filter((v): v is number => v != null);
      if (vals.length >= MIN_KNOWN) est[k] = median(vals);
    }
    for (const t of list) {
      const f = feats.get(t.id);
      if (f?.status !== 'missing') continue; // only songs we asked about and got nothing for
      out.push({ ...est, id: t.id, status: 'ok', estimated: true, fetchedAt: Date.now() });
    }
  }
  if (!out.length) return 0;
  await db.features.bulkPut(out);
  // Keep each artist's "songs with audio features" count in step.
  const artistOf = new Map(tracks.map((t) => [t.id, t.artistId]));
  const touched = new Set(out.map((f) => artistOf.get(f.id)!));
  for (const id of touched) {
    const mains = await db.tracks.where({ artistId: id, isMain: 1 }).toArray();
    const featureCount = (await db.features.bulkGet(mains.map((t) => t.id))).filter((f) => f?.status === 'ok').length;
    await db.artists.update(id, { featureCount });
  }
  return out.length;
}
