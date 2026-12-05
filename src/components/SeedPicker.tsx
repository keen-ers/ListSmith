import { useMemo, useState } from 'react';
import type { Features, Track } from '../lib/db';
import { describeVibe, LABELS, SCALE, seedStats, vibeFromSongs, type FeatureKey, type Vibe } from '../lib/vibes';

const MAX = 5;

/** Pick 1–5 songs, see what they sound like together, then use that as the vibe. */
export default function SeedPicker({ tracks, features, onUse, onClose }: {
  tracks: Track[]; features: Map<string, Features>;
  onUse: (vibe: Vibe, seedIds: string[], include: boolean) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Track[]>([]);
  const [include, setInclude] = useState(true);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const seen = new Set<string>();
    return tracks
      .filter((t) => features.has(t.id) && (t.name.toLowerCase().includes(s) || t.artistNames.toLowerCase().includes(s)))
      .filter((t) => !seen.has(t.id) && seen.add(t.id))
      .slice(0, 8);
  }, [q, tracks, features]);

  const fs = picked.map((t) => features.get(t.id)!).filter(Boolean);
  const vibe = fs.length ? vibeFromSongs(fs, picked.length === 1 ? `More like ${picked[0].name}` : 'More like these') : null;
  const stats = fs.length ? seedStats(fs) : null;
  const estimated = fs.some((f) => f.estimated);

  return (
    <div className="seedbox stack tight">
      <div className="row wrap">
        <strong className="grow">Start from songs</strong>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <input id="seed-search" placeholder={picked.length >= MAX ? `That's ${MAX}, the most you can pick` : 'Search your songs by title or artist'}
        value={q} disabled={picked.length >= MAX} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <ul className="results seedresults">
          {results.map((t) => (
            <li key={t.id}>
              <button className="bare row" onClick={() => { if (!picked.some((p) => p.id === t.id)) setPicked([...picked, t]); setQ(''); }}>
                {t.imageUrl && <img src={t.imageUrl} alt="" className="thumb" />}
                <span className="grow minw0">{t.name} <span className="muted small">{t.artistNames}</span></span>
                <span className="small">+ Add</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && results.length === 0 && <p className="muted small">No songs with audio data match “{q}”.</p>}
      {picked.length > 0 && (
        <div className="chips">
          {picked.map((t) => (
            <span key={t.id} className="chip saved on">
              <span className="bare">{t.name}</span>
              <button className="bare x" aria-label={`Remove ${t.name}`} onClick={() => setPicked(picked.filter((p) => p.id !== t.id))}>×</button>
            </span>
          ))}
        </div>
      )}
      {vibe && stats && (
        <div className="stack tight">
          <p className="describe"><span className="muted small">{picked.length === 1 ? 'This song:' : 'These songs together:'}</span> {describeVibe(vibe).sentence}</p>
          <div className="seedstats">
            {(Object.keys(SCALE) as FeatureKey[]).filter((k) => stats[k]).map((k) => {
              const [lo, hi] = SCALE[k]; const s = stats[k];
              const p = (v: number) => ((v - lo) / (hi - lo)) * 100;
              return (
                <div key={k} className="seedstat small">
                  <span>{LABELS[k]}</span>
                  <span className="bar"><i style={{ left: `${p(s.lo)}%`, width: `${Math.max(1.5, p(s.hi) - p(s.lo))}%` }} /></span>
                  <span className="num muted">{k === 'tempo' ? Math.round(s.mean) : s.mean.toFixed(2)}</span>
                </div>
              );
            })}
          </div>
          {estimated && <p className="muted small">Some are estimated from their album.</p>}
          <div className="row wrap small">
            <label><input type="checkbox" id="seed-include" checked={include} onChange={(e) => setInclude(e.target.checked)} /> Put {picked.length === 1 ? 'this song' : 'these songs'} in the playlist</label>
            <button className="primary" onClick={() => onUse(vibe, picked.map((t) => t.id), include)}>Use this vibe</button>
          </div>
        </div>
      )}
    </div>
  );
}
