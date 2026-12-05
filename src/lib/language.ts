// Guesses a song's language so playlists can stick to the languages you listen to.
// Nothing tells us the language outright (Spotify, ReccoBeats and Deezer don't say), so this combines:
//   1. the title's alphabet (Korean, Japanese, Chinese, Cyrillic, Arabic, Hebrew, Hindi, Thai: certain),
//   2. common words in the title (the, you, love / el, amor, corazón / je, mon / ich, und …),
//   3. the artist's genre tags (latin, reggaeton, k-pop, j-pop, sertanejo, chanson, schlager …).
// A song it can't place is kept, so it only removes songs it's fairly sure about.
import { load, KEYS } from './persist';
import type { Artist, Track } from './db';

export const LANGUAGES: Record<string, string> = {
  en: 'English', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', it: 'Italian',
  ko: 'Korean', ja: 'Japanese', zh: 'Chinese', ru: 'Russian', ar: 'Arabic', he: 'Hebrew', hi: 'Hindi', th: 'Thai',
};
export const getLanguages = () => load<string[]>(KEYS.languages, []);
/** Your browser's language, as a starting suggestion in setup. */
export const browserLanguage = () => { const l = (navigator.language || 'en').slice(0, 2).toLowerCase(); return l in LANGUAGES ? l : 'en'; };

const SCRIPTS: [RegExp, string][] = [
  [/[가-힯ᄀ-ᇿ]/, 'ko'], [/[぀-ヿ]/, 'ja'], [/[一-鿿]/, 'zh'], [/[Ѐ-ӿ]/, 'ru'],
  [/[؀-ۿ]/, 'ar'], [/[֐-׿]/, 'he'], [/[ऀ-ॿ]/, 'hi'], [/[฀-๿]/, 'th'],
];
const WORDS: Record<string, string[]> = {
  en: ['the', 'you', 'your', 'i', "i'm", 'me', 'my', 'love', 'and', 'of', 'in', 'it', "don't", 'we', 'to', 'on', 'be', 'all', 'is', 'what', 'when', 'for', 'like', 'just', 'get', 'go', 'no', 'one', 'got', 'baby', 'heart', 'night', 'time', 'down', 'up', 'out', 'girl', 'man', 'home', 'way', 'back', 'never', 'this', 'that', 'with', 'from', 'about'],
  es: ['el', 'la', 'los', 'las', 'que', 'mi', 'tu', 'te', 'amor', 'corazón', 'y', 'con', 'para', 'por', 'sin', 'qué', 'yo', 'eres', 'quiero', 'vida', 'noche', 'como', 'una', 'un', 'del', 'se', 'me', 'nos', 'mujer', 'bonita', 'mía', 'contigo', 'más', 'otra', 'vez', 'dime', 'baila', 'tú', 'ti', 'pero', 'porque', 'cuando', 'adiós', 'señor', 'dios', 'es', 'está', 'aquí', 'él', 'grande', 'mucho', 'gente', 'bésame', 'cielo', 'santo', 'gracias', 'siempre', 'nunca', 'solo', 'sola', 'loco', 'loca', 'fuego', 'tiempo', 'sol', 'luna', 'besos', 'beso', 'ojos', 'mundo', 'nada', 'hoy'],
  pt: ['não', 'você', 'coração', 'meu', 'minha', 'eu', 'é', 'do', 'da', 'um', 'uma', 'saudade', 'pra', 'pro', 'muito', 'amor', 'te', 'que', 'sem', 'mais', 'nós', 'vida'],
  fr: ['le', 'les', 'je', 'tu', 'mon', 'ma', 'est', 'pas', 'avec', 'qui', 'et', 'dans', 'sur', 'toi', 'moi', 'amour', 'pour', 'une', 'des', 'du', "c'est", "j'ai", 'ne', 'au'],
  de: ['der', 'die', 'das', 'ich', 'und', 'nicht', 'mein', 'meine', 'du', 'ist', 'mit', 'ein', 'eine', 'liebe', 'auf', 'für', 'dich', 'mich', 'wir', 'nacht', 'zu'],
  it: ['il', 'lo', 'gli', 'che', 'mio', 'mia', 'sei', 'non', 'per', 'con', 'una', 'amore', 'cuore', 'della', 'ti', 'io', 'tu', 'notte'],
};
const SPECIAL: [RegExp, string][] = [[/[ñ¿¡]/, 'es'], [/[áíóú]/, 'es'], [/[ãõç]/, 'pt'], [/[ß]/, 'de'], [/[èêàùœ]/, 'fr']];
// Genre tags that mean an artist sings mostly in one language.
const TAGS: [RegExp, string][] = [
  [/\b(latin|latino|reggaeton|urbano|spanish|español|regional mexican|musica mexicana|mexican|corridos?|banda|norteño|cumbia|bachata|salsa|merengue|ranchera|mariachi|tejano|latin pop|flamenco|trap latino)\b/i, 'es'],
  [/\b(k-?pop|korean|k-?rap|k-?indie|k-?r&b)\b/i, 'ko'], [/\b(j-?pop|j-?rock|japanese|anime|city pop|vocaloid)\b/i, 'ja'],
  [/\b(c-?pop|mandopop|cantopop|chinese)\b/i, 'zh'], [/\b(mpb|sertanejo|funk carioca|brazilian|pagode|forró|axé|bossa nova|portuguese|fado)\b/i, 'pt'],
  [/\b(french|chanson|variété française|rap français|francophone)\b/i, 'fr'], [/\b(german|schlager|deutschrap|neue deutsche|deutsch)\b/i, 'de'],
  [/\b(italian|canzone)\b/i, 'it'], [/\b(russian)\b/i, 'ru'], [/\b(arabic|arab)\b/i, 'ar'], [/\b(bollywood|hindi|filmi|desi)\b/i, 'hi'],
];

const clean = (title: string) => title.replace(/\s*[([].*?[)\]]/g, ' ').replace(/\s+-\s+.*$/, '').toLowerCase();

/** The title's own evidence: a language it's sure of (by alphabet), or word counts. */
function fromTitle(title: string): { sure?: string; counts: Map<string, number> } {
  const t = clean(title);
  const counts = new Map<string, number>();
  for (const [re, l] of SCRIPTS) if (re.test(t)) return { sure: l, counts };
  for (const [re, l] of SPECIAL) if (re.test(t)) counts.set(l, (counts.get(l) ?? 0) + 2);
  const words = t.split(/[^\p{L}']+/u).filter(Boolean);
  for (const [l, list] of Object.entries(WORDS)) for (const w of words) if (list.includes(w)) counts.set(l, (counts.get(l) ?? 0) + 1);
  return { counts };
}

const artistCache = new WeakMap<Artist, string | null>();
/** The language an artist's tags point to, if a strong tag does. */
export function artistLanguage(a?: Artist): string | undefined {
  if (!a) return undefined;
  if (artistCache.has(a)) return artistCache.get(a) ?? undefined;
  const tags = [...(a.genreTags ?? []).filter((t) => t.weight >= 0.3).map((t) => t.name), ...(a.spotifyGenres ?? [])];
  const score = new Map<string, number>();
  for (const tag of tags) for (const [re, l] of TAGS) if (re.test(tag)) { score.set(l, (score.get(l) ?? 0) + 1); break; }
  const best = [...score].sort((x, y) => y[1] - x[1])[0];
  const out = best && best[1] >= 1 ? best[0] : null;
  artistCache.set(a, out);
  return out ?? undefined;
}

/** Best guess at a song's language, or undefined when unsure. */
export function songLanguage(t: Track, a?: Artist): string | undefined {
  const { sure, counts } = fromTitle(t.name);
  if (sure) return sure;
  const byArtist = artistLanguage(a);
  if (byArtist) counts.set(byArtist, (counts.get(byArtist) ?? 0) + 1.5);
  const ranked = [...counts].sort((x, y) => y[1] - x[1]);
  if (!ranked.length) return undefined;
  const [lang, n] = ranked[0], runner = ranked[1]?.[1] ?? 0;
  // Needs a clear lead: one shared word like "me" or "te" isn't enough on its own.
  return n >= 1.5 && n - runner >= 1 ? lang : undefined;
}

/** Keeps songs in your languages, and songs whose language it can't tell. */
export function fitsLanguages(t: Track, a: Artist | undefined, langs: string[]): boolean {
  if (!langs.length) return true;
  const l = songLanguage(t, a);
  return !l || langs.includes(l);
}
