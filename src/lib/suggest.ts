// "Suggested for right now": picks vibes from the time of day, the day of the week,
// what you tend to make at this time, and what you've been playing lately.
import { db, type Features, type SavedPlaylist, type SavedVibe } from './db';
import { ensureFeatures } from './listening';
import { topTracks } from './spotify';
import { weatherPresets, type Weather } from './weather';
import { PRESETS, scoreTrack, seedStats, vibeFromSongs, type Vibe } from './vibes';

export type Suggestion = { why: string; vibe: Vibe };
const preset = (name: string) => structuredClone(PRESETS.find((p) => p.name === name)!);

function byClock(now: Date): Suggestion[] {
  const h = now.getHours(), d = now.getDay(); // 0 = Sunday
  const weekend = d === 0 || d === 6;
  const friSat = d === 5 || d === 6;
  const summer = [5, 6, 7].includes(now.getMonth()); // June to August
  const day = now.toLocaleDateString(undefined, { weekday: 'long' });
  const s = (why: string, ...names: string[]) => names.map((n) => ({ why, vibe: preset(n) }));
  if (h >= 22 || h < 4) return friSat ? [...s('Late night', 'Dance Party', 'Night Drive'), ...s('Winding down', 'Wind Down')] : [...s('Late night', 'Night Drive', 'In My Feelings'), ...s('Bedtime', 'Sleep')];
  if (h < 7) return [...s('Early start', 'Workout', 'Morning Boost'), ...s('Before sunrise', 'Running')];
  if (h < 11) {
    if (d === 0) return s('Sunday morning', 'Sunday Morning', 'Front Porch', 'Coffee Shop');
    if (weekend) return [...s(`${day} morning`, 'Coffee Shop', 'Front Porch'), ...s('Weekend chores', 'Cooking & Cleaning')];
    return [...s('Morning', 'Morning Boost'), ...s('Morning drive', 'Sunny Backroads'), ...s('Getting going', 'Coffee Shop')];
  }
  if (h < 17) {
    if (weekend) return summer ? s(`${day} afternoon`, 'Summer Days', 'Cookout', 'Sunny Backroads') : s(`${day} afternoon`, 'Sunny Backroads', 'Feel Good', 'Road Trip');
    return [...s('Workday', 'Deep Focus', 'Study Session'), ...(h >= 15 ? s('Afternoon slump', 'Confidence Boost') : s('Midday', 'Chill'))];
  }
  // 5 to 10 PM
  if (friSat) return [...s(`${day} night`, h < 20 ? 'Hype' : 'Dance Party', 'Tailgate'), ...s('Getting ready', 'Confidence Boost')];
  if (d === 0) return s('Sunday evening', 'Wind Down', 'Front Porch', 'Golden Hour');
  return [...(h < 19 ? s('Drive home', 'Night Drive') : s('Evening', 'Golden Hour')), ...s('Making dinner', 'Cooking & Cleaning'), ...s('Evening', 'Chill')];
}

/** Vibes you've saved playlists with at about this time before (same part of the week, within 2 hours). */
function byHabit(now: Date, playlists: SavedPlaylist[], saved: SavedVibe[]): Suggestion[] {
  const weekend = (x: Date) => x.getDay() === 0 || x.getDay() === 6;
  const counts = new Map<string, { n: number; vibe?: Vibe }>();
  for (const p of playlists) {
    const t = new Date(p.createdAt);
    const dh = Math.abs(t.getHours() - now.getHours());
    if (Math.min(dh, 24 - dh) > 2 || weekend(t) !== weekend(now)) continue;
    const name = p.vibe.replace(/ \(custom\)$/, '');
    const c = counts.get(name) ?? { n: 0, vibe: p.settings?.vibe };
    c.n++; counts.set(name, c);
  }
  const out: Suggestion[] = [];
  for (const [name, c] of [...counts].sort((a, b) => b[1].n - a[1].n)) {
    if (c.n < 2) break;
    const sv = saved.find((v) => v.name === name);
    const vibe = sv ? { name: sv.name, description: sv.description, ranges: structuredClone(sv.ranges) as Vibe['ranges'] }
      : PRESETS.some((p) => p.name === name) ? preset(name) : c.vibe && { ...structuredClone(c.vibe), name };
    if (vibe) out.push({ why: `You often make this ${weekend(now) ? 'on weekends' : 'on weekdays'} around now`, vibe });
    if (out.length >= 2) break;
  }
  return out;
}

let recent: Promise<Suggestion[]> | null = null;
/** Your last 4 weeks of listening: the closest preset, and a vibe that sounds like it. */
export function byRecentListening(): Promise<Suggestion[]> {
  recent ??= (async () => {
    const top = (await topTracks('short_term')).filter((t) => t?.id).slice(0, 40);
    if (top.length < 5) return [];
    await ensureFeatures(top.map((t) => t.id));
    const fs = (await db.features.bulkGet(top.map((t: any) => t.id))).filter((f): f is Features => f?.status === 'ok');
    if (fs.length < 5) return [];
    const out: Suggestion[] = [];
    const st = seedStats(fs);
    const mean: Features = { id: 'mean', status: 'ok', fetchedAt: 0, ...Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v.mean])) };
    const best = PRESETS.map((p) => ({ p, s: scoreTrack(mean, p) })).sort((a, b) => b.s - a.s)[0];
    if (best && best.s > 0.55) out.push({ why: 'Close to what you’ve played lately', vibe: structuredClone(best.p) });
    const v = vibeFromSongs(fs, 'My Recent Sound', true);
    out.push({ why: 'Sounds like your last 4 weeks', vibe: v });
    return out;
  })().catch(() => { recent = null; return []; });
  return recent;
}

/** Up to 2 vibes for the weather and light outside right now (needs a zip code in Settings). */
function byWeather(w: Weather | null): Suggestion[] {
  if (!w) return [];
  const { why, names } = weatherPresets(w);
  return names.slice(0, 2).filter((n) => PRESETS.some((p) => p.name === n)).map((n) => ({ why, vibe: preset(n) }));
}

export function suggestNow(now: Date, playlists: SavedPlaylist[], saved: SavedVibe[], fromListening: Suggestion[], weather: Weather | null = null, fromRhythm: Suggestion[] = []): Suggestion[] {
  const all = [...fromRhythm, ...byWeather(weather), ...byHabit(now, playlists, saved), ...byClock(now), ...fromListening];
  const seen = new Set<string>();
  return all.filter((s) => !seen.has(s.vibe.name) && seen.add(s.vibe.name)).slice(0, 4);
}
