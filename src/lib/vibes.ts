import type { Features, Track } from './db';

export type FeatureKey = 'energy' | 'valence' | 'tempo' | 'danceability' | 'acousticness' | 'instrumentalness' | 'speechiness';
export type Range = { min: number; max: number; ideal: number; weight?: number };
export type Vibe = { name: string; description: string; ranges: Partial<Record<FeatureKey, Range>> };

export const SCALE: Record<FeatureKey, [number, number]> = {
  energy: [0, 1], valence: [0, 1], danceability: [0, 1], acousticness: [0, 1],
  instrumentalness: [0, 1], speechiness: [0, 1], tempo: [50, 180],
};

export const LABELS: Record<FeatureKey, string> = {
  energy: 'Energy', valence: 'Mood (sad → happy)', tempo: 'Tempo (BPM)', danceability: 'Danceability',
  acousticness: 'Acousticness', instrumentalness: 'Instrumental', speechiness: 'Speechiness',
};

// Starting points. ReccoBeats uses its own model, so expect to tune these.
// `group` sorts them in the picker; the first four are the original country set.
export type Preset = Vibe & { group: PresetGroup };
export type PresetGroup = 'Everyday' | 'Mood' | 'Chill & focus' | 'Get moving' | 'Social' | 'Country';
export const PRESET_GROUPS: PresetGroup[] = ['Everyday', 'Mood', 'Chill & focus', 'Get moving', 'Social', 'Country'];
const r = (min: number, max: number, ideal: number, weight?: number): Range => (weight == null ? { min, max, ideal } : { min, max, ideal, weight });

export const PRESETS: Preset[] = [
  // The originals
  { group: 'Country', name: 'Sunny Backroads', description: 'Upbeat, good-mood country', ranges: {
    valence: r(0.6, 1, 0.78), energy: r(0.6, 0.9, 0.74), tempo: r(95, 140, 118), danceability: r(0.5, 0.85, 0.64), acousticness: r(0, 0.6, 0.25, 0.5) } },
  { group: 'Country', name: 'Front Porch', description: 'Warm, relaxed acoustic', ranges: {
    acousticness: r(0.6, 1, 0.8), energy: r(0.25, 0.55, 0.4), valence: r(0.4, 0.8, 0.6), tempo: r(70, 115, 95, 0.5) } },
  { group: 'Country', name: 'Tailgate', description: 'Loud, fast party anthems', ranges: {
    energy: r(0.75, 1, 0.86), danceability: r(0.6, 0.95, 0.72), valence: r(0.55, 1, 0.75), tempo: r(110, 155, 128) } },
  { group: 'Country', name: 'Heartbreak Hotel', description: 'Slow, low-mood ballads', ranges: {
    valence: r(0, 0.35, 0.2), energy: r(0.1, 0.5, 0.32), tempo: r(60, 100, 78, 0.5), acousticness: r(0.3, 1, 0.6, 0.5) } },
  { group: 'Everyday', name: 'Night Drive', description: 'Moody with steady momentum', ranges: {
    energy: r(0.4, 0.7, 0.55), valence: r(0.2, 0.5, 0.35), tempo: r(85, 122, 104), danceability: r(0.4, 0.75, 0.58) } },
  { group: 'Get moving', name: 'Workout', description: 'High energy, high tempo', ranges: {
    energy: r(0.8, 1, 0.9), tempo: r(120, 175, 140), danceability: r(0.55, 1, 0.7, 0.5) } },
  { group: 'Chill & focus', name: 'Deep Focus', description: 'Calm, few vocals', ranges: {
    instrumentalness: r(0.5, 1, 0.8), energy: r(0.15, 0.5, 0.32), speechiness: r(0, 0.1, 0.04) } },

  // Everyday
  { group: 'Everyday', name: 'Morning Boost', description: 'Bright and steady to start the day', ranges: {
    valence: r(0.55, 0.9, 0.72), energy: r(0.5, 0.8, 0.64), tempo: r(95, 130, 112, 0.5) } },
  { group: 'Everyday', name: 'Sunday Morning', description: 'Slow, warm and easy', ranges: {
    acousticness: r(0.45, 1, 0.7), energy: r(0.2, 0.5, 0.35), valence: r(0.45, 0.85, 0.65) } },
  { group: 'Everyday', name: 'Road Trip', description: 'Windows-down singalongs with momentum', ranges: {
    energy: r(0.55, 0.85, 0.7), valence: r(0.5, 0.9, 0.7), tempo: r(100, 140, 120), danceability: r(0.45, 0.85, 0.62, 0.5) } },
  { group: 'Everyday', name: 'Cooking & Cleaning', description: 'Upbeat background that keeps you moving', ranges: {
    energy: r(0.55, 0.85, 0.7), valence: r(0.6, 1, 0.78), danceability: r(0.55, 0.9, 0.7) } },
  { group: 'Everyday', name: 'Summer Days', description: 'Sunny, carefree and bright', ranges: {
    valence: r(0.65, 1, 0.8), energy: r(0.6, 0.9, 0.74), danceability: r(0.55, 0.9, 0.7) } },
  { group: 'Everyday', name: 'Golden Hour', description: 'Warm, easy evening glow', ranges: {
    energy: r(0.35, 0.65, 0.5), valence: r(0.45, 0.8, 0.6), acousticness: r(0.2, 0.8, 0.5, 0.5) } },

  // Mood
  { group: 'Mood', name: 'Feel Good', description: 'Happy songs, nothing heavy', ranges: {
    valence: r(0.7, 1, 0.85), energy: r(0.55, 0.9, 0.7) } },
  { group: 'Mood', name: 'Confidence Boost', description: 'Strutting, main-character energy', ranges: {
    energy: r(0.65, 0.95, 0.8), valence: r(0.5, 0.9, 0.7), danceability: r(0.55, 0.9, 0.72) } },
  { group: 'Mood', name: 'Sad Hours', description: 'Let it hurt: slow and low', ranges: {
    valence: r(0, 0.3, 0.15), energy: r(0.05, 0.45, 0.25), tempo: r(55, 100, 75, 0.5) } },
  { group: 'Mood', name: 'In My Feelings', description: 'Reflective, a little blue', ranges: {
    valence: r(0.15, 0.45, 0.3), energy: r(0.25, 0.55, 0.4) } },
  { group: 'Mood', name: 'Nostalgia', description: 'Bittersweet and looking back', ranges: {
    valence: r(0.35, 0.65, 0.5), energy: r(0.3, 0.6, 0.45), acousticness: r(0.2, 0.8, 0.5, 0.5) } },
  { group: 'Mood', name: 'Let It Out', description: 'Loud, angry, cathartic', ranges: {
    energy: r(0.8, 1, 0.9), valence: r(0, 0.4, 0.25), tempo: r(110, 180, 140, 0.5) } },

  // Chill & focus
  { group: 'Chill & focus', name: 'Chill', description: 'Low-key and easy', ranges: {
    energy: r(0.15, 0.45, 0.3), valence: r(0.35, 0.75, 0.55), tempo: r(60, 110, 88, 0.5) } },
  { group: 'Chill & focus', name: 'Coffee Shop', description: 'Soft, acoustic, conversation-friendly', ranges: {
    acousticness: r(0.5, 1, 0.75), energy: r(0.2, 0.5, 0.35), valence: r(0.4, 0.8, 0.58) } },
  { group: 'Chill & focus', name: 'Rainy Day', description: 'Gray skies, quiet and moody', ranges: {
    valence: r(0.15, 0.5, 0.35), energy: r(0.15, 0.45, 0.3), acousticness: r(0.4, 1, 0.65) } },
  { group: 'Chill & focus', name: 'Study Session', description: 'Calm, steady, light on lyrics', ranges: {
    energy: r(0.2, 0.5, 0.35), speechiness: r(0, 0.08, 0.04), instrumentalness: r(0.2, 1, 0.6, 0.5), valence: r(0.3, 0.7, 0.5, 0.5) } },
  { group: 'Chill & focus', name: 'Wind Down', description: 'Easing off at the end of the day', ranges: {
    energy: r(0.15, 0.45, 0.3), valence: r(0.35, 0.7, 0.5), tempo: r(60, 105, 85) } },
  { group: 'Chill & focus', name: 'Sleep', description: 'Very quiet and slow', ranges: {
    energy: r(0, 0.3, 0.15), tempo: r(50, 95, 70), acousticness: r(0.5, 1, 0.8), instrumentalness: r(0.2, 1, 0.6, 0.5) } },

  // Get moving
  { group: 'Get moving', name: 'Running', description: 'Steady, fast stride (around 160–180 steps a minute)', ranges: {
    energy: r(0.7, 1, 0.85), tempo: r(150, 180, 165), danceability: r(0.5, 1, 0.7, 0.5) } },
  { group: 'Get moving', name: 'Hype', description: 'Maximum energy, pre-game', ranges: {
    energy: r(0.85, 1, 0.92), danceability: r(0.6, 1, 0.75), valence: r(0.4, 1, 0.65, 0.5) } },
  { group: 'Get moving', name: 'Yoga & Stretch', description: 'Slow, spacious, calming', ranges: {
    energy: r(0.05, 0.4, 0.22), tempo: r(55, 100, 75, 0.5), acousticness: r(0.3, 1, 0.65, 0.5), instrumentalness: r(0.2, 1, 0.6, 0.5) } },

  // Social
  { group: 'Social', name: 'Dance Party', description: 'Made for moving, steady beat', ranges: {
    danceability: r(0.72, 1, 0.82), energy: r(0.7, 1, 0.82), valence: r(0.55, 1, 0.75), tempo: r(110, 135, 122) } },
  { group: 'Social', name: 'Cookout', description: 'Sunny, upbeat crowd-pleasers', ranges: {
    valence: r(0.65, 1, 0.8), energy: r(0.6, 0.9, 0.74), danceability: r(0.6, 0.95, 0.72) } },
  { group: 'Social', name: 'Dinner Party', description: 'Warm background, easy to talk over', ranges: {
    energy: r(0.3, 0.6, 0.45), valence: r(0.5, 0.85, 0.65), acousticness: r(0.2, 0.8, 0.5, 0.5), danceability: r(0.4, 0.75, 0.58, 0.5) } },
  { group: 'Social', name: 'Date Night', description: 'Smooth and romantic', ranges: {
    valence: r(0.4, 0.75, 0.58), energy: r(0.25, 0.55, 0.4), danceability: r(0.4, 0.75, 0.55, 0.5), acousticness: r(0.2, 0.8, 0.5, 0.5) } },
  { group: 'Social', name: 'Sing-Along', description: 'Big, happy, everybody knows the words', ranges: {
    valence: r(0.55, 0.95, 0.75), energy: r(0.55, 0.9, 0.72), instrumentalness: r(0, 0.1, 0.01, 0.5) } },
];

/** The preset a vibe came from: exact, or edited with the sliders ("Name (custom)"). */
export const presetOf = (name: string) => PRESETS.find((p) => name === p.name || name === `${p.name} (custom)`);

function rangeScore(v: number, r: Range, span: number): number {
  if (v < r.min || v > r.max) {
    const off = (v < r.min ? r.min - v : v - r.max) / span;
    return -off * 4; // outside the range: negative, and worse the further out
  }
  const edge = v < r.ideal ? r.ideal - r.min : r.max - r.ideal;
  return edge === 0 ? 1 : 1 - (Math.abs(v - r.ideal) / edge) * 0.5; // 1 at ideal, 0.5 at the range edge
}

function featureScore(key: FeatureKey, v: number, r: Range): number {
  const span = SCALE[key][1] - SCALE[key][0];
  // A 70 BPM song can feel like 140, so tempo takes the best of half, normal and double time.
  if (key === 'tempo') return Math.max(...[v, v * 2, v / 2].map((t) => rangeScore(t, r, span)));
  return rangeScore(v, r, span);
}

/** True when every checked slider's value is inside its range (the Strict option). */
export function inRanges(f: Features, vibe: Vibe): boolean {
  return (Object.entries(vibe.ranges) as [FeatureKey, Range][]).every(([k, r]) => { const v = f[k]; return v == null || featureScore(k, v, r) >= 0.5; });
}

export function scoreTrack(f: Features, vibe: Vibe): number {
  if (f.status !== 'ok') return -Infinity;
  if ((f.speechiness ?? 0) > 0.33 || (f.liveness ?? 0) > 0.8) return -Infinity; // skits, talk, live recordings
  let total = 0, weights = 0;
  for (const [k, r] of Object.entries(vibe.ranges) as [FeatureKey, Range][]) {
    const v = f[k];
    if (v == null) continue;
    const w = r.weight ?? 1;
    total += featureScore(k, v, r) * w;
    weights += w;
  }
  return weights ? total / weights : 0;
}

export type Scored = { track: Track; f: Features; score: number; hit?: number };
/** Energy shape when flow ordering is on. */
export type Flow = 'arc' | 'build' | 'winddown' | 'even';
export const FLOW_LABELS: Record<Flow, string> = {
  arc: 'Warm up, peak, cool down', build: 'Build up', winddown: 'Wind down', even: 'Even (just smooth)',
};

export type BuildOpts = {
  length: number; // songs, or minutes when byTime
  byTime?: boolean;
  spacing: number; // at least this many other songs between two by the same artist
  perArtist: number; // max songs per artist
  minScore: number;
  hits: number; // -1 deep cuts … 0 either … 1 your favorites
  flow: Flow | null; // null = no flow ordering (best matches, shuffled a little)
  pinned?: Scored[]; // always included
  avoid?: Set<string>; // songs to use only if needed (the last version of a refreshed playlist)
};

/** Picks the songs, then orders them. */
export function buildPlaylist(cands: Scored[], opts: BuildOpts): Scored[] {
  const pinned = opts.pinned ?? [];
  const pinnedIds = new Set(pinned.map((p) => p.track.id));
  // Ranking: vibe match, nudged by the hits slider, plus a little randomness for a fresh mix each time.
  const rank = (c: Scored) => c.score + opts.hits * ((c.hit ?? 0) * 2 - 1) * 0.4 - (opts.avoid?.has(c.track.id) ? 0.3 : 0) + Math.random() * 0.12;
  const good = cands
    .filter((c) => c.score >= opts.minScore && !pinnedIds.has(c.track.id))
    .map((c) => ({ c, k: rank(c) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.c);

  const perArtist = new Map<string, number>();
  const picked: Scored[] = [];
  let ms = 0;
  const full = () => (opts.byTime ? ms >= opts.length * 60_000 : picked.length >= opts.length);
  const take = (c: Scored) => {
    perArtist.set(c.track.artistId, (perArtist.get(c.track.artistId) ?? 0) + 1);
    picked.push(c); ms += c.track.durationMs || 210_000;
  };
  pinned.forEach(take);
  for (const c of good) {
    if (full()) break;
    if ((perArtist.get(c.track.artistId) ?? 0) >= opts.perArtist) continue;
    // In time mode, skip a song that would overshoot by more than 3 minutes.
    if (opts.byTime && ms + (c.track.durationMs || 0) > opts.length * 60_000 + 180_000) continue;
    take(c);
  }
  return opts.flow ? orderByFlow(picked, opts.flow, opts.spacing) : spaceArtists(picked, opts.spacing);
}

/** Keeps the order but moves songs so the same artist doesn't come back within `gap` songs (when possible). */
export function spaceArtists(list: Scored[], gap: number): Scored[] {
  const out: Scored[] = [];
  const left = [...list];
  while (left.length) {
    const counts = new Map<string, number>();
    left.forEach((s) => counts.set(s.track.artistId, (counts.get(s.track.artistId) ?? 0) + 1));
    let i = -1;
    for (let g = gap; i === -1 && g >= 0; g--) { // nothing fits: relax the gap a step
      const recent = new Set(out.slice(Math.max(0, out.length - g)).map((s) => s.track.artistId));
      const ok = (s: Scored) => !recent.has(s.track.artistId);
      // An artist with lots of songs left has to go now, or they'll bunch up at the end.
      const urgent = left.findIndex((s) => ok(s) && ((counts.get(s.track.artistId) ?? 0) - 1) * (g + 1) >= left.length - 1);
      i = urgent !== -1 ? urgent : left.findIndex(ok);
    }
    out.push(...left.splice(i === -1 ? 0 : i, 1));
  }
  return fixSpacing(out, gap);
}

/** Swaps songs around to remove any "same artist too soon" spots the first pass couldn't avoid. */
function fixSpacing(o: Scored[], gap: number): Scored[] {
  if (gap < 1) return o;
  const clashes = () => o.reduce((n, s, i) => n + o.slice(Math.max(0, i - gap), i).filter((x) => x.track.artistId === s.track.artistId).length, 0);
  let cur = clashes();
  for (let pass = 0; pass < 3 && cur > 0; pass++) {
    for (let i = 0; i < o.length && cur > 0; i++) {
      for (let j = 0; j < o.length; j++) {
        if (i === j || o[i].track.artistId === o[j].track.artistId) continue;
        [o[i], o[j]] = [o[j], o[i]];
        const c = clashes();
        if (c < cur) { cur = c; break; }
        [o[i], o[j]] = [o[j], o[i]];
      }
    }
  }
  return o;
}

/** Camelot wheel position (1–12) and letter, so neighbors in key mix smoothly. */
function camelot(f: Features): [number, 'A' | 'B'] | null {
  if (f.key == null || f.key < 0 || f.mode == null) return null;
  const major = f.mode === 1 ? f.key : (f.key + 3) % 12; // a minor key sits with its relative major
  return [(((major * 7) % 12) + 7) % 12 + 1, f.mode === 1 ? 'B' : 'A'];
}
function keyCost(a: Features, b: Features): number {
  const x = camelot(a), y = camelot(b);
  if (!x || !y) return 0.3; // unknown: neutral
  const d = Math.min(Math.abs(x[0] - y[0]), 12 - Math.abs(x[0] - y[0]));
  if (d === 0) return 0; // same key, or relative major/minor
  if (d === 1 && x[1] === y[1]) return 0.1; // one step around the wheel
  return Math.min(1, (d + (x[1] !== y[1] ? 1 : 0)) / 4);
}
function tempoCost(a: Features, b: Features): number {
  if (a.tempo == null || b.tempo == null) return 0.3;
  const d = Math.min(Math.abs(a.tempo - b.tempo), Math.abs(a.tempo * 2 - b.tempo), Math.abs(a.tempo - b.tempo * 2));
  return Math.min(1, d / 30);
}
const intensity = (f: Features) => (f.energy ?? 0.5) * 0.8 + (((f.tempo ?? 110) - 60) / 120) * 0.2;

/**
 * DJ-style order: follows an energy shape and picks each next song so key and tempo
 * change smoothly, while keeping the same artist apart.
 */
export function orderByFlow(list: Scored[], flow: Flow, gap = 1): Scored[] {
  if (list.length < 3) return list;
  // Targets are the playlist's own energy levels rearranged into the shape, so the shape
  // always fits the songs you have: build = low to high, arc = up to a peak then back down.
  const v = list.map((s) => intensity(s.f)).sort((a, b) => a - b);
  let targets: number[];
  if (flow === 'build') targets = v;
  else if (flow === 'winddown') targets = [...v].reverse();
  else if (flow === 'arc') {
    const up = v.filter((_, i) => i % 2 === 0), down = v.filter((_, i) => i % 2 === 1).reverse();
    targets = [...up, ...down];
  } else targets = list.map(() => v[v.length >> 1]);
  const spread = Math.max(0.05, v[v.length - 1] - v[0]);
  const energyW = flow === 'even' ? 0.5 : 3;
  // Even: each song's energy stays close to the one before it. Small steps are nearly free, so the
  // playlist can drift gently and key/tempo still pick among nearby songs; big jumps cost a lot.
  const stepCost = (a: Scored, b: Scored) => {
    const step = Math.abs(intensity(a.f) - intensity(b.f)) / spread;
    return step * 0.5 + Math.max(0, step - 0.1) * 6;
  };
  const place = (s: Scored, i: number, order: Scored[]) => {
    let cost = (energyW * Math.abs(intensity(s.f) - targets[i])) / spread;
    const prev = order[i - 1];
    if (prev) {
      cost += keyCost(prev.f, s.f) * 0.5 + tempoCost(prev.f, s.f) * 0.5;
      if (flow === 'even') cost += stepCost(prev, s);
    }
    for (let k = Math.max(0, i - gap); k < i; k++) if (order[k].track.artistId === s.track.artistId) cost += 5; // spacing wins unless impossible
    return cost;
  };
  // First pass: greedy, one position at a time.
  const left = [...list];
  const out: Scored[] = [];
  while (left.length) {
    let best = 0, bestCost = Infinity;
    left.forEach((s, j) => { const c = place(s, out.length, out); if (c < bestCost) { bestCost = c; best = j; } });
    out.push(...left.splice(best, 1));
  }
  // Then tidy up: swap pairs while that lowers the total (fixes leftovers the greedy pass stranded at the end).
  const total = (o: Scored[]) => o.reduce((a, s, i) => a + place(s, i, o), 0);
  let cur = total(out);
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    for (let i = 0; i < out.length - 1; i++) {
      for (let j = i + 1; j < out.length; j++) {
        [out[i], out[j]] = [out[j], out[i]];
        const t = total(out);
        if (t < cur - 1e-9) { cur = t; improved = true; } else [out[i], out[j]] = [out[j], out[i]];
      }
    }
    if (!improved) break;
  }
  return out;
}

/** Turns slider values into plain words, e.g. "High-energy, feel-good, fast (120–150 BPM) and danceable." */
export function describeVibe(v: Vibe): { sentence: string; name: string } {
  const words: string[] = [];
  const nameParts: string[] = [];
  const r = v.ranges;
  const mid = (x: Range) => (x.min + x.max) / 2;
  const wide = (k: FeatureKey, x: Range) => (x.max - x.min) / (SCALE[k][1] - SCALE[k][0]) > 0.75; // basically "any"

  if (r.energy && !wide('energy', r.energy)) {
    const m = mid(r.energy);
    const w = m < 0.35 ? 'low-energy' : m < 0.6 ? 'medium-energy' : m < 0.8 ? 'high-energy' : 'all-out';
    words.push(w); nameParts.push(m < 0.35 ? 'Mellow' : m < 0.6 ? 'Easy' : m < 0.8 ? 'Upbeat' : 'Amped');
  }
  if (r.valence && !wide('valence', r.valence)) {
    const m = mid(r.valence);
    const w = m < 0.3 ? 'sad' : m < 0.5 ? 'moody' : m < 0.7 ? 'warm' : 'feel-good';
    words.push(w); nameParts.push(m < 0.3 ? 'Heartache' : m < 0.5 ? 'Moody' : m < 0.7 ? 'Warm' : 'Feel-Good');
  }
  if (r.tempo && !wide('tempo', r.tempo)) {
    const m = mid(r.tempo);
    const w = m < 85 ? 'slow' : m < 115 ? 'mid-tempo' : m < 140 ? 'fast' : 'very fast';
    words.push(`${w} (${Math.round(r.tempo.min)}–${Math.round(r.tempo.max)} BPM)`);
  }
  if (r.danceability && !wide('danceability', r.danceability)) {
    const m = mid(r.danceability);
    if (m >= 0.65) { words.push('danceable'); nameParts.push('Groove'); } else if (m < 0.35) words.push('not built for dancing');
  }
  if (r.acousticness && !wide('acousticness', r.acousticness)) {
    const m = mid(r.acousticness);
    if (m >= 0.6) { words.push('mostly acoustic'); nameParts.push('Acoustic'); } else if (m < 0.35) words.push('full-band or produced');
  }
  if (r.instrumentalness && !wide('instrumentalness', r.instrumentalness)) {
    const m = mid(r.instrumentalness);
    if (m >= 0.5) { words.push('mostly instrumental'); nameParts.push('Instrumental'); } else if (r.instrumentalness.max < 0.3) words.push('with vocals');
  }
  if (r.speechiness && r.speechiness.max <= 0.15) words.push('little or no talking');

  if (words.length === 0) return { sentence: 'Anything goes. Narrow a few sliders to give it a vibe.', name: 'Anything Goes' };
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
  return {
    sentence: `${list[0].toUpperCase()}${list.slice(1)} songs.`,
    name: `${nameParts.slice(0, 3).join(' ') || 'Custom'} Mix`,
  };
}

/** Custom starts with every slider on, copying any ranges the current vibe already has. */
export function customFrom(v: Vibe): Vibe {
  const ranges: Vibe['ranges'] = {};
  for (const k of Object.keys(SCALE) as FeatureKey[]) {
    const [lo, hi] = SCALE[k];
    ranges[k] = v.ranges[k] ? { ...v.ranges[k]! } : { min: lo, max: hi, ideal: (lo + hi) / 2, weight: 0.5 };
  }
  return { name: 'Custom', description: '', ranges };
}

const HALF_WIDTH: Record<FeatureKey, number> = {
  energy: 0.15, valence: 0.17, danceability: 0.15, acousticness: 0.2, instrumentalness: 0.2, speechiness: 0.1, tempo: 16,
};
const clamp = (k: FeatureKey, v: number) => Math.min(SCALE[k][1], Math.max(SCALE[k][0], v));

/** Puts a range around a target value, e.g. energy 0.7 → 0.55–0.85. */
export function rangeAround(k: FeatureKey, ideal: number, half = HALF_WIDTH[k], weight?: number): Range {
  const r: Range = { min: clamp(k, ideal - half), max: clamp(k, ideal + half), ideal: clamp(k, ideal) };
  if (weight != null) r.weight = weight;
  return r;
}

/** The middle of a few songs' features, and how far apart they are. */
export function seedStats(fs: Features[], trim = false) {
  const out = {} as Record<FeatureKey, { mean: number; lo: number; hi: number }>;
  for (const k of Object.keys(SCALE) as FeatureKey[]) {
    const v = fs.map((f) => f[k]).filter((x): x is number => x != null).sort((a, b) => a - b);
    if (!v.length) continue;
    // trim: use the middle half, so a few odd songs don't stretch the range
    const lo = trim ? v[Math.floor(v.length * 0.25)] : v[0], hi = trim ? v[Math.ceil(v.length * 0.75) - 1] : v[v.length - 1];
    out[k] = { mean: v.reduce((a, b) => a + b, 0) / v.length, lo, hi };
  }
  return out;
}

/** A vibe centered on the songs you picked, a bit wider than they are so there's room to find more. */
export function vibeFromSongs(fs: Features[], name = 'More like these', trim = false): Vibe {
  const st = seedStats(fs, trim);
  const ranges: Vibe['ranges'] = {};
  for (const [k, s] of Object.entries(st) as [FeatureKey, { mean: number; lo: number; hi: number }][]) {
    const half = Math.max(HALF_WIDTH[k], (s.hi - s.lo) / 2 + HALF_WIDTH[k] / 3);
    if (k === 'speechiness') { ranges[k] = { min: 0, max: Math.max(0.15, s.hi + 0.05), ideal: s.mean, weight: 0.5 }; continue; }
    if (k === 'instrumentalness') {
      ranges[k] = s.hi < 0.25 ? { min: 0, max: 0.3, ideal: s.mean, weight: 0.5 } : rangeAround(k, s.mean, half, 0.7);
      continue;
    }
    ranges[k] = rangeAround(k, s.mean, half, k === 'tempo' ? 0.6 : undefined);
  }
  return { name, description: describeVibe({ name, description: '', ranges }).sentence, ranges };
}
