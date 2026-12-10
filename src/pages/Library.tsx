import { lazy, Suspense, useEffect, useMemo, useRef, useState, Fragment } from 'react';
import { db, deleteSynced, subcratesOf, type Artist } from '../lib/db';
import { visibleSubs } from '../lib/subvis';
import { onClipProgress } from '../lib/clip';
import { addArtist, backfillExplicit, importFeatures, importReleases } from '../lib/importer';
import { followedArtists, searchArtists, topArtists } from '../lib/spotify';
import { RateLimitError } from '../lib/queue';
import { autoFillGenres, clearGenreCache, hasDiscogs } from '../lib/genres';
import { useLive } from '../lib/useLive';
import LogBox, { Spinner } from '../components/LogBox';
import LibraryStats from '../components/LibraryStats';
import Discover from '../components/Discover';
import Skeleton from '../components/Skeleton';
import { OnSpotify } from '../components/SpotifyMark';
import { useStyle } from '../lib/theme';
import { vibeColors } from '../lib/cover';
const AudioDetails = lazy(() => import('../components/AudioDetails')); // loads only when someone opens it

// A steady color per artist name, for artists without a photo.
const tint = (name: string) => { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 997; return vibeColors((h % 10) / 10, ((h / 10) % 10) / 10)[1]; };

/** The A–Z heading an artist goes under: its first letter, or "#" for numbers and symbols. */
const letterOf = (name: string) => { const c = name.trim().charAt(0); return /\p{L}/u.test(c) ? c.toLocaleUpperCase() : '#'; };

export default function Library() {
  const style = useStyle();
  const artists = useLive(() => db.artists.orderBy('crate').toArray(), [], [] as Artist[], { tables: ['artists'], ms: 1500 });
  const loaded = useLive(() => db.artists.count().then(() => true), [], false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [crate, setCrate] = useState('');
  const [overwrite, setOverwrite] = useState(false);
  const [genreBusy, setGenreBusy] = useState(false);
  const [log, setLogs] = useState<{ overall?: string; spotify?: string; features?: string; genres?: string; info?: string }>({});
  const setLog = (info: string) => setLogs({ info });
  const [clipMsg, setClipMsg] = useState('');
  useEffect(() => onClipProgress(setClipMsg), []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const crates = [...new Set(artists.map((a) => a.crate).filter(Boolean))].sort();
  const [show, setShow] = useState<string>(''); // '' = all crates, '-' = no crate
  const [showSub, setShowSub] = useState('');
  const [find, setFind] = useState('');
  const unknownExplicit = useLive(() => db.tracks.filter((t) => t.explicit === undefined).count(), [], 0, { tables: ['tracks'], ms: 10000 });
  const inCrate = artists.filter((a) => (show === '' ? true : show === '-' ? !a.crate : a.crate === show));
  const shownSubs = useMemo(() => visibleSubs(artists), [artists]);
  const subsOf = (a: Artist) => shownSubs.get(a.id) ?? subcratesOf(a);
  const hiddenSubs = (a: Artist) => { const v = new Set(subsOf(a)); return subcratesOf(a).filter((x) => !v.has(x)); };
  const subsHere = [...new Set(inCrate.flatMap((a) => subsOf(a)))].sort();
  const visible = inCrate
    .filter((a) => !showSub || subsOf(a).includes(showSub))
    .filter((a) => !find || a.name.toLowerCase().includes(find.toLowerCase()))
    // Names that start with a number or symbol go last, under "#".
    .sort((a, b) => (letterOf(a.name) === '#' ? 1 : 0) - (letterOf(b.name) === '#' ? 1 : 0) || a.name.localeCompare(b.name));
  const firstHash = visible.findIndex((a) => letterOf(a.name) === '#'); // where the "#" group starts
  const inLib = new Set(artists.map((a) => a.id));

  // Close the search results when you click or tap anywhere else, press Escape, or clear the box.
  const searchBox = useRef<HTMLDivElement>(null);
  const closeResults = () => { setResults([]); setOffset(0); setTotal(0); };
  useEffect(() => {
    if (!results.length) return;
    const away = (e: PointerEvent) => { if (!searchBox.current?.contains(e.target as Node)) closeResults(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeResults(); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [results.length]);

  async function search(off = 0) {
    setErr('');
    try {
      const r = await searchArtists(q, off);
      setResults(r.items); setOffset(off); setTotal(r.total);
    } catch (e: any) { setErr(e.message); }
  }

  async function bulkAdd(source: 'top' | 'followed') {
    setErr(''); setBusy(true);
    try {
      const list = source === 'top' ? await topArtists() : await followedArtists();
      for (const a of list) await addArtist(a);
      setLog(`Added ${list.length} artists. Give them a crate, then import.`);
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  }

  // Spotify and ReccoBeats run side by side: while one artist's audio features download,
  // the next artist's albums are already being fetched from Spotify.
  // Artists added while an import is running wait here and go next.
  const waiting = useRef<string[]>([]);
  const running = useRef(false);
  const importSoon = (id: string) => { if (running.current) waiting.current.push(id); else runImports([id]); };
  async function runImports(ids: string[]) {
    running.current = true;
    setErr(''); setBusy(true); setLogs({});
    const report = (e: any) => {
      setErr(e instanceof RateLimitError
        ? `${e.message} Import paused. Try again after ${new Date(Date.now() + e.retryAfterSec * 1000).toLocaleTimeString()}.`
        : e.message);
    };
    // Genres only need the artist's name, so they start right away, next to Spotify and ReccoBeats
    // (Wikidata, Discogs and MusicBrainz have their own limits, so nothing waits on anything else).
    const genres = autoFillGenres(ids, false, (m) => setLogs((l) => ({ ...l, genres: m }))).catch(() => undefined);
    let features: Promise<void> = Promise.resolve();
    let finished = 0; // artists whose audio features are done
    const overall = () => setLogs((l) => ({ ...l, overall: `Importing artists: ${finished} of ${ids.length} done…` }));
    overall();
    for (const id of ids) {
      try { await importReleases(id, (m) => setLogs((l) => ({ ...l, spotify: m }))); }
      catch (e: any) { report(e); if (e instanceof RateLimitError) break; continue; }
      features = features.then(() => importFeatures(id, (m) => setLogs((l) => ({ ...l, features: m })))).catch(report).then(() => { finished++; overall(); });
    }
    await Promise.all([features, genres]);
    // Artists whose tags gave no sub-genre get "Classic"/"Modern" from their release years, now that those are in (tags are cached, so no new calls).
    await autoFillGenres(ids, false).catch(() => undefined);
    setLogs((l) => ({ ...l, overall: undefined, info: 'Import finished.' }));
    running.current = false;
    if (waiting.current.length) { runImports(waiting.current.splice(0)); return; }
    setBusy(false);
  }

  const pending = artists.filter((a) => a.importStatus !== 'done').map((a) => a.id);

  // The editable parts of an artist, laid out differently in each style.
  const crateInput = (a: Artist) => (
    <input key={`c-${a.id}-${a.crate}`} id={`crate-${a.id}`} list="crates" defaultValue={a.crate} placeholder="none" className="crate-input" aria-label={`Crate for ${a.name}`}
      title={a.genreTags?.length ? `Tags found: ${[...a.genreTags].sort((x, y) => y.weight - x.weight).slice(0, 8).map((t) => t.name).join(', ')}` : undefined}
      onBlur={(e) => db.artists.update(a.id, { crate: e.target.value.trim() })} />
  );
  const subsInput = (a: Artist) => (
    <input key={`s-${a.id}-${subsOf(a).join('|')}`} id={`sub-${a.id}`} defaultValue={subsOf(a).join(', ')} placeholder="no sub-crates" className="subs-input" aria-label={`Sub-crates for ${a.name}`}
      title={`Separate several with commas.${hiddenSubs(a).length ? ` Hidden until another artist has them, or because they're a name or place: ${hiddenSubs(a).join(', ')}` : ''}`}
      onBlur={(e) => {
        const typed = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
        if (typed.join('|') === subsOf(a).join('|')) return;
        // Hidden ones are kept, so they can still show up later.
        db.artists.update(a.id, { subcrate: undefined, subcrates: [...typed, ...hiddenSubs(a).filter((h) => !typed.includes(h))] });
      }} />
  );
  const songs = (a: Artist) => (a.trackCount != null ? `${a.featureCount}/${a.trackCount}` : '–');
  const status = (a: Artist) => <span className={`pill ${a.importStatus}`} title={a.importError}>{a.importStatus}</span>;
  const [details, setDetails] = useState<Artist | null>(null); // audio details panel
  const closeDetails = useMemo(() => () => setDetails(null), []);
  const actions = (a: Artist) => <>
    <OnSpotify kind="artist" id={a.id} name={a.name} />
    {a.importStatus === 'done' && <button className="ghost small" onClick={() => setDetails(a)}>Details</button>}
    <button className="ghost small" disabled={busy} onClick={() => runImports([a.id])}>{a.importStatus === 'done' ? 'Refresh' : 'Import'}</button>
    <button className="ghost small" onClick={() => removeArtist(a.id)}>Remove</button>
  </>;

  return (
    <div className="stack">
      {details && <Suspense fallback={null}><AudioDetails artist={details} onClose={closeDetails} /></Suspense>}
      <section className="card stack">
        <h2>Add artists</h2>
        <div ref={searchBox} className="stack tight">
        <form className="row" onSubmit={(e) => { e.preventDefault(); search(0); }}>
          <input id="artist-search" type="search" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) closeResults(); }} placeholder="Search Spotify for an artist" />
          <label className="row small">Crate
            <input id="crate-for-new" list="crates" value={crate} placeholder="Auto" onChange={(e) => setCrate(e.target.value)} style={{ width: '9rem' }} />
          </label>
          <button className="primary" disabled={!q}>Search</button>
        </form>
        <datalist id="crates">{crates.map((c) => <option key={c} value={c} />)}</datalist>

        {results.length > 0 && (
          <ul className="results">
            {results.map((a) => (
              <li key={a.id} className="row">
                {a.images?.[2] && <img src={a.images[2].url} alt="" className="thumb" />}
                <span className="grow">{a.name} <span className="muted small">{a.genres?.slice(0, 3).join(', ')}</span></span>
                <OnSpotify kind="artist" id={a.id} name={a.name} />
                <button disabled={inLib.has(a.id)} onClick={() => addArtist(a, crate)}>{inLib.has(a.id) ? 'Added' : 'Add'}</button>
              </li>
            ))}
            <li className="row small muted">
              <button className="ghost" disabled={offset === 0} onClick={() => search(offset - 10)}>Previous</button>
              <span>{offset + 1}–{Math.min(offset + 10, total)} of {total}</span>
              <button className="ghost" disabled={offset + 10 >= total} onClick={() => search(offset + 10)}>Next</button>
              <span className="grow" />
              <button className="small" onClick={() => { closeResults(); setQ(''); }}>Done</button>
            </li>
          </ul>
        )}
        </div>
        <div className="row small">
          <span className="muted">Or add many at once:</span>
          <button disabled={busy} onClick={() => bulkAdd('top')}>My top artists</button>
          <button disabled={busy} onClick={() => bulkAdd('followed')}>Artists I follow</button>
        </div>
      </section>

      {artists.some((a) => a.importStatus === 'done') && <Discover crates={crates} onImport={importSoon} />}

      <section className="card stack">
        <div className="row wrap">
          <h2 className="grow">Your library <span className="muted small">{artists.length} artists</span></h2>
          <label className="small row" title="Also replace crates and sub-crates you set yourself">
            <input type="checkbox" id="genre-overwrite" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Replace mine</label>
          <button disabled={genreBusy || artists.length === 0} onClick={async () => {
            setGenreBusy(true);
            await autoFillGenres(artists.map((a) => a.id), overwrite, (m) => setLogs((l) => ({ ...l, genres: m }))).catch((e) => setErr(e.message));
            setGenreBusy(false);
          }}>{genreBusy ? 'Finding genres…' : 'Auto-fill genres'}</button>
          <button className="ghost small" disabled={genreBusy} title="Look every artist up again, e.g. after adding a Discogs key"
            onClick={async () => {
              setGenreBusy(true);
              setLogs((l) => ({ ...l, genres: 'Clearing saved genre lookups…' }));
              await clearGenreCache();
              await autoFillGenres(artists.map((a) => a.id), overwrite, (m) => setLogs((l) => ({ ...l, genres: m }))).catch((e) => setErr(e.message));
              setGenreBusy(false);
            }}>Re-check sources</button>
          <button className="primary" disabled={busy || pending.length === 0} onClick={() => runImports(pending)}>
            {busy ? <><Spinner />Working…</> : `Import ${pending.length} artist${pending.length === 1 ? '' : 's'}`}
          </button>
        </div>
        {(log.overall || log.spotify || log.features || log.genres || log.info || clipMsg) && (
          <LogBox text={[log.overall, log.spotify && `Spotify: ${log.spotify}`, log.features && `Audio features: ${log.features}`, log.genres, log.info, clipMsg].filter(Boolean).join('\n')} busy={busy || clipMsg.startsWith('Analyzing') ? true : undefined} />
        )}
        {err && <p className="error">{err}</p>}
        {hasDiscogs() && <p className="muted small">Genre data provided by <a href="https://www.discogs.com" target="_blank" rel="noreferrer">Discogs</a>. ListSmith isn't affiliated with Discogs®.</p>}
        {!loaded && <Skeleton rows={6} />}
        {loaded && artists.length === 0 && <p className="muted">No artists yet. Add some above, then press Import.</p>}
        {unknownExplicit > 0 && (
          <p className="log row wrap">{unknownExplicit} songs are missing explicit info.
            <button className="small" disabled={busy} onClick={async () => { setBusy(true); await backfillExplicit(setLog).catch((e) => setErr(e.message)); setBusy(false); }}>Fill it in</button></p>
        )}
        {artists.length > 0 && (
          <div className="stack tight">
            <div className="chips">
              <button className={show === '' ? 'chip on' : 'chip'} onClick={() => { setShow(''); setShowSub(''); }}>All <span className="count">{artists.length}</span></button>
              {crates.map((c) => (
                <button key={c} className={show === c ? 'chip on' : 'chip'} onClick={() => { setShow(c); setShowSub(''); }}>
                  {c} <span className="count">{artists.filter((a) => a.crate === c).length}</span></button>
              ))}
              {artists.some((a) => !a.crate) && (
                <button className={show === '-' ? 'chip on' : 'chip'} onClick={() => { setShow('-'); setShowSub(''); }}>No crate <span className="count">{artists.filter((a) => !a.crate).length}</span></button>
              )}
            </div>
            <div className="row wrap">
              <input id="lib-find" type="search" className="grow" placeholder="Find an artist" value={find} onChange={(e) => setFind(e.target.value)} />
              {show !== '' && subsHere.length > 0 && (
                <select id="lib-sub" value={showSub} onChange={(e) => setShowSub(e.target.value)} aria-label="Sub-crate">
                  <option value="">All sub-crates</option>
                  {subsHere.map((sc) => <option key={sc} value={sc}>{sc} ({inCrate.filter((a) => subsOf(a).includes(sc)).length})</option>)}
                </select>
              )}
              <span className="muted small">{visible.length} shown</span>
            </div>
          </div>
        )}
        {(style === 'desk' || style === 'classic') && (
          <table className="list cards">
            <thead><tr>{style === 'desk' && <th><span className="sr-only">Status</span></th>}<th>Artist</th><th>Crate</th><th>Sub-crates</th><th>Songs</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {visible.map((a, i) => (<Fragment key={a.id}>
                {i === firstHash && <tr className="letterrow"><th colSpan={style === 'desk' ? 7 : 6}>#</th></tr>}
                <tr>
                  {style === 'desk' && <td className="led-cell"><i className={`led ${a.importStatus}`} aria-hidden="true" /></td>}
                  <td className="name">{a.name}</td>
                  <td data-label="Crate">{crateInput(a)}</td>
                  <td data-label="Sub-crates">{subsInput(a)}</td>
                  <td className="num" data-label="Songs">{songs(a)}</td>
                  <td data-label="Status">{status(a)}</td>
                  <td className="row actions">{actions(a)}</td>
                </tr>
              </Fragment>))}
            </tbody>
          </table>
        )}
        {style === 'studio' && (
          <ul className="artgrid">
            {visible.map((a, i) => (<Fragment key={a.id}>
              {i === firstHash && <li className="letterhead" aria-hidden="true">#</li>}
              <li className="artcard">
                <div className="rsleeve">
                  <span className="sleeve-disc" aria-hidden="true" />
                  <div className="arttile" style={a.imageUrl ? undefined : { background: tint(a.name) }}>
                    {a.imageUrl ? <img src={a.imageUrl} alt="" /> : <span aria-hidden="true">{a.name.slice(0, 1).toUpperCase()}</span>}
                    {a.importStatus !== 'done' && status(a)}
                  </div>
                </div>
                <div className="stack tight">
                  <div><b>{a.name}</b><div className="muted small">{a.trackCount != null ? `${a.featureCount}/${a.trackCount} songs` : 'Not imported'}</div></div>
                  <label className="small field"><span className="muted">Crate</span>{crateInput(a)}</label>
                  <label className="small field"><span className="muted">Sub-crates</span>{subsInput(a)}</label>
                  <div className="row actions">{actions(a)}</div>
                </div>
              </li>
            </Fragment>))}
          </ul>
        )}
        {style === 'liner' && (
          <ul className="artlist">
            {visible.map((a, i) => {
              const letter = letterOf(a.name);
              const first = i === 0 || letterOf(visible[i - 1].name) !== letter;
              return (
                <li key={a.id} className={first ? 'first' : undefined} data-letter={first ? letter : undefined}>
                  <span className="aname">{a.name}</span>
                  <span className="fields small">{crateInput(a)}{subsInput(a)}</span>
                  <span className="num">{songs(a)}</span>
                  {a.importStatus !== 'done' && status(a)}
                  <span className="row actions">{actions(a)}</span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="muted small">Separate sub-crates with commas. Hover a crate to see its genre tags. “Songs” counts songs with audio data.</p>
      </section>
      <LibraryStats />
    </div>
  );
}

async function removeArtist(id: string) {
  const trackIds = (await db.tracks.where('artistId').equals(id).primaryKeys()) as string[];
  const albumIds = (await db.albums.where('artistId').equals(id).primaryKeys()) as string[];
  await deleteSynced('features', trackIds);
  await deleteSynced('tracks', trackIds);
  await deleteSynced('albums', albumIds);
  await deleteSynced('artists', [id]);
}
