// Artist genres from several sources, combined by vote:
//   - Spotify's own genres (broad, often empty now, but reliable when present)
//   - Wikidata genres (free, no key, found by Spotify ID; good sub-genres, but smaller artists are often missing)
//   - Discogs styles (needs a free personal token; very detailed, counted across the artist's albums)
//   - MusicBrainz genres (fallback; sparse and sometimes odd)
// Then each crate has a fixed list of sub-crates, so you get "Modern Country" or "Red Dirt",
// not whatever random tag happened to be on top.
import { db, isOwnName, subcratesOf, type Artist } from './db';
import { Queue } from './queue';

const mbQ = new Queue('MusicBrainz', 1100);
const wdQ = new Queue('Wikidata', 400);
const dcQ = new Queue('Discogs', 1100); // 60 requests a minute with a token

type Tag = { name: string; weight: number; src?: string }; // weight 0..1

// ---------- sources ----------

const mb = (path: string) =>
  mbQ.run(() => fetch(`https://musicbrainz.org/ws/2/${path}${path.includes('?') ? '&' : '?'}fmt=json`), async (res) => {
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`MusicBrainz ${res.status}`);
    return res.json();
  });

export async function musicbrainzTags(a: Pick<Artist, 'id' | 'name'>): Promise<Tag[]> {
  const byUrl = await mb(`url?resource=${encodeURIComponent(`https://open.spotify.com/artist/${a.id}`)}&inc=artist-rels`);
  let mbid: string | undefined = byUrl?.relations?.find((r: any) => r.artist?.id)?.artist.id;
  if (!mbid) {
    const search = await mb(`artist?query=${encodeURIComponent(`artist:"${a.name}"`)}&limit=3`);
    mbid = search?.artists?.find((x: any) => x.score >= 95 && x.name.toLowerCase() === a.name.toLowerCase())?.id;
  }
  if (!mbid) return [];
  const data = await mb(`artist/${mbid}?inc=genres`);
  const g: { name: string; count: number }[] = (data?.genres ?? []).filter((x: any) => x.count > 0);
  const max = Math.max(1, ...g.map((x) => x.count));
  return g.map((x) => ({ name: x.name.toLowerCase(), weight: x.count / max }));
}

/** Genres Wikidata lists for this Spotify artist ID (property P1902). Empty when Wikidata doesn't know the artist. */
export async function wikidataTags(a: Pick<Artist, 'id'>): Promise<Tag[]> {
  const q = `SELECT DISTINCT ?g WHERE { ?a wdt:P1902 "${a.id.replace(/[^A-Za-z0-9]/g, '')}"; wdt:P136 ?x. ?x rdfs:label ?g. FILTER(lang(?g) = "en") }`;
  const json = await wdQ.run(
    () => fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { Accept: 'application/sparql-results+json' } }),
    async (res) => { if (!res.ok) throw new Error(`Wikidata ${res.status}`); return res.json(); },
  );
  const names: string[] = (json?.results?.bindings ?? []).map((b: any) => String(b.g.value).toLowerCase().replace(/ music$/, ''));
  // Wikidata's list has no vote counts, so each counts a bit less than a Spotify genre.
  return [...new Set(names)].map((name) => ({ name, weight: 0.6, src: 'wikidata' }));
}

const DISCOGS_TOKEN = import.meta.env.VITE_DISCOGS_TOKEN as string | undefined;
const DISCOGS_KEY = import.meta.env.VITE_DISCOGS_KEY as string | undefined;
const DISCOGS_SECRET = import.meta.env.VITE_DISCOGS_SECRET as string | undefined;
// Discogs styles that describe the release, not the music.
const DISCOGS_SKIP = /^(holiday|vocal|ballad|concert film|soundtrack|spoken word|children's|comedy|interview|audiobook)$/i;
const real = (x?: string) => !!x && !x.startsWith('paste-');
export const hasDiscogs = () => real(DISCOGS_TOKEN) || (real(DISCOGS_KEY) && real(DISCOGS_SECRET));
const discogsAuth = () => (real(DISCOGS_TOKEN) ? `token=${DISCOGS_TOKEN}` : `key=${DISCOGS_KEY}&secret=${DISCOGS_SECRET}`);

/**
 * Discogs styles, counted over the artist's albums (master releases), so a style on most of their
 * albums weighs more than one that shows up once. Throws when Discogs refuses (bad token, offline).
 */
export async function discogsTags(a: Pick<Artist, 'name'>): Promise<Tag[]> {
  if (!hasDiscogs()) return [];
  const json = await dcQ.run(
    () => fetch(`https://api.discogs.com/database/search?type=master&per_page=50&artist=${encodeURIComponent(a.name)}&${discogsAuth()}`),
    async (res) => {
      if (res.status === 401) throw new Error('Discogs refused the key (check .env.local)');
      if (!res.ok) throw new Error(`Discogs ${res.status}`);
      return res.json();
    },
  );
  // "Artist - Album": keep only this artist's own albums (the artist search is loose).
  const me = a.name.toLowerCase().replace(/^the /, '');
  const mine = (json?.results ?? []).filter((r: any) => String(r.title ?? '').toLowerCase().replace(/^the /, '').split(' - ')[0].replace(/\s*\(\d+\)$/, '') === me);
  if (!mine.length) return [];
  const count = new Map<string, number>();
  for (const r of mine) for (const st of (r.style ?? []).filter((x: string) => !DISCOGS_SKIP.test(x))) count.set(st.toLowerCase(), (count.get(st.toLowerCase()) ?? 0) + 1);
  return [...count].map(([name, n]) => ({ name, weight: Math.min(1, n / mine.length), src: 'discogs' }));
}

const JUNK = /seen live|favou?rite|male vocal|female vocal|vocalist|^american$|usa|british|canadian|australian|^\d0s$|^\d{4}s?$|love|awesome|best|beautiful|my |spotify|under \d+|all$|cover|good|sexy|amazing|catchy|chill$|guitar/i;

// ---------- crates and sub-crates ----------

type Family = { crate: string; re: RegExp; subs?: [string, RegExp][] };
// Christian comes first and wins whenever it has real support: a Christian artist's crate is
// Christian whatever style they play, and the style (pop, rock, country…) becomes a sub-crate.
const CHRISTIAN = /christian|gospel|worship|\bccm\b|praise|\bchh\b|jesus|hymn/;
const FAMILIES: Family[] = [
  { crate: 'Christian', re: CHRISTIAN, subs: [
    ['Worship', /worship|praise/], ['Southern Gospel', /southern gospel/], ['Gospel', /gospel/],
    ['CCM', /\bccm\b|contemporary christian/], ['Christian Hip-Hop', /christian (hip.?hop|rap)|\bchh\b|hip.?hop|rap/],
    ['Christian Metal', /christian (metal|metalcore|hardcore)|metal/], ['Christian Punk', /christian punk|punk/],
    ['Christian Alternative', /christian alternative|christian indie|alternative|indie/],
    ['Christian Rock', /christian rock|rock/], ['Christian Country', /christian country|country|americana|bluegrass/],
    ['Christian Pop', /christian pop|pop/], ['Christian R&B', /r&b|rnb|soul/], ['Christian EDM', /electronic|edm|dance/],
    ['Christian Folk', /folk|acoustic|singer.?songwriter/], ['Hymns', /hymn/],
  ] },
  { crate: 'Country', re: /country|americana|bluegrass|red dirt|honky|nashville|outlaw|western/, subs: [
    ['Bro-Country', /bro.?country/],
    ['Red Dirt', /red dirt|texas country/],
    ['Outlaw Country', /outlaw/],
    ['Bluegrass', /bluegrass|newgrass/],
    ['Country Pop', /country pop|pop country/],
    ['Country Rock', /country rock|southern rock/],
    ['Traditional Country', /traditional country|honky.?tonk|neo.?traditional|classic country/],
    ['Americana', /americana|alt.?country|alternative country|roots/],
    ['Modern Country', /modern country|contemporary country|new country|mainstream country/],
  ] },
  { crate: 'Hip-Hop', re: /hip.?hop|rap|trap|drill|grime/, subs: [
    ['Trap', /trap/], ['Drill', /drill/], ['Southern Hip-Hop', /southern|dirty south|crunk/], ['West Coast', /west coast|g.?funk/],
    ['East Coast', /east coast|boom bap/], ['Conscious', /conscious|underground|alternative hip/], ['Pop Rap', /pop rap|melodic rap/],
  ] },
  { crate: 'R&B', re: /r&b|rnb|soul|funk|motown/, subs: [
    ['Contemporary R&B', /contemporary r&b|alternative r&b/], ['Neo Soul', /neo.?soul/], ['Classic Soul', /classic soul|motown|northern soul|southern soul|deep soul/], ['Funk', /funk/],
  ] },
  { crate: 'Metal', re: /metal|metalcore|deathcore/, subs: [
    ['Metalcore', /metalcore|deathcore/], ['Nu Metal', /nu.?metal/], ['Thrash', /thrash/], ['Heavy Metal', /heavy metal/], ['Death Metal', /death metal/],
  ] },
  { crate: 'Punk', re: /punk|emo|post.?hardcore/, subs: [
    ['Pop Punk', /pop.?punk/], ['Emo', /emo/], ['Post-Hardcore', /post.?hardcore/], ['Punk Rock', /punk/],
  ] },
  { crate: 'Rock', re: /rock|grunge|shoegaze|indie|alternative|britpop/, subs: [
    ['Classic Rock', /classic rock|blues rock|70s rock/], ['Hard Rock', /hard rock/], ['Southern Rock', /southern rock/],
    ['Grunge', /grunge|post.?grunge/], ['Indie Rock', /indie/], ['Alternative', /alternative|alt.?rock/], ['Soft Rock', /soft rock|yacht/],
  ] },
  { crate: 'Electronic', re: /electronic|edm|house|techno|trance|dubstep|drum and bass|dnb|electro|synthwave/, subs: [
    ['House', /house/], ['Techno', /techno/], ['Trance', /trance/], ['Dubstep', /dubstep|bass music/], ['Drum & Bass', /drum and bass|dnb/],
    ['Synthwave', /synthwave|retrowave/], ['EDM', /edm|electro house|big room/],
  ] },
  { crate: 'Latin', re: /latin|reggaeton|regional mexican|banda|corrido|cumbia|salsa|bachata|tejano/, subs: [
    ['Reggaeton', /reggaeton|urbano/], ['Regional Mexican', /regional mexican|banda|corrido|norte|mariachi/], ['Tejano', /tejano/],
    ['Salsa', /salsa/], ['Bachata', /bachata/], ['Latin Pop', /latin pop/],
  ] },
  { crate: 'Folk', re: /folk|singer-songwriter/, subs: [
    ['Indie Folk', /indie folk|folk rock|stomp/], ['Singer-Songwriter', /singer.?songwriter/], ['Traditional Folk', /traditional folk|celtic/],
  ] },
  { crate: 'Jazz', re: /jazz|swing|bebop/ },
  { crate: 'Blues', re: /blues/ },
  { crate: 'Reggae', re: /reggae|ska|dancehall/ },
  { crate: 'Classical', re: /classical|orchestral|baroque|opera|soundtrack|score/ },
  { crate: 'Pop', re: /pop/, subs: [
    ['Dance Pop', /dance.?pop|electropop/], ['Indie Pop', /indie pop|bedroom pop|dream pop/], ['Synth Pop', /synth.?pop/],
    ['K-Pop', /k.?pop/], ['Teen Pop', /teen pop|boy band|girl group/], ['Pop Rock', /pop rock|power pop/],
  ] },
];

const title = (x: string) => x.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bR&b\b/, 'R&B').replace(/\bEdm\b/, 'EDM');
const RICH = new Set(['wikidata', 'discogs']);
const squash = (x: string) => x.toLowerCase().replace(/[^a-z&]/g, '');
const BARE = new Set(['rap', 'hiphop', 'rnb', 'r&b', 'electronica', 'christianmusic', 'countrymusic']);

/**
 * Picks one crate (the strongest broad family) and every sub-genre tag that has real support.
 * Synonyms are merged ("texas country" → "Red Dirt"), and the bare family name ("country") is skipped.
 */
export function pickCrate(tags: Tag[], medianYear?: number, strict = false, artistName = '', forceCrate?: string): { crate: string; subcrates: string[] } {
  let fam: Family;
  if (forceCrate) {
    // Sub-crates for a crate you chose yourself.
    fam = FAMILIES.find((f) => f.crate.toLowerCase() === forceCrate.toLowerCase()) ?? { crate: forceCrate, re: /(?!)/ };
  } else {
    const crateScore = new Map<Family, number>();
    for (const t of tags) {
      const f = FAMILIES.find((x) => x.re.test(t.name));
      if (f) crateScore.set(f, (crateScore.get(f) ?? 0) + t.weight);
    }
    const christian = [...crateScore].find(([f]) => f.crate === 'Christian');
    const best = christian && christian[1] >= 0.15 ? christian : [...crateScore.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] < 0.3) return { crate: '', subcrates: [] };
    fam = best[0];
  }

  // With a detailed source (Wikidata or Discogs), use those (plus Spotify's) for sub-genres.
  // With only MusicBrainz, it needs more votes.
  const hasRich = tags.some((t) => RICH.has(t.src ?? ''));
  const pool = tags
    .filter((t) => (hasRich ? RICH.has(t.src ?? '') || t.src === 'spotify' : true))
    .filter((t) => t.weight >= (strict ? 0.4 : 0.08) && !JUNK.test(t.name) && !isOwnName(t.name, artistName))
    .sort((a, b) => b.weight - a.weight);

  const out: string[] = [];
  for (const t of pool) {
    const sq = squash(t.name);
    if (sq === squash(fam.crate) || BARE.has(sq)) continue;
    const name = fam.subs?.find(([, re]) => re.test(t.name))?.[0] ?? title(t.name);
    if (squash(name) === squash(fam.crate) || out.includes(name)) continue;
    out.push(name);
    if (out.length >= 8) break;
  }
  if (out.length === 0 && medianYear) out.push(medianYear >= 2000 ? `Modern ${fam.crate}` : `Classic ${fam.crate}`);
  return { crate: fam.crate, subcrates: out };
}

async function medianReleaseYear(artistId: string): Promise<number | undefined> {
  const years = (await db.albums.where('artistId').equals(artistId).toArray())
    .map((a) => parseInt(a.releaseDate)).filter((y) => y > 1900).sort((a, b) => a - b);
  return years.length ? years[Math.floor(years.length / 2)] : undefined;
}

/**
 * Fills crate and sub-crate. Values you typed yourself are kept unless `overwrite` is true;
 * values a previous auto-fill set are always safe to update.
 */
export async function autoFillGenres(artistIds: string[], overwrite: boolean, onProgress?: (m: string) => void) {
  let filled = 0;
  const same = (x: string[] = [], y: string[] = []) => x.join('|') === y.join('|');
  for (const [i, id] of artistIds.entries()) {
    const a = await db.artists.get(id);
    if (!a) continue;
    const subsNow = subcratesOf(a);
    const crateIsAuto = !a.crate || a.crate === a.autoGenre?.crate;
    const subIsAuto = subsNow.length === 0 || same(subsNow, a.autoGenre?.subcrates);
    if (!overwrite && !crateIsAuto && !subIsAuto) continue;
    onProgress?.(`Genres ${i + 1} of ${artistIds.length}: ${a.name}`);

    let tags = a.genreTags;
    if (!tags) {
      const [wd, dc, mbt] = await Promise.all([
        wikidataTags(a).catch(() => []), discogsTags(a).catch(() => []), musicbrainzTags(a).catch(() => []),
      ]);
      const rich = wd.length + dc.length;
      tags = [
        ...wd, ...dc,
        ...a.spotifyGenres.map((g) => ({ name: g.toLowerCase(), weight: 0.8, src: 'spotify' })),
        ...mbt.map((t) => ({ ...t, weight: t.weight * (rich ? 0.4 : 0.8) })), // trust MusicBrainz less when a detailed source answered
      ];
      if (rich || mbt.length || a.spotifyGenres.length) await db.artists.update(id, { genreTags: tags });
    }
    const strict = !tags.some((t) => RICH.has(t.src ?? ''));
    const year = await medianReleaseYear(id);
    const pick = pickCrate(tags, year, strict, a.name);
    const crateNow = (overwrite || crateIsAuto) && pick.crate ? pick.crate : a.crate;
    if (!crateNow) continue;
    // If you set the crate yourself, the sub-crates still come from the tags, read for your crate.
    const subs = crateNow === pick.crate ? pick.subcrates : pickCrate(tags, year, strict, a.name, crateNow).subcrates;

    const changes: Partial<Artist> = { autoGenre: { crate: pick.crate || crateNow, subcrates: subs } };
    if (crateNow !== a.crate) changes.crate = crateNow;
    if (overwrite || subIsAuto) { changes.subcrates = subs; changes.subcrate = undefined; }
    await db.artists.update(id, changes);
    if ((changes.crate && changes.crate !== a.crate) || (changes.subcrates && !same(changes.subcrates, subsNow))) filled++;
  }
  onProgress?.(`Genres done. Updated ${filled} artist${filled === 1 ? '' : 's'}.${hasDiscogs() ? '' : ' Add a Discogs key for more detailed sub-genres (see README).'}`);
}

/** Forget cached tags so the next auto-fill looks everything up again. */
export const clearGenreCache = () => db.artists.toCollection().modify((a) => { delete a.genreTags; delete a.mbGenres; });
