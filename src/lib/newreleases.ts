// Weekly new-release check. Each imported artist is looked at once a week with one small Spotify
// call; when they have something new, their songs and audio data are refreshed automatically.
// Like auto-refresh, this runs in your browser: at startup and every hour while the app is open.
import { db, type Artist } from './db';
import { sp } from './spotify';
import { importReleases, importFeatures } from './importer';
import { RateLimitError } from './queue';
import { toast } from '../components/Toast';

const WEEK = 7 * 24 * 3600e3;
const PER_RUN = 25; // artists per run, so a big library spreads its checks over a few hours

const lastCheck = (a: Artist) => a.releasesCheckedAt ?? a.importedAt ?? 0;
export const releasesDue = (a: Artist, now = Date.now()) => a.importStatus === 'done' && now - lastCheck(a) >= WEEK;

/** True when Spotify lists a release we don't have. Also returns Spotify's release count to remember. */
async function hasNew(a: Artist): Promise<{ isNew: boolean; total: number }> {
  // Newest releases come first within each group, so the first page shows anything recent.
  const page = await sp<any>(`/artists/${a.id}/albums?include_groups=album,single&limit=10`, {}, true);
  const total = Number(page?.total ?? 0);
  if (a.releaseTotal != null && total > a.releaseTotal) return { isNew: true, total };
  const since = new Date(lastCheck(a) - 2 * 24 * 3600e3).toISOString().slice(0, 10); // a little overlap
  const known = new Set((await db.albums.where('artistId').equals(a.id).toArray()).map((x) => x.id));
  const isNew = (page?.items ?? []).some((r: any) => String(r.release_date ?? '') >= since && !known.has(r.id));
  return { isNew, total };
}

let running = false;
/** Checks the artists that are due. Returns the names of artists that got new music. */
export async function checkNewReleases(): Promise<string[]> {
  if (running) return [];
  running = true;
  const updated: string[] = [];
  try {
    const due = (await db.artists.toArray()).filter((a) => releasesDue(a))
      .sort((x, y) => lastCheck(x) - lastCheck(y)).slice(0, PER_RUN);
    for (const a of due) {
      try {
        const { isNew, total } = await hasNew(a);
        if (isNew) {
          await importReleases(a.id, () => undefined); // only fetches releases we don't have yet
          await importFeatures(a.id, () => undefined);
          updated.push(a.name);
        }
        await db.artists.update(a.id, { releasesCheckedAt: Date.now(), releaseTotal: total });
      } catch (e) {
        if (e instanceof RateLimitError) throw e;
        console.warn(`New-release check for ${a.name}:`, e); // tried again next week
        await db.artists.update(a.id, { releasesCheckedAt: Date.now() });
      }
    }
  } catch (e) {
    if (!(e instanceof RateLimitError)) console.warn('New-release check:', e);
    // Spotify is busy or offline: the rest stay due and are tried next hour.
  } finally { running = false; }
  if (updated.length) toast(updated.length === 1 ? `New music from ${updated[0]} added.` : `New music added from ${updated.length} artists.`, { ms: 6000 });
  return updated;
}

let timer: number | undefined;
export function startReleaseChecks() {
  if (timer) return;
  setTimeout(() => checkNewReleases().catch(() => undefined), 20000);
  timer = window.setInterval(() => checkNewReleases().catch(() => undefined), 3600e3);
}
