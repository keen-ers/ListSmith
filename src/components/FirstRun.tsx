// First-run setup: import your top artists in one tap, pick a vibe, make your first playlist.
import { useEffect, useState } from 'react';
import { PRESETS, type Vibe } from '../lib/vibes';
import { loadPool } from '../lib/listening';
import { importMany } from '../lib/importer';
import LogBox, { Spinner } from './LogBox';
import LanguagePicker from './LanguagePicker';
import { browserLanguage } from '../lib/language';

const STARTERS = ['Feel Good', 'Chill', 'Workout', 'Night Drive', 'Coffee Shop', 'Sad Hours'];
const HOW_MANY = 15; // enough for a good first playlist without a long wait; add more any time

export default function FirstRun({ vibe, onVibe, onGenerate, onTopSongs, onDone, hasSongs, busy, languages, onLanguages }: {
  languages: string[]; onLanguages: (v: string[]) => void;
  vibe: Vibe; onVibe: (v: Vibe) => void; onGenerate: () => Promise<void>; onTopSongs: () => void; onDone: () => void; hasSongs: boolean; busy: boolean;
}) {
  const [msg, setMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(0);
  const [picked, setPicked] = useState(false);
  // Suggest the browser's language once; any choice here can be changed in Settings.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!languages.length) onLanguages([browserLanguage()]); }, []);

  async function importTop() {
    setImporting(true); setMsg('Finding your top artists…');
    try {
      const pool = await loadPool('topArtists', 'medium_term', setMsg);
      const list = (pool.missingArtists ?? []).slice(0, HOW_MANY);
      if (!list.length) { setMsg("Spotify didn't return any top artists yet. Use your top songs instead, or add artists on the Library tab."); return; }
      await importMany(list, setMsg);
      setImported(list.length); setMsg('');
    } catch (e: any) { setMsg(`Import stopped: ${e.message}`); }
    finally { setImporting(false); }
  }

  const step1 = imported > 0 || hasSongs;
  return (
    <section className="card stack onboard">
      <div className="row">
        <h2 className="grow">Welcome to ListSmith</h2>
        <button className="ghost small" onClick={onDone}>Skip setup</button>
      </div>
      <p className="muted small">A few quick steps to your first playlist.</p>
      <ol>
        <li className={step1 ? 'done' : ''}>
          <div className="stack tight">
            <b>Bring in the artists you listen to most</b>
            {step1 ? <span className="small ok">✓ {imported ? `Imported ${imported} artists.` : 'Your songs are ready.'}</span> : (
              <div className="row wrap">
                <button className="primary" onClick={importTop} disabled={importing}>{importing ? <><Spinner />Importing…</> : `Import my top ${HOW_MANY} artists`}</button>
                <button className="ghost small" onClick={onTopSongs} disabled={importing}>Just use my top songs</button>
              </div>
            )}
            {msg && <LogBox text={msg} busy={importing || undefined} className="small" />}
          </div>
        </li>
        <li>
          <div className="stack tight">
            <b>Languages you listen to</b>
            <LanguagePicker value={languages} onChange={onLanguages} />
          </div>
        </li>
        <li className={picked ? 'done' : ''}>
          <div className="stack tight">
            <b>Pick a vibe</b>
            <div className="chips">
              {STARTERS.map((n) => PRESETS.find((p) => p.name === n)).filter(Boolean).map((p) => (
                <button key={p!.name} className={picked && vibe.name === p!.name ? 'chip on' : 'chip'} title={p!.description}
                  onClick={() => { onVibe(structuredClone(p!)); setPicked(true); }}>{p!.name}</button>
              ))}
            </div>
          </div>
        </li>
        <li>
          <div className="stack tight">
            <b>Make it</b>
            <div className="row wrap">
              <button className="primary" disabled={!step1 || !picked || busy} onClick={async () => { await onGenerate(); onDone(); }}>
                {busy ? <><Spinner />Working…</> : 'Make my first playlist'}</button>
            </div>
          </div>
        </li>
      </ol>
    </section>
  );
}
