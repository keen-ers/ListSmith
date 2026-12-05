// Every song as a dot: mood left to right (sad → happy), energy bottom to top (calm → intense).
// Drag a box around a region to make the vibe "songs like these". Drawn on a canvas so thousands
// of dots stay fast, and only loaded when opened.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Features, Track } from '../lib/db';

type Dot = { t: Track; f: Features; crate: string };
type Box = { x0: number; y0: number; x1: number; y1: number }; // in 0..1 (mood, energy)
const PALETTE = ['#2f6b4f', '#c2673a', '#3a6ec2', '#a33fa0', '#c2a23a', '#3aa6a6', '#7a7a7a', '#c23a5a'];

export default function VibeMap({ songs, crateOf, highlight, onPick, onClose }: {
  songs: { t: Track; f: Features }[]; crateOf: (t: Track) => string; highlight: Set<string>;
  onPick: (r: { energy: [number, number]; valence: [number, number]; count: number }) => void; onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [drag, setDrag] = useState<Box | null>(null);
  const [hover, setHover] = useState<Dot | null>(null);
  const dots = useMemo<Dot[]>(() => songs.filter((s) => s.f.energy != null && s.f.valence != null).map((s) => ({ ...s, crate: crateOf(s.t) })), [songs, crateOf]);
  const crates = useMemo(() => [...new Set(dots.map((d) => d.crate))].sort(), [dots]);
  const color = (c: string) => PALETTE[crates.indexOf(c) % PALETTE.length];
  const sel = box ?? drag;
  const inBox = (d: Dot, b: Box) => {
    const [mx0, mx1] = [Math.min(b.x0, b.x1), Math.max(b.x0, b.x1)], [ey0, ey1] = [Math.min(b.y0, b.y1), Math.max(b.y0, b.y1)];
    return d.f.valence! >= mx0 && d.f.valence! <= mx1 && d.f.energy! >= ey0 && d.f.energy! <= ey1;
  };
  const picked = sel ? dots.filter((d) => inBox(d, sel)).length : 0;

  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d')!; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    const css = getComputedStyle(c);
    g.strokeStyle = css.getPropertyValue('--line') || '#ccc'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    const r = dots.length > 3000 ? 1.6 : dots.length > 800 ? 2.2 : 3;
    for (const d of dots) {
      const on = highlight.has(d.t.id);
      g.globalAlpha = sel && !inBox(d, sel) ? 0.18 : on ? 1 : 0.65;
      g.fillStyle = color(d.crate);
      g.beginPath(); g.arc(d.f.valence! * w, (1 - d.f.energy!) * h, on ? r + 1.5 : r, 0, Math.PI * 2); g.fill();
      if (on) { g.globalAlpha = 1; g.strokeStyle = css.color; g.stroke(); }
    }
    g.globalAlpha = 1;
    if (sel) {
      g.strokeStyle = css.getPropertyValue('--accent') || '#2f6b4f'; g.lineWidth = 2; g.setLineDash([5, 4]);
      g.strokeRect(sel.x0 * w, (1 - sel.y0) * h, (sel.x1 - sel.x0) * w, (sel.y0 - sel.y1) * h); g.setLineDash([]);
    }
  }, [dots, sel, highlight, crates]);

  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)) };
  };
  const nearest = (p: { x: number; y: number }) => {
    let best: Dot | null = null, bd = 0.0009; // about 3% of the width
    for (const d of dots) { const dd = (d.f.valence! - p.x) ** 2 + (d.f.energy! - p.y) ** 2; if (dd < bd) { bd = dd; best = d; } }
    return best;
  };

  return (
    <div className="vibemap stack tight">
      <div className="row wrap">
        <strong className="grow">Vibe map <span className="muted small">{dots.length} songs</span></strong>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <p className="muted small">Drag a box around songs to make a vibe from them.</p>
      <div className="mapwrap">
        <span className="axis y">Energy ↑</span>
        <canvas ref={canvas} className="mapcanvas" style={{ touchAction: 'none' }}
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); const p = at(e); setBox(null); setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }}
          onPointerMove={(e) => { const p = at(e); if (drag) setDrag({ ...drag, x1: p.x, y1: p.y }); else setHover(nearest(p)); }}
          onPointerUp={() => { if (drag && Math.abs(drag.x1 - drag.x0) > 0.02 && Math.abs(drag.y1 - drag.y0) > 0.02) setBox(drag); setDrag(null); }}
          onPointerLeave={() => setHover(null)} />
        <span className="axis x">Mood: sad ← → happy</span>
      </div>
      {hover && !drag && <p className="small"><b>{hover.t.name}</b> <span className="muted">{hover.t.artistNames} · energy {hover.f.energy!.toFixed(2)}, mood {hover.f.valence!.toFixed(2)}</span></p>}
      <div className="chips small">{crates.map((c) => <span key={c} className="legend"><i style={{ background: color(c) }} />{c}</span>)}</div>
      {sel && (
        <div className="row wrap small">
          <span className="grow">{picked} song{picked === 1 ? '' : 's'} in the box</span>
          <button className="ghost small" onClick={() => setBox(null)}>Clear</button>
          <button className="primary" disabled={!box || picked < 3} onClick={() => box && onPick({
            energy: [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)], valence: [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)], count: picked,
          })}>Use this region</button>
        </div>
      )}
    </div>
  );
}
