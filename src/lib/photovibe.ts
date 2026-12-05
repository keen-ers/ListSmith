// Vibe from a photo. The picture never leaves the device: it is shrunk on a canvas and its light and
// colors are measured (brightness, contrast, how colorful it is, warm vs cool, which hues lead).
// Those turn into a vibe the same way a color grade sets a mood in film: bright and warm → happy,
// colorful and punchy → energetic, soft and muted → mellow and acoustic, dark and blue → moody.
// Then a small copy goes to Cloudflare's image recognizer (lib/scene.ts) to see what's in it: a beach,
// a campfire, a gym. A recognized scene nudges the vibe and names it. If that's offline, colors alone decide.
import { describeVibe, rangeAround, type Vibe } from './vibes';
import { recognize, type Scene } from './scene';

export type PhotoRead = {
  vibe: Vibe;
  palette: string[]; // up to 5 main colors, most common first
  notes: string[]; // what it noticed, in plain words
  url: string; // a small copy of the photo to show (data URL)
  scene: Scene | null; // what the recognizer saw, if anything useful
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

async function loadImage(file: File): Promise<HTMLImageElement | ImageBitmap> {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file); } catch { /* fall back (e.g. HEIC on some browsers) */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error("That picture couldn't be opened. Try a JPG or PNG.")); img.src = url; });
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** Reads a photo and turns its look into a vibe. */
export async function vibeFromPhoto(file: File): Promise<PhotoRead> {
  const img = await loadImage(file);
  const w0 = 'naturalWidth' in img ? img.naturalWidth : img.width, h0 = 'naturalHeight' in img ? img.naturalHeight : img.height;
  const k = 96 / Math.max(w0, h0);
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  // A thumbnail to show next to the result.
  const t = document.createElement('canvas'); const tk = 240 / Math.max(w0, h0);
  t.width = Math.round(w0 * tk); t.height = Math.round(h0 * tk);
  t.getContext('2d')!.drawImage(img, 0, 0, t.width, t.height);
  const url = t.toDataURL('image/jpeg', 0.8);
  // A 224 px copy for the recognizer (what it was trained on), sent while the colors are measured.
  const r = document.createElement('canvas'); const rk = 224 / Math.min(w0, h0);
  r.width = Math.round(w0 * rk); r.height = Math.round(h0 * rk);
  r.getContext('2d')!.drawImage(img, 0, 0, r.width, r.height);
  const sceneP = new Promise<Blob | null>((ok) => r.toBlob(ok, 'image/jpeg', 0.85)).then((b) => (b ? recognize(b) : null)).catch(() => null);

  let n = 0, sumL = 0, sumL2 = 0, sumS = 0, warm = 0, cool = 0, green = 0, satW = 0, rg = 0, yb = 0, rg2 = 0, yb2 = 0;
  let darkVivid = 0;
  const bins = new Map<string, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const [hue, s, l] = rgbToHsl(r, g, b);
    n++; sumL += l; sumL2 += l * l; sumS += s;
    const ws = s * (1 - Math.abs(l - 0.5) * 1.6); // how much this pixel's hue really shows
    if (ws > 0.08) {
      satW += ws;
      if (hue < 60 || hue >= 330) warm += ws; // red, orange, gold
      else if (hue < 160) green += ws;
      else cool += ws; // cyan, blue, violet
    }
    if (l > 0.35 && l < 0.8 && s > 0.7) darkVivid++; // vivid lights (they only count as neon when the photo is dark overall)
    // Hasler & Süsstrunk colorfulness.
    const a = r - g, bb = 0.5 * (r + g) - b; rg += a; yb += bb; rg2 += a * a; yb2 += bb * bb;
    const key = `${r >> 5},${g >> 5},${b >> 5}`;
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bin.n++; bin.r += r; bin.g += g; bin.b += b; bins.set(key, bin);
  }
  if (!n) throw new Error("That picture looks empty.");
  const L = sumL / n, contrast = Math.sqrt(Math.max(0, sumL2 / n - L * L)), S = sumS / n;
  const mrg = rg / n, myb = yb / n;
  const colorful = (Math.sqrt(Math.max(0, rg2 / n - mrg * mrg) + Math.max(0, yb2 / n - myb * myb)) + 0.3 * Math.hypot(mrg, myb)) / 110; // ~0 grey, ~1 very colorful
  const tot = satW || 1, warmth = warm / tot, coolness = cool / tot, greenness = green / tot;
  const neon = L < 0.35 ? darkVivid / n : 0;

  // Light and color → audio features.
  const punch = clamp01(contrast / 0.3), vivid = clamp01(colorful), lights = clamp01(neon * 6);
  let energy = clamp01(0.12 + 0.42 * vivid + 0.3 * punch + 0.15 * S + 0.2 * lights - (L < 0.25 ? 0.1 : 0));
  let valence = clamp01(0.12 + 0.55 * clamp01((L - 0.15) / 0.6) + 0.3 * warmth - 0.18 * coolness * (L < 0.45 ? 1 : 0.4) + 0.12 * S);
  let acoustic = clamp01(0.75 - 0.6 * vivid - 0.3 * lights + 0.25 * greenness + 0.15 * warmth * (1 - S) - 0.2 * punch);
  let dance = clamp01(0.3 + 0.35 * vivid + 0.4 * lights + 0.1 * punch - 0.15 * greenness);
  let tempo = Math.round(78 + 72 * energy);
  const scene = await sceneP;
  if (scene) {
    const d = scene.nudge;
    energy = clamp01(energy + (d.energy ?? 0)); valence = clamp01(valence + (d.valence ?? 0));
    acoustic = clamp01(acoustic + (d.acoustic ?? 0)); dance = clamp01(dance + (d.dance ?? 0));
    tempo = Math.round(Math.min(170, Math.max(60, tempo + (d.tempo ?? 0) + 72 * (d.energy ?? 0))));
  }

  const ranges: Vibe['ranges'] = {
    energy: rangeAround('energy', energy),
    valence: rangeAround('valence', valence),
    acousticness: rangeAround('acousticness', acoustic, 0.3, 0.6),
    danceability: rangeAround('danceability', dance, 0.25, 0.5),
    tempo: rangeAround('tempo', tempo, 22, 0.4),
  };

  // What it noticed, and a name.
  const notes: string[] = [];
  const bright = L > 0.62 ? 'bright' : L < 0.3 ? 'dark' : 'medium light';
  notes.push(`${bright[0].toUpperCase()}${bright.slice(1)}${contrast > 0.26 ? ', high contrast' : contrast < 0.12 ? ', soft contrast' : ''}`);
  notes.push(colorful > 0.55 ? 'very colorful' : colorful < 0.18 ? 'muted, almost grey' : 'some color');
  const lead = warmth > 0.55 ? 'warm tones lead' : coolness > 0.55 ? 'cool blues lead' : greenness > 0.45 ? 'greens lead' : 'mixed tones';
  notes.push(lead);
  if (neon > 0.04) notes.push('bright lights in the dark');

  const looks =
    neon > 0.04 && L < 0.35 ? 'Neon Night'
    : L < 0.28 ? (coolness > 0.5 ? 'Midnight Blue' : 'After Dark')
    : greenness > 0.45 ? (L > 0.55 ? 'Green and Gold' : 'Deep Woods')
    : warmth > 0.55 && L > 0.5 ? (colorful > 0.5 ? 'Sunset Fire' : 'Golden Glow')
    : warmth > 0.55 ? 'Ember'
    : coolness > 0.55 && L > 0.55 ? (S > 0.35 ? 'Open Water' : 'Clear Sky')
    : coolness > 0.55 ? 'Blue Hour'
    : colorful < 0.18 ? (L > 0.6 ? 'Soft Light' : 'Grey Day')
    : colorful > 0.55 ? 'Full Color'
    : 'Snapshot';
  if (scene) notes.unshift(`looks like ${scene.saw}`);
  const name = scene?.name ?? looks;
  const vibe: Vibe = { name: `Photo: ${name}`, description: '', ranges };
  vibe.description = `From a photo (${notes.join(', ')}). ${describeVibe(vibe).sentence}`;

  // Main colors: the biggest color bins, skipping near-duplicates.
  const palette: string[] = [];
  for (const b of [...bins.values()].sort((a, z) => z.n - a.n)) {
    const hex = '#' + [b.r, b.g, b.b].map((v) => Math.round(v / b.n).toString(16).padStart(2, '0')).join('');
    palette.push(hex);
    if (palette.length >= 5) break;
  }
  return { vibe, palette, notes, url, scene };
}
