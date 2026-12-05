// AI vibe box. A language model on your own Cloudflare account reads the feel of what you typed
// (energy, mood, tempo, danceability, acoustic, vocals, and genres you name). Everything else
// (length, years, flow, explicit, holiday songs, max per artist, favorites) comes from the
// word-matching reader, which only changes those when you say so directly. So the AI can't
// flip your filters on its own.
import { aiRun, AIError, TEXT_MODELS } from './cfai';
import { parseVibeText, type Parsed } from './vibetext';
import { PRESETS, rangeAround, SCALE, type FeatureKey, type Vibe } from './vibes';

const FEATURES: [FeatureKey, string][] = [
  ['energy', '0-1 (calm → intense)'],
  ['valence', '0-1 (sad, dark → happy, bright)'],
  ['tempo', 'BPM 50-180'],
  ['danceability', '0-1'],
  ['acousticness', '0-1 (electric, produced → acoustic)'],
  ['instrumentalness', '0-1 (vocals → no vocals)'],
];

const anchors = () => PRESETS.map((p) => {
  const v = (k: FeatureKey) => p.ranges[k]?.ideal;
  const parts = (['energy', 'valence', 'tempo', 'acousticness'] as FeatureKey[]).filter((k) => v(k) != null).map((k) => `${k} ${v(k)}`);
  return `${p.name} (${p.description}): ${parts.join(', ')}`;
}).join('\n');

function messages(text: string, crates: string[]) {
  const system = `You set the sound of a playlist from a short description. Reply with one JSON object only, no other text.

Keys:
${FEATURES.map(([k, d]) => `"${k}": [min, max]  ${d}`).join('\n')}
"preset": the closest preset name below, or null
"crates": genres the description names, picked only from: ${JSON.stringify(crates)} (empty if none are named)
"summary": what you understood, at most 6 words

Rules:
- Always give energy and valence. Give the other keys only when the description points to them.
- Ranges are usually 0.2 to 0.35 wide (tempo about 30 BPM). Narrower only when the description is exact.
- Think about what the moment feels like: "rainy Sunday" is calm and a little low, "pregame" is loud and happy, "breakup drive" is mid energy and sad.
- Don't guess genres. Only list a crate if the description names that genre or one close to it.

Reference presets (ideal values):
${anchors()}`;
  return [{ role: 'system', content: system }, { role: 'user', content: text }];
}

const num = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : typeof x === 'string' && x.trim() && isFinite(+x) ? +x : null);
const squash = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const SYNONYMS: Record<string, string[]> = { hiphop: ['rap', 'hiphop', 'hip hop'], randb: ['rnb', 'randb', 'r and b'], christian: ['christian', 'worship', 'gospel', 'ccm', 'praise'], electronic: ['edm', 'electronic', 'dance music'] };

/** Text the model returned, from either reply shape Workers AI uses. */
function replyText(res: any): string {
  if (typeof res?.response === 'string') return res.response;
  if (res?.response && typeof res.response === 'object') return JSON.stringify(res.response);
  return res?.choices?.[0]?.message?.content ?? '';
}

/** Reads a typed vibe with AI. Throws when Cloudflare can't be used, so the caller can fall back to word matching. */
export async function aiParseVibe(text: string, crateSubs: Record<string, string[]>, thisYear = new Date().getFullYear()): Promise<Parsed> {
  // Filters, length, years and named crates: the word reader, which only acts on direct phrases.
  const words = parseVibeText(text, crateSubs, thisYear);
  const crates = Object.keys(crateSubs).filter((c) => c !== 'Not in library' && c !== 'No crate');

  let raw: Record<string, any> | null = null, lastErr: unknown;
  for (const model of TEXT_MODELS) {
    try {
      const res = await aiRun(model, { messages: messages(text, crates), max_tokens: 700, temperature: 0.2 });
      const m = replyText(res).match(/\{[\s\S]*\}/);
      raw = m ? JSON.parse(m[0]) : null;
      if (raw) break;
    } catch (e) {
      lastErr = e;
      if (e instanceof AIError && /allowance|accept|isn’t on this server/.test(e.message)) throw e; // no point trying another model
    }
  }
  if (!raw) throw lastErr instanceof Error ? lastErr : new AIError('The AI answer couldn’t be read.');

  const out: Parsed = { ...words, crates: [...words.crates], ranges: {}, understood: [], unknown: [] };
  const preset = PRESETS.find((p) => p.name.toLowerCase() === String(raw!.preset ?? '').toLowerCase());
  if (preset) out.preset = preset.name;
  for (const [k] of FEATURES) {
    const v = raw[k];
    let a: number | null = null, b: number | null = null;
    if (Array.isArray(v)) { a = num(v[0]); b = num(v[1]); } else if (num(v) != null) a = b = num(v);
    if (a == null || b == null) continue;
    const [lo, hi] = SCALE[k];
    if (k !== 'tempo' && (a > 1 || b > 1) && a <= 100 && b <= 100) { a /= 100; b /= 100; } // "70" meaning 0.7
    a = Math.min(hi, Math.max(lo, a)); b = Math.min(hi, Math.max(lo, b));
    if (a > b) [a, b] = [b, a];
    const narrow = b - a < (k === 'tempo' ? 12 : 0.12);
    const r = narrow ? rangeAround(k, (a + b) / 2, k === 'tempo' ? 15 : 0.12) : { min: +a.toFixed(2), max: +b.toFixed(2), ideal: +((a + b) / 2).toFixed(2) };
    if (k === 'tempo' || k === 'danceability' || k === 'instrumentalness') r.weight = 0.6;
    out.ranges[k] = r;
  }
  // An exact BPM you typed beats the model's guess.
  if (words.ranges.tempo && /bpm/i.test(text)) out.ranges.tempo = words.ranges.tempo;
  if (!Object.keys(out.ranges).length && preset) out.ranges = structuredClone(preset.ranges) as Vibe['ranges'];

  // Genres: the model's picks only count if the text actually names them.
  const said = squash(text);
  const named = (c: string) => {
    const sc = squash(c);
    return said.includes(sc) || (sc.length > 5 && said.includes(sc.slice(0, 5))) || (SYNONYMS[sc] ?? []).some((w) => said.includes(squash(w)))
      || (crateSubs[c] ?? []).some((s) => s !== 'Other' && said.includes(squash(s)));
  };
  for (const c of Array.isArray(raw.crates) ? raw.crates : []) {
    const f = crates.find((x) => x.toLowerCase() === String(c).toLowerCase());
    if (f && named(f) && !out.crates.includes(f)) out.crates.push(f);
  }

  const summary = typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 60) : '';
  out.understood = [summary || (preset ? `like ${preset.name}` : 'custom sound'), ...words.settings,
    ...out.crates.filter((c) => !words.crates.includes(c)).map((c) => `${c} crate`)];
  return out;
}
