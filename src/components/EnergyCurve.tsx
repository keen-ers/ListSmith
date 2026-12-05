import type { Scored } from '../lib/vibes';

/** A small chart of energy (solid) and mood (dashed) from the first song to the last. */
export default function EnergyCurve({ list }: { list: Scored[] }) {
  if (list.length < 3) return null;
  const W = 300, H = 64, pad = 4;
  const x = (i: number) => pad + (i / (list.length - 1)) * (W - pad * 2);
  // Each line is zoomed to its own range in this playlist, since a vibe keeps energy in a band
  // (say 0.6–0.85) and on a full 0–1 scale even a clear build-up looks flat.
  const bounds = (k: 'energy' | 'valence'): [number, number] => {
    const vals = list.map((s) => s.f[k]).filter((v): v is number => v != null);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (!vals.length) return [0, 1];
    if (hi - lo < 0.2) { const m = (lo + hi) / 2; lo = m - 0.1; hi = m + 0.1; }
    return [Math.max(0, lo - 0.02), Math.min(1, hi + 0.02)];
  };
  const B = { energy: bounds('energy'), valence: bounds('valence') };
  const y = (v: number | undefined, k: 'energy' | 'valence') => { const [lo, hi] = B[k]; return pad + (1 - ((v ?? (lo + hi) / 2) - lo) / (hi - lo)) * (H - pad * 2); };
  const path = (k: 'energy' | 'valence') => list.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.f[k], k).toFixed(1)}`).join(' ');
  const area = `${path('energy')} L${x(list.length - 1)},${H - pad} L${x(0)},${H - pad} Z`;
  return (
    <figure className="curve" aria-label="Energy and mood across the playlist">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img">
        <line x1={pad} x2={W - pad} y1={H / 2} y2={H / 2} className="mid" />
        <path d={area} className="area" />
        <path d={path('energy')} className="energy" vectorEffect="non-scaling-stroke" />
        <path d={path('valence')} className="mood" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="row tiny muted">
        <span className="grow"><i className="key energy" />Energy <i className="key mood" />Mood</span>
        <span>first song → last song · energy {Math.round(B.energy[0] * 100)}–{Math.round(B.energy[1] * 100)}, mood {Math.round(B.valence[0] * 100)}–{Math.round(B.valence[1] * 100)}</span>
      </figcaption>
    </figure>
  );
}
