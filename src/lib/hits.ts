// "How much you listen to it", for the deep cuts ↔ favorites slider. Spotify doesn't share
// play counts, so this combines what it does share (all cached for the session):
//   - your top 50 songs for the last 4 weeks, 6 months and year (strongest)
//   - songs you played recently (last 50)
//   - your liked songs
//   - a small boost for any song by one of your top artists
import { hasScope } from './auth';
import type { Track } from './db';
import { norm } from './importer';
import { sp, topArtists, topTracks, type TimeRange } from './spotify';

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const idKey = (artistId: string, name: string) => `${artistId}:${norm(name)}`;
const nameKey = (artistName: string, name: string) => `${squash(artistName)}:${norm(name)}`;

type Signals = { byKey: Map<string, number>; artists: Map<string, number> };
let signals: Promise<Signals> | null = null;

function loadSignals(onProgress?: (m: string) => void): Promise<Signals> {
  signals ??= (async () => {
    const byKey = new Map<string, number>();
    const bump = (k: string, v: number) => byKey.set(k, Math.max(byKey.get(k) ?? 0, v));
    const addSpotify = (t: any, v: number) => {
      if (!t?.id) return;
      bump(t.id, v);
      bump(idKey(t.artists?.[0]?.id ?? '', t.name), v);
    };

    onProgress?.('Loading your top songs…');
    const ranges: [TimeRange, number][] = [['short_term', 1], ['medium_term', 0.95], ['long_term', 0.9]];
    for (const [range, w] of ranges) {
      (await topTracks(range).catch(() => [])).forEach((t: any, i: number) => addSpotify(t, w * (1 - i / 500)));
    }
    if (hasScope('user-read-recently-played')) {
      onProgress?.('Loading recently played…');
      const recent = await sp<any>('/me/player/recently-played?limit=50').catch(() => null);
      (recent?.items ?? []).forEach((x: any) => addSpotify(x.track, 0.7));
    }
    if (hasScope('user-library-read')) {
      // Your 500 most recent liked songs (10 pages), so a huge library doesn't take forever.
      let next: string | null = '/me/tracks?limit=50';
      for (let page = 0; next && page < 10; page++) {
        onProgress?.(`Loading your liked songs (${page * 50})…`);
        const res: any = await sp<any>(next).catch(() => null);
        if (!res) break;
        (res.items ?? []).forEach((x: any) => addSpotify(x.track, 0.6));
        next = res.next;
      }
    }
    onProgress?.('Loading your top artists…');
    const artists = new Map<string, number>();
    for (const range of ['medium_term', 'long_term'] as TimeRange[]) {
      (await topArtists(range).catch(() => [])).forEach((a: any, i: number) => artists.set(a.id, Math.max(artists.get(a.id) ?? 0, 0.3 * (1 - i / 50))));
    }
    onProgress?.('');
    return { byKey, artists };
  })().catch((e) => { signals = null; throw e; });
  return signals;
}

/** 0 = you never play it … 1 = one of your most-played songs, for each track id. */
export async function hitScores(tracks: Track[], onProgress?: (m: string) => void): Promise<Map<string, number>> {
  const { byKey, artists } = await loadSignals(onProgress);
  const out = new Map<string, number>();
  for (const t of tracks) {
    const main = t.artistNames.split(', ')[0] ?? '';
    out.set(t.id, Math.max(
      byKey.get(t.id) ?? 0, byKey.get(idKey(t.artistId, t.name)) ?? 0, byKey.get(nameKey(main, t.name)) ?? 0,
      artists.get(t.artistId) ?? 0,
    ));
  }
  return out;
}
