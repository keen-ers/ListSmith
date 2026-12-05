// Songs neither ReccoBeats nor another version has data for: analyze a 30-second preview instead.
// The browser finds the song on Deezer, downloads its preview, sends it to ReccoBeats' audio
// analysis, and measures the BPM itself. Readings from a clip run a little off
// in steady ways, so each one is adjusted (ADJUST, fitted on songs that have both kinds of data).
import { db, type Features, type Track } from './db';
import { Queue, RateLimitError } from './queue';
import { measureBpm } from './bpm';
import { findTrack, previewBytes } from './deezer';
import { RB } from './reccobeats';

const q = new Queue('Previews', 800);
const WORKERS = 2; // two songs at a time: one is measured for BPM while the next is being analyzed
const RETRY_AFTER_MS = 30 * 86400_000; // songs with no preview are checked again after 30 days
// Songs looked up before Deezer search got its backup (2026-11-30) get one more try right away.
const MATCHING_IMPROVED = Date.UTC(2026, 10, 30, 0, 25);

// value = a * clipValue + b, then kept inside the feature's range. Fitted 2026-11-29 on 150 songs that have both a clip
// reading and measured data. Each held steady across random halves of those songs. Speechiness and liveness were already on target.
const ADJUST: Partial<Record<keyof Features, [number, number]>> = {
  energy: [1, 0.07], // clips read about 0.07 low
  valence: [1, 0.04],
  danceability: [1, 0.03],
  acousticness: [0.66, 0], // clips read about a third too acoustic
  loudness: [0.8, 0], // clips read about 1.3 dB quieter
};
const RANGE: Partial<Record<keyof Features, [number, number]>> = { loudness: [-60, 0] };

type ClipResult = { deezerId: number; bpm: number | null; features: Record<string, number>; mp3: ArrayBuffer };

async function analyze(t: Track): Promise<ClipResult | { none: string }> {
  const track = await findTrack({ isrc: t.isrc, artist: t.artistNames.split(',')[0].trim(), title: t.name, ms: t.durationMs || 0 }, true);
  if (!track?.id) return { none: 'not on Deezer' };
  const mp3 = await previewBytes(track);
  if (!mp3) return { none: 'on Deezer, but no preview' };
  const bpm = Number(track.bpm) > 0 ? Number(track.bpm) : null;
  return q.run(
    () => {
      const form = new FormData();
      form.append('audioFile', new Blob([mp3], { type: 'audio/mpeg' }), 'clip.mp3');
      return fetch(`${RB}/analysis/audio-features`, { method: 'POST', body: form, headers: { Accept: 'application/json' } });
    },
    async (res) => {
      if (!res.ok) throw new Error(`analysis failed (${res.status})`);
      return { deezerId: track.id, bpm, features: await res.json(), mp3 };
    },
    true,
  );
}

/** Turns the clip's reading into stored features. Tempo is measured by us (bpm) or comes from Deezer, never from the clip reading. */
export function fromClip(id: string, r: ClipResult, prev?: Features, bpm?: number | null): Features {
  const out: Features = { id, status: 'ok', clip: true, fetchedAt: Date.now(), clipTriedAt: Date.now(), isrc: prev?.isrc };
  for (const k of ['acousticness', 'danceability', 'energy', 'instrumentalness', 'liveness', 'loudness', 'speechiness', 'valence'] as const) {
    const v = r.features[k];
    if (typeof v !== 'number') continue;
    const [a, b] = ADJUST[k] ?? [1, 0];
    const [lo, hi] = RANGE[k] ?? [0, 1];
    out[k] = Math.min(hi, Math.max(lo, a * v + b));
  }
  // A clip often calls a sung track instrumental (4 of 6 high readings in testing were wrong),
  // so a high reading only counts as "maybe" (0.5), not as a sure instrumental.
  if (out.instrumentalness != null) out.instrumentalness = Math.min(out.instrumentalness, 0.5);
  // Our own measurement first, then Deezer's, then the album estimate's tempo, if there was one.
  out.tempo = bpm ?? r.bpm ?? (prev?.estimated ? prev.tempo : undefined);
  return out;
}

const listeners = new Set<(m: string) => void>();
let last = ''; // so the Library tab shows the status right away when you open it mid-run
export const onClipProgress = (fn: (m: string) => void) => { listeners.add(fn); if (last) fn(last); return () => { listeners.delete(fn); }; };
const say = (m: string) => { last = m; listeners.forEach((fn) => fn(m)); };

/**
 * Fills songs we keep that have no measured data (missing, or only estimated from their album).
 * Runs in the background, one song at a time. Returns how many songs got data.
 */
let running: Promise<number> | null = null;
let waiting: Set<string> | 'all' | null = null; // artists that came in while a run was going

/** Queues the work: artists imported while a run is going are done right after it, not skipped. */
export function fillFromClips(artistIds?: string[]): Promise<number> {
  if (running) {
    if (!artistIds) waiting = 'all';
    else if (waiting !== 'all') { waiting ??= new Set(); artistIds.forEach((id) => (waiting as Set<string>).add(id)); }
    return running;
  }
  running = (async () => {
    let total = await fillOnce(artistIds);
    while (waiting) {
      const next = waiting; waiting = null;
      total += await fillOnce(next === 'all' ? undefined : [...next]);
    }
    return total;
  })().finally(() => { running = null; });
  return running;
}

async function fillOnce(artistIds?: string[]): Promise<number> {
  let done = 0;
  try {
    const mains = artistIds
      ? (await Promise.all(artistIds.map((id) => db.tracks.where({ artistId: id, isMain: 1 }).toArray()))).flat()
      : await db.tracks.where('isMain').equals(1).toArray();
    const feats = new Map((await db.features.bulkGet(mains.map((t) => t.id))).filter(Boolean).map((f) => [f!.id, f!]));
    const todo = mains.filter((t) => {
      const f = feats.get(t.id);
      if (!f || (f.status === 'ok' && !f.estimated)) return false; // not asked yet, or already measured (or from a clip)
      return !f.clipTriedAt || f.clipTriedAt < MATCHING_IMPROVED || Date.now() - f.clipTriedAt > RETRY_AFTER_MS;
    });
    const touched = new Set<string>();
    const recent: string[] = []; // the last few results, newest first
    let failed = 0;
    const show = (head: string) => say([head, ...recent].join('\n'));
    const note = (line: string) => { recent.unshift(line); recent.length = Math.min(recent.length, 6); };
    let next = 0, stop = false;
    const worker = async () => { while (!stop && next < todo.length) {
      const i = next++, t = todo[i];
      const label = `${t.name} (${t.artistNames.split(',')[0]})`;
      show(`Analyzing previews: ${i + 1} of ${todo.length} · ${done} got data, ${failed} skipped\nNow: ${label}`);
      const prev = feats.get(t.id)!;
      let r: ClipResult | { none: string };
      try { r = await analyze(t); } catch (e: any) {
        if (e instanceof RateLimitError) { stop = true; note('⏸ Paused: ReccoBeats is limiting requests. It picks up again next time you open the app.'); break; }
        failed++; note(`✗ ${label}: ${e?.message ?? 'failed'}`);
        continue; // one bad song shouldn't stop the rest
      }
      if ('none' in r) { await db.features.put({ ...prev, clipTriedAt: Date.now() }); failed++; note(`✗ ${label}: ${r.none}`); continue; }
      const bpm = await measureBpm(r.mp3);
      const f = fromClip(t.id, r, prev, bpm);
      await db.features.put(f);
      touched.add(t.artistId); done++;
      note(`✓ ${label}: energy ${f.energy?.toFixed(2)}, mood ${f.valence?.toFixed(2)}${f.tempo ? `, ${Math.round(f.tempo)} BPM${bpm ? '' : r.bpm ? ' (Deezer)' : ' (album estimate)'}` : ''}`);
    } };
    await Promise.all(Array.from({ length: Math.min(WORKERS, todo.length) }, worker));
    for (const id of touched) {
      const ms = await db.tracks.where({ artistId: id, isMain: 1 }).toArray();
      const featureCount = (await db.features.bulkGet(ms.map((t) => t.id))).filter((f) => f?.status === 'ok').length;
      await db.artists.update(id, { featureCount });
    }
    if (todo.length) show(`Previews done: ${done} song${done === 1 ? '' : 's'} got audio data, ${failed} skipped.`);
  } catch { /* reading the library failed; try again next time */ }
  return done;
}
