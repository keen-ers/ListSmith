// The same song often exists several times on Spotify: the album, the single, a deluxe edition,
// a re-release. We keep one copy, but ReccoBeats may know a different one. For songs with no
// measured data, this asks ReccoBeats about the other copies and borrows their data.
import { db, type Features, type Track } from './db';
import { audioFeatures, BATCH_SIZE, rb, rbAll, spotifyIdIn, type RBFeatures } from './reccobeats';
import { norm } from './importer';

const sameKind = (a: Track, b: Track) =>
  a.flags.live === b.flags.live && a.flags.remix === b.flags.remix && a.flags.acoustic === b.flags.acoustic;

/** Returns how many songs got measured data from another copy. Pass artist ids to limit it, or nothing for the whole library. */
export async function fillFromCopies(artistIds?: string[], onProgress?: (m: string) => void, background = false): Promise<number> {
  const tracks = artistIds
    ? (await Promise.all(artistIds.map((id) => db.tracks.where('artistId').equals(id).toArray()))).flat()
    : await db.tracks.toArray();
  // The same recording can also sit under another artist (a duet, a feature, a compilation), so look library-wide by ISRC.
  if (artistIds) {
    const have = new Set(tracks.map((t) => t.id));
    const isrcs = [...new Set(tracks.flatMap((t) => (t.isrc ? [t.isrc] : [])))];
    for (let i = 0; i < isrcs.length; i += 200) {
      for (const t of await db.tracks.where('isrc').anyOf(isrcs.slice(i, i + 200)).toArray()) if (!have.has(t.id)) { have.add(t.id); tracks.push(t); }
    }
  }
  const feats = new Map((await db.features.bulkGet(tracks.map((t) => t.id))).filter(Boolean).map((f) => [f!.id, f!]));
  const measured = (id: string) => { const f = feats.get(id); return f?.status === 'ok' && !f.estimated; };

  // Songs we keep that have no measured data, and their other copies (same title or same ISRC, same kind of version).
  const byKey = new Map<string, Track[]>();
  const byIsrc = new Map<string, Track[]>();
  for (const t of tracks) {
    byKey.set(t.dupeKey, [...(byKey.get(t.dupeKey) ?? []), t]);
    if (t.isrc) byIsrc.set(t.isrc, [...(byIsrc.get(t.isrc) ?? []), t]);
  }
  const needs = tracks.filter((t) => t.isMain === 1 && feats.has(t.id) && !measured(t.id) && (!artistIds || artistIds.includes(t.artistId)));
  const copiesOf = new Map<string, Track[]>();
  for (const t of needs) {
    const all = [...(byKey.get(t.dupeKey) ?? []), ...(t.isrc ? byIsrc.get(t.isrc) ?? [] : [])];
    const seen = new Set<string>([t.id]);
    copiesOf.set(t.id, all.filter((c) => !seen.has(c.id) && seen.add(c.id) && sameKind(t, c)));
  }

  // Ask ReccoBeats about copies we've never asked about.
  const ask = [...new Set([...copiesOf.values()].flat().map((c) => c.id))].filter((id) => !feats.has(id));
  for (let i = 0; i < ask.length; i += BATCH_SIZE) {
    onProgress?.(`Checking other versions of songs: ${Math.min(i + BATCH_SIZE, ask.length)} of ${ask.length}`);
    const batch = ask.slice(i, i + BATCH_SIZE);
    const got = await audioFeatures(batch, background);
    const rows: Features[] = batch.map((id) => {
      const f = got.get(id);
      return f
        ? { id, status: 'ok', acousticness: f.acousticness, danceability: f.danceability, energy: f.energy,
            instrumentalness: f.instrumentalness, liveness: f.liveness, loudness: f.loudness, speechiness: f.speechiness,
            tempo: f.tempo, valence: f.valence, key: f.key, mode: f.mode, isrc: f.isrc, fetchedAt: Date.now() }
        : { id, status: 'missing', fetchedAt: Date.now() };
    });
    await db.features.bulkPut(rows);
    rows.forEach((r) => feats.set(r.id, r));
  }

  // Still nothing? ReccoBeats' own song list for the artist often has another Spotify copy we never imported.
  if (artistIds && !background) {
    for (const id of artistIds) {
      const left = needs.filter((t) => t.artistId === id && !copiesOf.get(t.id)!.some((c) => measured(c.id)));
      if (!left.length) continue;
      onProgress?.(`Looking for other versions of ${left.length} song${left.length === 1 ? '' : 's'} on ReccoBeats…`);
      const extra = await catalogCopies(id, left).catch(() => new Map<string, string>());
      const fresh = [...new Set(extra.values())].filter((sid) => !feats.has(sid));
      for (let i = 0; i < fresh.length; i += BATCH_SIZE) {
        const batch = fresh.slice(i, i + BATCH_SIZE);
        const got = await audioFeatures(batch);
        batch.forEach((sid) => { const f = got.get(sid); feats.set(sid, f ? toRow(sid, f) : { id: sid, status: 'missing', fetchedAt: Date.now() }); });
      }
      for (const [tid, sid] of extra) if (measured(sid)) copiesOf.get(tid)!.push({ id: sid } as Track);
    }
  }

  // Borrow the data onto the copy we keep.
  const out: Features[] = [];
  for (const t of needs) {
    const src = copiesOf.get(t.id)!.find((c) => measured(c.id));
    if (!src) continue;
    const f = feats.get(src.id)!;
    out.push({ ...f, id: t.id, estimated: undefined, fetchedAt: Date.now() });
  }
  if (!out.length) return 0;
  await db.features.bulkPut(out);
  const artistOf = new Map(tracks.map((t) => [t.id, t.artistId]));
  for (const id of new Set(out.map((f) => artistOf.get(f.id)!))) {
    const mains = await db.tracks.where({ artistId: id, isMain: 1 }).toArray();
    const featureCount = (await db.features.bulkGet(mains.map((t) => t.id))).filter((f) => f?.status === 'ok').length;
    await db.artists.update(id, { featureCount });
  }
  return out.length;
}

const toRow = (id: string, f: RBFeatures): Features => ({
  id, status: 'ok', acousticness: f.acousticness, danceability: f.danceability, energy: f.energy,
  instrumentalness: f.instrumentalness, liveness: f.liveness, loudness: f.loudness, speechiness: f.speechiness,
  tempo: f.tempo, valence: f.valence, key: f.key, mode: f.mode, isrc: f.isrc, fetchedAt: Date.now(),
});
const kindOf = (name: string) => `${/\blive\b/i.test(name)}${/remix|mix\)/i.test(name)}${/acoustic/i.test(name)}`;

/**
 * Matches songs with no data against every song ReccoBeats lists for the artist: same ISRC, or the
 * same title, kind of version and length (within 3 seconds). Returns our song id -> their Spotify id.
 * Only ReccoBeats calls, none to Spotify.
 */
async function catalogCopies(artistId: string, songs: Track[]): Promise<Map<string, string>> {
  const found = await rb<any>(`/artist?ids=${artistId}`);
  const list: any[] = found?.content ?? [];
  const rbArtist = list.find((a) => spotifyIdIn(a.href, 'artist') === artistId);
  if (!rbArtist?.id) return new Map();
  const theirs = (await rbAll(`/artist/${rbArtist.id}/track`, 30)).flatMap((t) => {
    const sid = spotifyIdIn(t.href, 'track');
    const name = String(t.trackTitle ?? t.name ?? '');
    return sid && name ? [{ sid, isrc: t.isrc as string | undefined, key: norm(name), kind: kindOf(name), ms: Number(t.durationMs) || 0 }] : [];
  });
  const out = new Map<string, string>();
  for (const s of songs) {
    const key = norm(s.name), kind = kindOf(s.name);
    const hit = theirs.find((t) => t.sid !== s.id && s.isrc && t.isrc === s.isrc)
      ?? theirs.find((t) => t.sid !== s.id && t.key === key && t.kind === kind && (!s.durationMs || !t.ms || Math.abs(t.ms - s.durationMs) <= 3000));
    if (hit) out.set(s.id, hit.sid);
  }
  return out;
}
