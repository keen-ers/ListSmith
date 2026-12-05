// Pieces of the Build screen that look different in each style (Settings → Appearance).
// The controls underneath are the same everywhere, so every style can do everything.
import type { ReactNode } from 'react';
import type { Style } from '../lib/theme';
import type { Scored } from '../lib/vibes';

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
/** The step number before a section title: "1", "I." or "CH1". */
export function stepLabel(style: Style, n: number) {
  return style === 'liner' ? `${ROMAN[n - 1]}.` : style === 'desk' ? `CH${n}` : String(n);
}

export const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
export const hmmss = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
// Camelot wheel number for a Spotify key (0 = C) and mode (1 = major), as DJs write it.
const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
export function camelot(key?: number, mode?: number) {
  if (key == null || key < 0 || key > 11 || mode == null) return '–';
  return mode === 1 ? `${CAMELOT_MAJOR[key]}B` : `${((CAMELOT_MAJOR[key] + 8) % 12) + 1}A`;
}

type RangeProps = {
  style: Style; lo: number; hi: number; step: number; min: number; max: number;
  onMin: (v: number) => void; onMax: (v: number) => void;
  idMin: string; idMax: string; labelMin: string; labelMax: string;
};
/**
 * Two range inputs on one rail. Studio draws a rail with a filled band, Liner Notes a row of dots,
 * Mixing Desk a vertical fader. The real inputs sit on top in every style, so dragging and arrow keys work the same.
 */
export function RangeControl(p: RangeProps) {
  const pct = (v: number) => ((v - p.lo) / (p.hi - p.lo)) * 100;
  const a = pct(p.min), b = pct(p.max);
  const inputs = (
    <>
      <input type="range" className={p.min > (p.lo + p.hi) / 2 ? 'top' : ''} id={p.idMin} min={p.lo} max={p.hi} step={p.step} value={p.min}
        onChange={(e) => p.onMin(+e.target.value)} aria-label={p.labelMin} />
      <input type="range" id={p.idMax} min={p.lo} max={p.hi} step={p.step} value={p.max}
        onChange={(e) => p.onMax(+e.target.value)} aria-label={p.labelMax} />
    </>
  );
  if (p.style === 'liner') {
    const N = 12;
    return (
      <div className="dual dots">
        <div className="dotrow" aria-hidden="true">
          {Array.from({ length: N }, (_, i) => { const at = (i / (N - 1)) * 100; return <i key={i} className={at >= a - 0.01 && at <= b + 0.01 ? 'on' : ''} />; })}
        </div>
        {inputs}
      </div>
    );
  }
  if (p.style === 'desk') {
    return (
      <div className="fader">
        <div className="dual">
          <div className="rail"><div className="fill" style={{ left: `${a}%`, right: `${100 - b}%` }} /></div>
          {inputs}
        </div>
      </div>
    );
  }
  return (
    <div className="dual">
      <div className="rail"><div className="fill" style={{ left: `${a}%`, right: `${100 - b}%` }} /></div>
      {inputs}
    </div>
  );
}

const timeOfDay = () => { const h = new Date().getHours(); return h < 5 ? 'tonight' : h < 12 ? 'this morning' : h < 17 ? 'this afternoon' : 'tonight'; };

/** The "describe a vibe" box at the top of Build. */
export function VibePrompt({ style, children }: { style: Style; children: ReactNode }) {
  if (style === 'classic') return <>{children}</>;
  if (style === 'studio') return <><h1 className="hero">What does {timeOfDay()} sound like?</h1>{children}</>;
  if (style === 'liner') return <><span className="kicker">A playlist for</span>{children}</>;
  return <><span className="panel-label"><span>VIBE</span></span>{children}</>;
}

type HeadProps = {
  style: Style; list: Scored[]; name: string; vibeTitle: string; sentence: string; volume: number;
  actions?: ReactNode;
};
/** The top of the preview: a cover and title in Studio and Liner Notes, a readout in Mixing Desk. */
export function PreviewHead({ style, list, name, vibeTitle, sentence, volume, actions }: HeadProps) {
  const ms = list.reduce((x, s) => x + (s.track.durationMs || 0), 0);
  const min = Math.round(ms / 60000);
  const len = min >= 60 ? `${Math.floor(min / 60)} hr ${min % 60} min` : `${min} min`;
  const bpms = list.map((s) => s.f.tempo).filter((t): t is number => !!t);
  const avgBpm = bpms.length ? Math.round(bpms.reduce((x, y) => x + y, 0) / bpms.length) : 0;
  if (!list.length || style === 'classic') return <h2>Preview</h2>;
  if (style === 'studio') {
    const art = [...new Set(list.map((s) => s.track.imageUrl).filter(Boolean))].slice(0, 4) as string[];
    return (
      <div className="phead">
        <div className="mosaic" aria-hidden="true">{art.map((u) => <img key={u} src={u} alt="" />)}</div>
        <div className="grow minw0 stack tight">
          <span className="kicker">Preview</span>
          <h2 className="ptitle">{name || vibeTitle}</h2>
          <span className="muted">{list.length} songs · {len}{avgBpm ? ` · avg ${avgBpm} BPM` : ''}</span>
          {actions && <div className="row wrap">{actions}</div>}
        </div>
      </div>
    );
  }
  if (style === 'liner') {
    const artists = [...new Set(list.map((s) => s.track.artistNames.split(', ')[0]))];
    const credit = artists.length > 3 ? `${artists.slice(0, 3).join(', ')} and ${artists.length - 3} more` : artists.join(', ');
    return (
      <div className="phead stack">
        <div className="sleeve">
          <span className="kicker">ListSmith · Vol. {volume}</span>
          <h2 className="ptitle">{vibeTitle}</h2>
          <span className="small">{credit}</span>
        </div>
        {actions && <div className="row wrap">{actions}</div>}
        <p className="blurb">{sentence}</p>
        <div className="side"><span>Side A</span><span className="muted small">{list.length} songs · {len}</span></div>
      </div>
    );
  }
  return (
    <div className="phead stack tight">
      <div className="row wrap">
        <span className="panel-label grow"><span>OUTPUT · {(name || vibeTitle).toUpperCase()} · {list.length} TRACKS · {hmmss(ms)}</span></span>
        {actions}
      </div>
    </div>
  );
}
