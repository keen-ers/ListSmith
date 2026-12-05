// Settings card: the never-play lists, with a search to add artists. Songs and albums are added from
// the 🚫 button on a playlist preview row.
import { useState } from 'react';
import { db, type Block } from '../lib/db';
import { block, unblock } from '../lib/blocks';
import { searchArtists } from '../lib/spotify';
import { useLive } from '../lib/useLive';

const TITLES: Record<Block['kind'], string> = { artist: 'Artists', album: 'Albums', song: 'Songs' };

export default function NeverPlay() {
  const rows = useLive(() => db.blocks.toArray(), [], [] as Block[]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [err, setErr] = useState('');
  async function search() {
    setErr('');
    try { setResults((await searchArtists(q.trim()))?.items ?? []); }
    catch (e: any) { setErr(e.message); }
  }
  return (
    <section className="card stack">
      <h2>Never play</h2>
      <p className="muted small">Never played in any playlist. Block songs and albums with 🚫 on a playlist.</p>
      <div className="row wrap">
        <input id="block-search" className="grow" placeholder="Find an artist to never play" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && q.trim() && search()} />
        <button onClick={search} disabled={!q.trim()}>Search</button>
      </div>
      {err && <p className="error small">{err}</p>}
      {results.length > 0 && (
        <ul className="blocklist">
          {results.slice(0, 6).map((a) => (
            <li key={a.id}>
              <span className="grow">{a.name}</span>
              <button className="small" disabled={rows.some((r) => r.id === `artist:${a.id}`)}
                onClick={async () => { await block('artist', a.id, a.name, { imageUrl: a.images?.[0]?.url }); setResults([]); setQ(''); }}>
                {rows.some((r) => r.id === `artist:${a.id}`) ? 'Blocked' : 'Never play'}</button>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 0 ? <p className="muted small">Nothing blocked yet.</p> : (['artist', 'album', 'song'] as Block['kind'][]).map((k) => {
        const list = rows.filter((r) => r.kind === k).sort((a, b) => a.name.localeCompare(b.name));
        return list.length ? (
          <div key={k} className="stack tight">
            <h3 className="small">{TITLES[k]} <span className="muted">{list.length}</span></h3>
            <ul className="blocklist">
              {list.map((r) => (
                <li key={r.id}>
                  <span className="grow minw0">{r.name}{r.artistName && <span className="muted small"> · {r.artistName}</span>}</span>
                  <button className="ghost small" onClick={() => unblock(r.id)} aria-label={`Allow ${r.name} again`}>Allow again</button>
                </li>
              ))}
            </ul>
          </div>
        ) : null;
      })}
    </section>
  );
}
