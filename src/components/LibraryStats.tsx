// Library stats: only computed when you open the card, so the Library tab stays quick.
import { useEffect, useState } from 'react';
import { db, type Artist, type Features, type Track } from '../lib/db';
import { visibleSubs } from '../lib/subvis';
import { Spinner } from './LogBox';

type Row = { label: string; n: number; note?: string };
type Stats = {
  artists: number; songs: number; measured: number; clip: number; estimated: number; missing: number;
  crates: Row[]; decades: Row[]; subs: Row[]; bpm?: { lo: number; median: number; hi: number };
  saddest?: Row; happiest?: Row; loudest?: Row; calmest?: Row; danceCrate?: Row; avgEnergy: number; avgMood: number; hours: number;
};
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

async function compute(): Promise<Stats> {
  const [artists, tracks, feats] = await Promise.all([db.artists.toArray(), db.tracks.where('isMain').equals(1).toArray(), db.features.toArray()]);
  const fById = new Map(feats.filter((f) => f.status === 'ok').map((f) => [f.id, f]));
  const byArtist = new Map(artists.map((a) => [a.id, a]));
  const mine = tracks.filter((t) => byArtist.has(t.artistId)); // only artists you imported
  const ok = mine.map((t) => [t, fById.get(t.id)] as [Track, Features | undefined]);
  const withF = ok.filter((x): x is [Track, Features] => !!x[1]);
  const count = <K,>(xs: K[]) => { const m = new Map<K, number>(); xs.forEach((x) => m.set(x, (m.get(x) ?? 0) + 1)); return m; };
  const top = (m: Map<string, number>, n = 99) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, k]) => ({ label, n: k }));

  // Per-artist averages, only for artists with at least 5 measured songs.
  const per = new Map<string, Features[]>();
  for (const [t, f] of withF) { const l = per.get(t.artistId) ?? []; l.push(f); per.set(t.artistId, l); }
  const avg = (fs: Features[], k: 'valence' | 'energy' | 'danceability') => fs.reduce((a, f) => a + (f[k] ?? 0), 0) / fs.length;
  const artistAvg = [...per].filter(([, fs]) => fs.length >= 5).map(([id, fs]) => ({ a: byArtist.get(id) as Artist, mood: avg(fs, 'valence'), energy: avg(fs, 'energy') }));
  const pick = (k: 'mood' | 'energy', dir: 1 | -1) => {
    const x = [...artistAvg].sort((p, q) => dir * (q[k] - p[k]))[0];
    return x && { label: x.a.name, n: Math.round(x[k] * 100) };
  };
  const crateDance = new Map<string, Features[]>();
  for (const [t, f] of withF) { const c = byArtist.get(t.artistId)?.crate || 'No crate'; crateDance.set(c, [...(crateDance.get(c) ?? []), f]); }
  const dance = [...crateDance].filter(([, fs]) => fs.length >= 10).map(([c, fs]) => ({ label: c, n: Math.round(avg(fs, 'danceability') * 100) })).sort((a, b) => b.n - a.n)[0];
  const subs = visibleSubs(artists);
  const tempos = withF.map(([, f]) => f.tempo ?? 0).filter((x) => x > 40);
  const sorted = [...tempos].sort((a, b) => a - b);
  return {
    artists: artists.length, songs: mine.length, measured: withF.filter(([, f]) => !f.estimated && !f.clip).length,
    clip: withF.filter(([, f]) => f.clip).length, estimated: withF.filter(([, f]) => f.estimated).length, missing: mine.length - withF.length,
    crates: top(count(mine.map((t) => byArtist.get(t.artistId)?.crate || 'No crate'))),
    decades: [...count(mine.filter((t) => t.releaseYear > 1900).map((t) => `${Math.floor(t.releaseYear / 10) * 10}s`))].sort((a, b) => a[0].localeCompare(b[0])).map(([label, n]) => ({ label, n })),
    subs: top(count(artists.flatMap((a) => subs.get(a.id) ?? [])), 8).map((r) => ({ ...r, note: `${r.n} artist${r.n === 1 ? '' : 's'}` })),
    bpm: sorted.length ? { lo: Math.round(sorted[Math.floor(sorted.length * 0.05)]), median: Math.round(median(tempos)), hi: Math.round(sorted[Math.floor(sorted.length * 0.95)]) } : undefined,
    saddest: pick('mood', -1), happiest: pick('mood', 1), loudest: pick('energy', 1), calmest: pick('energy', -1), danceCrate: dance,
    avgEnergy: withF.length ? Math.round(avg(withF.map((x) => x[1]), 'energy') * 100) : 0,
    avgMood: withF.length ? Math.round(avg(withF.map((x) => x[1]), 'valence') * 100) : 0,
    hours: Math.round(mine.reduce((a, t) => a + (t.durationMs || 0), 0) / 3600e3),
  };
}

function Bars({ rows, total }: { rows: Row[]; total?: number }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.label} className="bar-row"><span className="minw0" title={r.label} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
          <span className="b"><i style={{ width: `${(r.n / max) * 100}%` }} /></span>
          <span className="num muted right">{r.note ?? (total ? `${pct(r.n, total)}%` : r.n)}</span></div>
      ))}
    </div>
  );
}

export default function LibraryStats() {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { if (open && !s) compute().then(setS); }, [open, s]);
  const Stat = ({ v, l }: { v: string | number; l: string }) => <div className="stat"><b>{v}</b><span>{l}</span></div>;
  const Who = ({ r, l, unit }: { r?: Row; l: string; unit: string }) => r ? <div className="stat"><b style={{ fontSize: '1rem' }}>{r.label}</b><span>{l} · {unit} {r.n}</span></div> : null;
  return (
    <section className="card stack">
      <div className="row">
        <h2 className="grow">Library stats</h2>
        <button className="small" aria-expanded={open} onClick={() => { setOpen(!open); if (open) setS(null); }}>{open ? 'Hide' : 'Show'}</button>
      </div>
      {open && !s && <p className="muted small"><Spinner />Counting…</p>}
      {open && s && (
        <>
          <div className="stats-grid">
            <Stat v={s.artists} l="artists" />
            <Stat v={s.songs.toLocaleString()} l={`songs · about ${s.hours} hours`} />
            <Stat v={`${pct(s.songs - s.missing, s.songs)}%`} l="songs with audio data" />
            {s.bpm && <Stat v={`${s.bpm.median} BPM`} l={`median · most between ${s.bpm.lo} and ${s.bpm.hi}`} />}
            <Stat v={s.avgEnergy} l="average energy (0–100)" />
            <Stat v={s.avgMood} l="average mood (0–100, sad → happy)" />
          </div>
          <p className="muted small">Audio data: {s.measured.toLocaleString()} measured, {s.clip.toLocaleString()} from 30-second previews, {s.estimated.toLocaleString()} estimated from their album, {s.missing.toLocaleString()} without any yet.</p>
          <div className="stats-grid">
            <Who r={s.happiest} l="happiest artist" unit="mood" />
            <Who r={s.saddest} l="moodiest artist" unit="mood" />
            <Who r={s.loudest} l="most energetic artist" unit="energy" />
            <Who r={s.calmest} l="calmest artist" unit="energy" />
            <Who r={s.danceCrate} l="most danceable crate" unit="danceability" />
          </div>
          <h3 className="small">Songs per crate</h3>
          <Bars rows={s.crates} total={s.songs} />
          {s.decades.length > 1 && <><h3 className="small">Songs by decade</h3><Bars rows={s.decades} total={s.songs} /></>}
          {s.subs.length > 0 && <><h3 className="small">Biggest sub-crates</h3><Bars rows={s.subs} /></>}
        </>
      )}
    </section>
  );
}
