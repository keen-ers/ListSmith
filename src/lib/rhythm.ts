// Your weekly rhythm: every vibe you build a playlist from is remembered with its day of the week and
// time of day. When that day and time come around again, the vibe (and one like it) is suggested
// under "For right now". Nothing to fill in. Switch it off in Settings.
import { db, deleteSynced, type JournalRow } from './db';
import { load } from './persist';
import { PRESETS, type Vibe } from './vibes';

export const RHYTHM_ON = 'listsmith.rhythm.on'; // Settings switch, on by default
export const rhythmOn = () => load<boolean>(RHYTHM_ON, true);

/** "Chill (custom)" and "Chill" count as the same vibe. */
export const baseName = (n: string) => n.replace(/ \(custom\)$/, '').trim();

/** Notes a vibe you built a playlist from. Only the newest per vibe per hour is kept, and only 6 months back. */
export async function logVibeUse(vibe: Vibe) {
  if (!rhythmOn()) return;
  const name = baseName(vibe.name);
  const hourAgo = Date.now() - 3600_000;
  const dupes = await db.journal.where('at').above(hourAgo).filter((r) => baseName(r.vibe?.name ?? '') === name).primaryKeys();
  await deleteSynced('journal', dupes as string[]);
  await db.journal.put({ id: `use:${crypto.randomUUID()}`, kind: 'use', at: Date.now(), vibe: { name: vibe.name, description: vibe.description, ranges: vibe.ranges } });
  const old = await db.journal.where('at').below(Date.now() - 183 * 86400_000).primaryKeys();
  await deleteSynced('journal', old as string[]);
}

export async function forgetRhythm() {
  await deleteSynced('journal', (await db.journal.toCollection().primaryKeys()) as string[]);
}

const part = (h: number) => (h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night');
const hourOf = (d: Date) => d.getHours() + d.getMinutes() / 60;
const hourGap = (a: number, b: number) => { const d = Math.abs(a - b); return Math.min(d, 24 - d); };
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

/** Closeness of two vibes by their energy and mood targets (0 = same). */
function distance(a: Vibe, b: Vibe) {
  const g = (v: Vibe, k: 'energy' | 'valence') => v.ranges[k]?.ideal ?? 0.5;
  return Math.hypot(g(a, 'energy') - g(b, 'energy'), g(a, 'valence') - g(b, 'valence'));
}

export type RhythmPick = { why: string; vibe: Vibe };

/**
 * Vibes you made on this day of the week within 90 minutes of now (newer weeks count more).
 * If there are none, ones you've made at least twice around this time on weekdays (or weekends).
 * Then one similar preset you didn't use, so it's not only repeats.
 */
export function byRhythm(now: Date, rows: JournalRow[]): RhythmPick[] {
  const h = hourOf(now), day = now.toLocaleDateString(undefined, { weekday: 'long' });
  const past = rows.filter((r) => r.kind === 'use' && r.vibe && r.at < now.getTime() - 6 * 3600_000);
  const score = (match: (d: Date) => boolean) => {
    const by = new Map<string, { vibe: Vibe; s: number; n: number }>();
    for (const r of past) {
      const d = new Date(r.at);
      if (!match(d) || hourGap(hourOf(d), h) > 1.5) continue;
      const weeks = (now.getTime() - r.at) / (7 * 86400_000);
      const name = baseName(r.vibe!.name);
      const g = by.get(name) ?? { vibe: r.vibe!, s: 0, n: 0 };
      g.s += 1 / (1 + weeks); g.n++; by.set(name, g);
    }
    return [...by].sort((a, b) => b[1].s - a[1].s);
  };
  const out: RhythmPick[] = [];
  const sameDay = score((d) => d.getDay() === now.getDay());
  for (const [name, g] of sameDay.slice(0, 2)) out.push({ why: `Your ${day} ${part(h)} vibe`, vibe: { ...structuredClone(g.vibe), name } });
  if (!out.length) {
    const kind = isWeekend(now) ? 'weekend' : 'weekday';
    for (const [name, g] of score((d) => isWeekend(d) === isWeekend(now)).filter(([, g]) => g.n >= 2).slice(0, 2)) {
      out.push({ why: `Your usual ${kind} ${part(h)}`, vibe: { ...structuredClone(g.vibe), name } });
    }
  }
  if (out.length) {
    const used = new Set(out.map((o) => o.vibe.name));
    const like = PRESETS.filter((p) => !used.has(p.name)).map((p) => ({ p, d: distance(p, out[0].vibe) })).sort((a, b) => a.d - b.d)[0];
    if (like && like.d < 0.25) out.push({ why: `Similar to your ${out[0].vibe.name}`, vibe: structuredClone(like.p) });
  }
  return out;
}
