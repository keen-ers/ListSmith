// Audio feature details for one artist: averages for the artist and each album, and every song's values.
// Loaded from the browser database only when you open it.
import { useEffect, useState } from 'react';
import { db, type Album, type Artist, type Features, type Track } from '../lib/db';
import { LABELS, SCALE, type FeatureKey } from '../lib/vibes';
import { camelot } from './Styled';
import { Spinner } from './LogBox';

const KEYS: FeatureKey[] = ['energy', 'valence', 'danceability', 'acousticness', 'instrumentalness', 'speechiness', 'tempo'];
const SHORT: Record<FeatureKey, string> = { energy: 'Energy', valence: 'Mood', danceability: 'Dance', acousticness: 'Acoustic', instrumentalness: 'Instr.', speechiness: 'Speech', tempo: 'BPM' };
const pct = (k: FeatureKey, v: number) => { const [lo, hi] = SCALE[k]; return Math.max(0, Math.min(1, (v - lo) / (hi - lo))); };
const show = (k: FeatureKey, v?: number) => (v == null ? '–' : k === 'tempo' ? String(Math.round(v)) : v.toFixed(2));
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}`;

type Row = { t: Track; f?: Features };
function averages(rows: Row[]) {
  const ok = rows.filter((r) => r.f?.status === 'ok');
  const avg = {} as Record<FeatureKey, number | undefined>;
  for (const k of KEYS) { const vs = ok.map((r) => r.f![k]).filter((v): v is number => v != null); avg[k] = vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : undefined; }
  return { avg, n: ok.length };
}
const source = (f?: Features) => (!f || f.status !== 'ok' ? 'No data' : f.estimated ? 'Estimated' : f.clip ? 'From preview' : 'Measured');

function Bars({ avg }: { avg: Record<FeatureKey, number | undefined> }) {
  return (
    <div className="fbars">
      {KEYS.map((k) => (
        <div key={k} className="fbar" title={LABELS[k]}>
          <span className="small">{LABELS[k]}</span>
          <b aria-hidden="true"><i style={{ width: `${avg[k] == null ? 0 : pct(k, avg[k]!) * 100}%` }} /></b>
          <span className="num small">{show(k, avg[k])}</span>
        </div>
      ))}
    </div>
  );
}

export default function AudioDetails({ artist, onClose }: { artist: Artist; onClose: () => void }) {
  const [data, setData] = useState<{ albums: Album[]; rows: Row[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [albums, tracks] = await Promise.all([db.albums.where('artistId').equals(artist.id).toArray(), db.tracks.where('artistId').equals(artist.id).toArray()]);
      const main = tracks.filter((t) => t.isMain === 1);
      const feats = await db.features.bulkGet(main.map((t) => t.id));
      if (live) setData({ albums: albums.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate)), rows: main.map((t, i) => ({ t, f: feats[i] })) });
    })();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => { live = false; window.removeEventListener('keydown', esc); };
  }, [artist.id, onClose]);

  const all = data ? averages(data.rows) : null;
  const counts = data ? ['Measured', 'From preview', 'Estimated', 'No data'].map((s) => [s, data.rows.filter((r) => source(r.f) === s).length] as const).filter(([, n]) => n) : [];
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="card stack modal audiodetails" role="dialog" aria-modal="true" aria-label={`Audio details for ${artist.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2 className="grow">{artist.name}</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {!data ? <p className="muted"><Spinner />Loading…</p> : data.rows.length === 0 ? <p className="muted">No songs imported yet.</p> : <>
          <p className="small muted">{data.rows.length} songs · {counts.map(([s, n]) => `${n} ${s.toLowerCase()}`).join(' · ')}</p>
          <Bars avg={all!.avg} />
          <h3 className="subhead">Albums</h3>
          <ul className="adalbums">
            {data.albums.map((al) => {
              const rows = data.rows.filter((r) => r.t.albumId === al.id);
              if (!rows.length) return null;
              const a = averages(rows);
              const isOpen = open === al.id;
              return (
                <li key={al.id}>
                  <button className="adalbum" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : al.id)}>
                    {al.imageUrl ? <img src={al.imageUrl} alt="" className="thumb" /> : <span className="thumb" />}
                    <span className="grow minw0"><b>{al.name}</b><span className="small muted"> · {al.releaseDate.slice(0, 4)} · {rows.length} songs</span></span>
                    <span className="small muted num hide-narrow">E {show('energy', a.avg.energy)} · M {show('valence', a.avg.valence)} · {show('tempo', a.avg.tempo)} BPM</span>
                    <span className="chev" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                  </button>
                  {isOpen && <>
                    <Bars avg={a.avg} />
                    <div className="adtable-wrap">
                      <table className="adtable">
                        <thead><tr><th>Song</th>{KEYS.map((k) => <th key={k} className="num" title={LABELS[k]}>{SHORT[k]}</th>)}<th>Key</th><th>Length</th><th>Source</th></tr></thead>
                        <tbody>
                          {rows.map(({ t, f }) => (
                            <tr key={t.id} className={f?.status === 'ok' ? undefined : 'muted'}>
                              <td>{t.name}</td>
                              {KEYS.map((k) => <td key={k} className="num">{f?.status === 'ok' ? show(k, f[k]) : '–'}</td>)}
                              <td className="num">{f?.status === 'ok' ? camelot(f.key, f.mode) : '–'}</td>
                              <td className="num">{mmss(t.durationMs)}</td>
                              <td className="small">{source(f)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>}
                </li>
              );
            })}
          </ul>
        </>}
      </div>
    </div>
  );
}
