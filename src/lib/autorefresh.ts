// Scheduled refresh for saved playlists. ListSmith runs in your browser, so a playlist that's due
// refreshes the next time the app is open (checked at startup and then every hour while open).
import { db, type SavedPlaylist } from './db';
import { refreshPlaylist } from './generate';

export type Schedule = 'daily' | 'weekly';
export const SCHEDULE_LABELS: Record<Schedule | 'off', string> = { off: 'Off', daily: 'Daily', weekly: 'Weekly' };
const EVERY: Record<Schedule, number> = { daily: 24 * 3600e3, weekly: 7 * 24 * 3600e3 };
const SLACK = 30 * 60e3; // a refresh made at 8:10 is still due at 8:00 the next day

export const nextRefresh = (p: SavedPlaylist) => (p.schedule ? (p.refreshedAt ?? p.createdAt) + EVERY[p.schedule] : undefined);
export const isDue = (p: SavedPlaylist, now = Date.now()) => !!p.schedule && !!p.settings && nextRefresh(p)! - SLACK <= now;

let running = false;
const listeners = new Set<(m: string) => void>();
export const onAutoRefresh = (fn: (m: string) => void) => { listeners.add(fn); return () => listeners.delete(fn); };
const say = (m: string) => listeners.forEach((fn) => fn(m));

/** Refreshes every scheduled playlist that's due, one at a time. Returns how many were refreshed. */
export async function runDueRefreshes(): Promise<number> {
  if (running) return 0;
  running = true;
  let n = 0;
  try {
    const due = (await db.playlists.toArray()).filter((p) => isDue(p));
    for (const p of due) {
      try {
        say(`Auto-refreshing “${p.name}”…`);
        await refreshPlaylist(p, () => undefined);
        n++;
      } catch (e: any) {
        // Try again next time; note it so the History tab can show why.
        await db.playlists.update(p.id, { refreshError: e.message ?? String(e) });
      }
    }
  } finally { running = false; say(''); }
  return n;
}

let timer: number | undefined;
export function startAutoRefresh() {
  if (timer) return;
  setTimeout(() => runDueRefreshes().catch(() => 0), 8000);
  timer = window.setInterval(() => runDueRefreshes().catch(() => 0), 3600e3);
}
