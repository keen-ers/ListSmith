import { subcratesOf, type Artist } from './db';

/**
 * Which sub-crates actually get shown. All of an artist's sub-crates stay saved, but:
 * - names (people or other artists) and places ("Texas", "Canadian", "Nashville") are left out;
 * - a sub-crate no other artist in the same crate has counts as unique, and each artist shows
 *   only its first (most applicable) unique one. The rest come back by themselves once
 *   another artist with that sub-crate is imported.
 */

const PLACES = new Set(`
alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa
kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada
new hampshire new jersey new mexico new york north carolina north dakota ohio oklahoma oregon pennsylvania rhode island
south carolina south dakota tennessee texas utah vermont virginia washington west virginia wisconsin wyoming
nashville austin atlanta memphis detroit chicago houston dallas seattle portland boston philadelphia miami denver phoenix
los angeles la nyc brooklyn bronx new orleans bakersfield muscle shoals tulsa oakland compton toronto vancouver montreal
london manchester liverpool glasgow dublin belfast paris berlin stockholm oslo sydney melbourne tokyo seoul
usa us america uk england scotland wales ireland canada australia new zealand germany france sweden norway denmark finland
iceland japan korea mexico brazil spain italy netherlands
american british english scottish welsh irish canadian australian kiwi german french swedish norwegian danish finnish
icelandic japanese korean mexican brazilian spanish italian dutch european texan californian southern northern midwest
midwestern appalachian`.trim().split(/\s+|\n/).filter(Boolean));
// Two-word places, matched as a whole.
const PLACE_PHRASES = ['new york', 'new jersey', 'new mexico', 'new hampshire', 'north carolina', 'south carolina', 'north dakota',
  'south dakota', 'rhode island', 'west virginia', 'los angeles', 'new orleans', 'muscle shoals', 'new zealand', 'united states', 'united kingdom'];
// Regional styles that are real genres, so they stay.
const REGIONAL_GENRES = /texas country|red dirt|southern (rock|gospel|hip ?hop|soul|rap)|west coast|east coast|dirty south|memphis rap|chicago (drill|blues|house)|detroit techno|uk (garage|drill)|k-?pop|j-?pop|j-?rock|britpop|celtic|nashville sound|bakersfield sound|new orleans (jazz|bounce)|atlanta rap|appalachian folk|swedish (death|metal)/i;

const FIRST_NAMES = new Set(`james john robert michael william david richard joseph thomas charles chris christopher daniel matthew
anthony mark steven paul andrew joshua kenny kenneth kevin brian george tim timothy jason jeff jeffrey ryan jacob gary eric
jonathan stephen larry justin scott brandon ben benjamin sam samuel greg gregory frank alex alexander patrick jack dennis jerry
tyler aaron jose adam nathan henry zach zachary kyle walter peter harold carl arthur roger keith jeremy terry sean austin
christian noah ethan dylan luke cody hank johnny willie waylon merle garth reba dolly shania travis morgan chase jordan riley
taylor kacey miranda carrie maren lainey kelsea mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa
nancy betty sandra ashley emily michelle amanda melissa stephanie rebecca laura amy anna emma olivia sophia ava mia billie
ella ariana selena demi katy lauren hailey hannah megan rachel nicole kelly kristen whitney brooke`.trim().split(/\s+/));

const squash = (x: string) => x.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');

export function isPlace(sub: string): boolean {
  if (REGIONAL_GENRES.test(sub)) return false;
  let t = ` ${sub.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()} `;
  for (const p of PLACE_PHRASES) t = t.replaceAll(` ${p} `, ' ');
  const words = t.trim().split(' ').filter(Boolean);
  // "Texas", "Canadian Country", "British Folk": only places, or places plus very generic words.
  const generic = new Set(['music', 'artist', 'artists', 'band', 'bands', 'singer', 'songwriter', 'scene', 'country', 'rock', 'pop', 'folk', 'rap', 'hip', 'hop', 'and', 'of', 'the']);
  const placeWords = words.filter((w) => PLACES.has(w));
  return (placeWords.length > 0 || words.length === 0) && words.every((w) => PLACES.has(w) || generic.has(w)) && words.some((w) => !generic.has(w) || PLACES.has(w));
}

/** A person's name: another artist in your library, or "First Last" with a common first name. */
export function isName(sub: string, artistNames: Set<string>): boolean {
  if (artistNames.has(squash(sub))) return true;
  const w = sub.toLowerCase().trim().split(/\s+/);
  return w.length >= 2 && w.length <= 3 && FIRST_NAMES.has(w[0]) && !/\b(rock|pop|country|folk|blues|music|metal|soul|gospel|worship|rap|jazz)\b/.test(sub.toLowerCase());
}

/** The sub-crates to show for every artist, by artist id. */
export function visibleSubs(artists: Artist[]): Map<string, string[]> {
  const names = new Set(artists.map((a) => squash(a.name)).filter((n) => n.length >= 3));
  const allowed = new Map(artists.map((a) => {
    const own = squash(a.name);
    return [a.id, subcratesOf(a).filter((s) => s !== 'Other' ? !isPlace(s) && !(squash(s) !== own && isName(s, names)) && squash(s) !== own : true)];
  }));
  const count = new Map<string, number>();
  for (const a of artists) for (const s of new Set(allowed.get(a.id))) { const k = `${a.crate}::${s.toLowerCase()}`; count.set(k, (count.get(k) ?? 0) + 1); }
  const out = new Map<string, string[]>();
  for (const a of artists) {
    let keptUnique = false;
    out.set(a.id, allowed.get(a.id)!.filter((s) => {
      if ((count.get(`${a.crate}::${s.toLowerCase()}`) ?? 0) > 1) return true;
      if (keptUnique) return false;
      return (keptUnique = true);
    }));
  }
  return out;
}

/** The same artists with only their shown sub-crates, for building playlists and filters. */
export function withVisibleSubs(artists: Artist[]): Artist[] {
  const v = visibleSubs(artists);
  return artists.map((a) => ({ ...a, subcrate: undefined, subcrates: v.get(a.id) ?? [] }));
}
