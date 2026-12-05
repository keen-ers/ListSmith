// Library → "Discover artists": artists like yours that aren't in your library yet, one tap to add and import.
import { useEffect, useState } from 'react';
import { discover, hideFind, sample, spotifyArtistFor, stopSample, unhideAll, hiddenFinds, type Find } from '../lib/discover';
import { addArtist } from '../lib/importer';
import LogBox from './LogBox';
import { toast } from './Toast';
import { usePersisted } from '../lib/persist';

export default function Discover({ crates, onImport }: { crates: string[]; onImport: (spotifyId: string) => void }) {
  const [open, setOpen] = usePersisted<boolean>('listsmith.open.discover', true);
  const [crate, setCrate] = useState('');
  const [finds, setFinds] = useState<Find[] | null>(null);
  const [msg, setMsg] = useState('');
  const [working, setWorking] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => stopSample(), []);

  async function run() {
    setWorking(true); setMsg('Looking…');
    try {
      const f = await discover(crate, setMsg);
      setFinds(f); setMsg(f.length ? '' : 'Nothing new found. Try another crate.');
    } catch (e: any) { setMsg(e.message); }
    setWorking(false);
  }
  async function add(f: Find) {
    setAdding(f.key);
    try {
      const a = await spotifyArtistFor(f);
      await addArtist(a, crate);
      setFinds((l) => l?.filter((x) => x.key !== f.key) ?? null);
      toast(`Added ${a.name}. Importing their songs…`);
      onImport(a.id);
    } catch (e: any) { toast(e.message); }
    setAdding(null);
  }
  async function listen(f: Find) {
    try {
      const title = await sample(f);
      setPlaying(title ? f.key : null);
      if (title) toast(`Playing a sample: “${title}”`, { ms: 3000 });
    } catch (e: any) { toast(e.message); setPlaying(null); }
  }
  function no(f: Find) {
    hideFind(f.name);
    if (playing === f.key) { stopSample(); setPlaying(null); }
    setFinds((l) => l?.filter((x) => x.key !== f.key) ?? null);
  }
  const hiddenCount = hiddenFinds().size;

  return (
    <section className="card stack discover">
      <h2><button className="stephead" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="steptitle">Discover artists</span><span className="chev" aria-hidden="true">{open ? '▾' : '▸'}</span></button></h2>
      {open && <>
        <p className="small muted">Similar artists that aren't in your library yet.</p>
        <div className="row wrap small">
          <label className="row">Like my
            <select id="discover-crate" value={crate} onChange={(e) => setCrate(e.target.value)}>
              <option value="">whole library</option>
              {crates.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <button className="primary" onClick={run} disabled={working}>{finds ? 'Find more' : 'Find artists'}</button>
          {hiddenCount > 0 && <button className="ghost small" onClick={() => { unhideAll(); toast('Skipped artists can show up again.'); }}>Show {hiddenCount} skipped again</button>}
        </div>
        {msg && <LogBox text={msg} busy={working || undefined} />}
        {finds && finds.length > 0 && (
          <ul className="findgrid">
            {finds.map((f) => (
              <li key={f.key} className="find">
                {f.image ? <img src={f.image} alt="" loading="lazy" /> : <span className="findimg" aria-hidden="true" />}
                <div className="stack tight minw0">
                  <strong className="findname">{f.name}</strong>
                  <span className="tiny muted">Like {f.because.slice(0, 3).join(', ')}{f.because.length > 3 ? ` +${f.because.length - 3}` : ''}</span>
                  <div className="row wrap findacts">
                    <button className="small primary" disabled={adding === f.key} onClick={() => add(f)}>{adding === f.key ? 'Adding…' : 'Add + import'}</button>
                    <button className="small" aria-label={`${playing === f.key ? 'Stop' : 'Play'} a sample of ${f.name}`} onClick={() => listen(f)}>{playing === f.key ? '■' : '▷'}</button>
                    <button className="small ghost" aria-label={`Not for me: ${f.name}`} title="Not for me" onClick={() => no(f)}>✕</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="tiny muted">Similar artists and samples from Deezer.</p>
      </>}
    </section>
  );
}
