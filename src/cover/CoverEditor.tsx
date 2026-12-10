// The cover designer: a full-screen editor for a playlist's cover art. Loaded only when opened.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, type Album, type SavedPlaylist } from '../lib/db';
import { vibeColors } from '../lib/cover';
import { hasScope } from '../lib/auth';
import { Spinner } from '../components/LogBox';
import { BOARD, blankDesign, cropRect, FONTS, imageSrc, loadImage, newLayer, render, uid, type Design, type FontKey, type ImageLayer, type Layer, type Pattern, type ShapeKind, type TextLayer } from './design';
import { drawIcon, ICON_NAMES, ICONS } from './icons';
import { TEMPLATES } from './templates';
import { coversFor, saveDesign } from './save';

const EMOJI = ['🎧', '🎵', '🎶', '🎤', '🎸', '🎹', '🥁', '🎷', '🎺', '🎻', '📻', '💿', '📀', '📼', '🔊', '🪩',
  '❤️', '💔', '💖', '✨', '⭐', '🌟', '🔥', '💫', '⚡', '🌈', '☀️', '🌙', '🌧️', '❄️', '🌊', '🌴', '🌵', '🌸', '🌻', '🍂',
  '☕', '🍵', '🍷', '🍹', '🍕', '🍩', '🚗', '🛣️', '🏙️', '🏔️', '🏖️', '⛺', '🎉', '🎂', '🎄', '🎃', '🙏', '✝️', '🕊️',
  '😎', '😴', '🥰', '😭', '🤘', '💃', '🕺', '🏃', '🧘', '🏋️', '📚', '💻', '🌎', '🚀', '👑', '💎', '🖤', '🤍'];
const SHAPES: [ShapeKind, string][] = [['rect', 'Rectangle'], ['circle', 'Circle'], ['triangle', 'Triangle'], ['star', 'Star'], ['heart', 'Heart'], ['line', 'Line'], ['record', 'Record']];
const PATTERNS: [Pattern, string][] = [['none', 'None'], ['stripes', 'Stripes'], ['dots', 'Dots'], ['sunburst', 'Sunburst'], ['grooves', 'Record grooves'], ['checker', 'Checkers'], ['grid', 'Grid']];
type Tab = 'add' | 'bg' | 'edit' | 'layers' | 'templates';
const SNAP = 12;

const label = (l: Layer) => l.kind === 'text' ? `Text: ${l.text.split('\n')[0].slice(0, 18) || '…'}` : l.kind === 'shape' ? SHAPES.find(([k]) => k === l.shape)?.[1] ?? 'Shape'
  : l.kind === 'icon' ? `Icon: ${ICONS[l.icon]?.label ?? l.icon}` : l.kind === 'emoji' ? `Emoji ${l.char}` : l.kind === 'grid' ? `Cover grid ${l.n}×${l.n}` : l.slot != null ? `Cover #${l.slot + 1}` : 'Picture';
const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : '#ffffff');

function Color({ value, onChange, title }: { value: string; onChange: (c: string) => void; title: string }) {
  return <label className="ce-color" title={title}><input type="color" value={hex(value)} onChange={(e) => onChange(e.target.value)} aria-label={title} /><span className="small">{title}</span></label>;
}
function Num({ label: l, value, min, max, step = 1, onChange, suffix = '' }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <label className="ce-num small"><span className="row"><span className="grow">{l}</span><span className="muted num">{Math.round(value * 100) / 100}{suffix}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} /></label>
  );
}
function IconThumb({ name, color }: { name: string; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current; if (!c) return; const g = c.getContext('2d')!; g.clearRect(0, 0, 48, 48); g.save(); g.translate(24, 24); drawIcon(g, name, 40, 40, color === 'currentColor' ? getComputedStyle(c).color : color, 2); g.restore(); }, [name, color]);
  return <canvas ref={ref} width={48} height={48} aria-hidden="true" />;
}
function TemplateThumb({ design, covers }: { design: Design; covers: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) render(ref.current, design, covers); }, [design, covers]);
  return <canvas ref={ref} width={160} height={160} aria-hidden="true" />;
}

/** Shrinks a photo to at most 1000 px so designs stay small enough to sync. */
async function photoToDataUrl(file: File) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return { src: c.toDataURL('image/jpeg', 0.85), ratio: c.width / c.height };
}

export default function CoverEditor({ playlist, onClose }: { playlist: SavedPlaylist; onClose: () => void }) {
  const r = playlist.settings?.vibe?.ranges;
  const [c1, c2] = vibeColors(r?.energy?.ideal, r?.valence?.ideal);
  const toHexColor = (hsl: string) => { const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = hsl; return c.fillStyle as string; };
  const ctx = useMemo(() => ({ title: playlist.name.split(' · ')[0], c1: toHexColor(c1), c2: toHexColor(c2) }), [playlist.name, c1, c2]);

  const [design, setDesign] = useState<Design>(() => playlist.design ? structuredClone(playlist.design) : TEMPLATES[0].make(ctx));
  const [past, setPast] = useState<Design[]>([]);
  const [future, setFuture] = useState<Design[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(playlist.design ? 'layers' : 'templates');
  const [covers, setCovers] = useState<string[]>([]);
  const [guides, setGuides] = useState<{ v?: number; h?: number }>({});
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [libFind, setLibFind] = useState('');
  const [libAlbums, setLibAlbums] = useState<(Album & { artist: string })[]>([]);
  const [crop, setCrop] = useState<{ id: string; w: number; h: number } | null>(null); // the picture being cropped, and its size
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => { coversFor(playlist.trackIds).then(setCovers); }, [playlist.trackIds]);
  // Draw whenever anything changes (images are cached, so this is quick).
  useEffect(() => { if (canvas.current) render(canvas.current, design, covers, { cropping: crop?.id }); }, [design, covers, crop]);
  useEffect(() => { if (crop && crop.id !== sel) setCrop(null); }, [sel, crop]);

  const commit = useCallback((next: Design) => { setPast((p) => [...p.slice(-59), design]); setFuture([]); setDesign(next); }, [design]);
  const undo = () => { if (!past.length) return; setFuture((f) => [design, ...f]); setDesign(past[past.length - 1]); setPast((p) => p.slice(0, -1)); };
  const redo = () => { if (!future.length) return; setPast((p) => [...p, design]); setDesign(future[0]); setFuture((f) => f.slice(1)); };
  const layer = design.layers.find((l) => l.id === sel) ?? null;
  const patch = (id: string, ch: Partial<Layer>) => commit({ ...design, layers: design.layers.map((l) => (l.id === id ? ({ ...l, ...ch } as Layer) : l)) });
  const add = (l: Layer) => { commit({ ...design, layers: [...design.layers, l] }); setSel(l.id); setTab('edit'); };
  const remove = (id: string) => { commit({ ...design, layers: design.layers.filter((l) => l.id !== id) }); setSel(null); };
  const duplicate = (l: Layer) => add({ ...structuredClone(l), id: uid(), x: l.x + 30, y: l.y + 30, locked: false });
  const move = (id: string, by: number) => {
    const i = design.layers.findIndex((l) => l.id === id), j = Math.max(0, Math.min(design.layers.length - 1, i + by));
    if (i === j) return; const ls = [...design.layers]; const [x] = ls.splice(i, 1); ls.splice(j, 0, x); commit({ ...design, layers: ls });
  };

  // ----- pointer: select, move, resize, rotate -----
  const toBoard = (e: { clientX: number; clientY: number }) => { const b = stage.current!.getBoundingClientRect(); return { x: ((e.clientX - b.left) / b.width) * BOARD, y: ((e.clientY - b.top) / b.height) * BOARD }; };
  const hit = (p: { x: number; y: number }) => [...design.layers].reverse().find((l) => {
    if (l.hidden || l.locked) return false;
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2, a = (-l.rot * Math.PI) / 180;
    const dx = p.x - cx, dy = p.y - cy, lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    const pad = Math.max(0, 30 - Math.min(l.w, l.h) / 2); // thin lines are still easy to grab
    return Math.abs(lx) <= l.w / 2 + pad && Math.abs(ly) <= l.h / 2 + pad;
  });
  function drag(e: React.PointerEvent, mode: 'move' | 'scale' | 'width' | 'height' | 'rotate', target: Layer) {
    e.preventDefault(); e.stopPropagation();
    const start = toBoard(e), snapshot = design, l0 = target, cx = l0.x + l0.w / 2, cy = l0.y + l0.h / 2;
    const d0 = Math.hypot(start.x - cx, start.y - cy) || 1, a = (l0.rot * Math.PI) / 180;
    let changed = false;
    const onMove = (ev: PointerEvent) => {
      const p = toBoard(ev); changed = true;
      let ch: Partial<Layer> = {};
      if (mode === 'move') {
        let x = l0.x + p.x - start.x, y = l0.y + p.y - start.y; const g: { v?: number; h?: number } = {};
        const mx = x + l0.w / 2, my = y + l0.h / 2;
        if (Math.abs(mx - BOARD / 2) < SNAP) { x = BOARD / 2 - l0.w / 2; g.v = BOARD / 2; } else if (Math.abs(x) < SNAP) { x = 0; g.v = 0; } else if (Math.abs(x + l0.w - BOARD) < SNAP) { x = BOARD - l0.w; g.v = BOARD; }
        if (Math.abs(my - BOARD / 2) < SNAP) { y = BOARD / 2 - l0.h / 2; g.h = BOARD / 2; } else if (Math.abs(y) < SNAP) { y = 0; g.h = 0; } else if (Math.abs(y + l0.h - BOARD) < SNAP) { y = BOARD - l0.h; g.h = BOARD; }
        setGuides(g); ch = { x, y };
      } else if (mode === 'rotate') {
        let deg = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90; deg = ((deg % 360) + 360) % 360;
        const near = Math.round(deg / 45) * 45; if (Math.abs(deg - near) < 4) deg = near % 360;
        ch = { rot: Math.round(deg) };
      } else {
        const dx = p.x - start.x, dy = p.y - start.y, lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a);
        let w = l0.w, h = l0.h;
        if (mode === 'scale') { const k = Math.max(0.05, Math.hypot(p.x - cx, p.y - cy) / d0); w = l0.w * k; h = l0.h * k; if (l0.kind === 'text') (ch as Partial<TextLayer>).size = Math.max(8, l0.size * k); }
        if (mode === 'width') w = Math.max(10, l0.w + 2 * lx);
        if (mode === 'height') h = Math.max(4, l0.h + 2 * ly);
        ch = { ...ch, w, h, x: cx - w / 2, y: cy - h / 2 };
      }
      setDesign({ ...snapshot, layers: snapshot.layers.map((l) => (l.id === l0.id ? ({ ...l, ...ch } as Layer) : l)) });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
      setGuides({});
      if (changed) { setPast((p) => [...p.slice(-59), snapshot]); setFuture([]); }
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  }
  const onStageDown = (e: React.PointerEvent) => { if (cropping) return cropDrag(e, 'pan', cropping); const l = hit(toBoard(e)); setSel(l?.id ?? null); if (l) { setTab('edit'); drag(e, 'move', l); } };

  // ----- cropping: the picture stays put while the frame's edges move, or the picture slides under the frame -----
  const cropping = layer?.kind === 'image' && crop?.id === layer.id ? layer : null;
  async function startCrop(l: ImageLayer) {
    const src = imageSrc(l, covers), img = src ? await loadImage(src) : null;
    if (img) { setSel(l.id); setTab('edit'); setCrop({ id: l.id, w: img.width, h: img.height }); }
  }
  type Edge = 'pan' | 'l' | 'r' | 't' | 'b' | 'tl' | 'tr' | 'bl' | 'br';
  function cropDrag(e: React.PointerEvent, mode: Edge, l0: ImageLayer) {
    if (!crop) return;
    e.preventDefault(); e.stopPropagation();
    const { w: iw, h: ih } = crop, start = toBoard(e), snapshot = design, a = (l0.rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    const c = cropRect(iw, ih, l0.w, l0.h, l0.crop), MIN = 20;
    // everything in the frame's own (unrotated) space, centered on the frame
    const f0 = { L: -l0.w / 2, R: l0.w / 2, T: -l0.h / 2, B: l0.h / 2, IL: -l0.w / 2 - c.sx * c.s, IT: -l0.h / 2 - c.sy * c.s, IW: iw * c.s, IH: ih * c.s };
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    let changed = false;
    const onMove = (ev: PointerEvent) => {
      const p = toBoard(ev), dx = p.x - start.x, dy = p.y - start.y, lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
      const f = { ...f0 }; changed = true;
      if (mode === 'pan') { f.IL = clamp(f0.IL + lx, f0.R - f0.IW, f0.L); f.IT = clamp(f0.IT + ly, f0.B - f0.IH, f0.T); }
      if (mode.includes('l')) f.L = clamp(f0.L + lx, f0.IL, f0.R - MIN);
      if (mode.includes('r')) f.R = clamp(f0.R + lx, f0.L + MIN, f0.IL + f0.IW);
      if (mode.includes('t')) f.T = clamp(f0.T + ly, f0.IT, f0.B - MIN);
      if (mode.includes('b')) f.B = clamp(f0.B + ly, f0.T + MIN, f0.IT + f0.IH);
      const w = f.R - f.L, h = f.B - f.T, mx = (f.L + f.R) / 2, my = (f.T + f.B) / 2;
      const cx = l0.x + l0.w / 2 + mx * cos - my * sin, cy = l0.y + l0.h / 2 + mx * sin + my * cos;
      const z = f.IW / iw / Math.max(w / iw, h / ih);
      const ch: Partial<ImageLayer> = { x: cx - w / 2, y: cy - h / 2, w, h, crop: { z, cx: (mx - f.IL) / f.IW, cy: (my - f.IT) / f.IH } };
      setDesign({ ...snapshot, layers: snapshot.layers.map((l) => (l.id === l0.id ? ({ ...l, ...ch } as Layer) : l)) });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
      if (changed) { setPast((p) => [...p.slice(-59), snapshot]); setFuture([]); }
    };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  }
  /** Turns a picture into the background: fills the cover, goes to the bottom, and is locked so it doesn't move by accident. */
  function makeBackground(l: ImageLayer) {
    const bgl: ImageLayer = { ...l, x: 0, y: 0, w: BOARD, h: BOARD, rot: 0, round: false, radius: 0, borderW: 0, locked: true };
    commit({ ...design, layers: [bgl, ...design.layers.filter((x) => x.id !== l.id)] }); setSel(l.id); setTab('edit');
  }
  const addBackground = (o: Partial<ImageLayer>) => { const l = newLayer.image({ ...o, x: 0, y: 0, w: BOARD, h: BOARD, locked: true }); commit({ ...design, layers: [l, ...design.layers] }); setSel(l.id); setTab('edit'); };
  const isBackground = (l: Layer) => l.kind === 'image' && l.x === 0 && l.y === 0 && l.w === BOARD && l.h === BOARD && !l.rot;
  /** Back to the whole picture, in a frame of its own shape. */
  function resetCrop(l: ImageLayer) {
    if (!crop) return patch(l.id, { crop: undefined });
    const k = Math.sqrt((l.w * l.h) / (crop.w * crop.h)), w = crop.w * k, h = crop.h * k;
    patch(l.id, { crop: undefined, w, h, x: l.x + (l.w - w) / 2, y: l.y + (l.h - h) / 2 });
  }

  // ----- keyboard -----
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) { if (e.key === 'Escape') t.blur(); return; }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if ((e.key === 'Escape' || e.key === 'Enter') && crop) { setCrop(null); return; }
      if (e.key === 'Escape') { sel ? setSel(null) : onClose(); return; }
      if (!layer) return;
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(layer); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(layer.id); return; }
      const step = e.shiftKey ? 20 : 2;
      const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
      if (by && !layer.locked) { e.preventDefault(); patch(layer.id, { x: layer.x + by[0], y: layer.y + by[1] }); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  // ----- library covers -----
  useEffect(() => {
    if (tab !== 'add') return;
    let live = true;
    (async () => {
      const [albums, artists] = await Promise.all([db.albums.toArray(), db.artists.toArray()]);
      const names = new Map(artists.map((a) => [a.id, a.name]));
      const q = libFind.trim().toLowerCase();
      const list = albums.filter((a) => a.imageUrl).map((a) => ({ ...a, artist: names.get(a.artistId) ?? '' }))
        .filter((a) => !q || a.name.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)).slice(0, 40);
      if (live) setLibAlbums(list);
    })();
    return () => { live = false; };
  }, [tab, libFind]);

  async function setAsCover() {
    if (!hasScope('ugc-image-upload')) { setMsg('Reconnect Spotify (Settings) to allow cover uploads, then try again.'); return; }
    setSaving(true); setMsg('Saving the cover to Spotify…');
    try { await saveDesign(playlist, design, covers); setMsg(''); onClose(); }
    catch (e: any) { setMsg(`Couldn't save the cover: ${e.message}`); }
    setSaving(false);
  }
  async function download() {
    const c = document.createElement('canvas'); c.width = c.height = BOARD;
    await render(c, design, covers);
    c.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${ctx.title || 'cover'}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }, 'image/png');
  }

  const box = layer && !layer.hidden ? { left: `${layer.x / 10}%`, top: `${layer.y / 10}%`, width: `${layer.w / 10}%`, height: `${layer.h / 10}%`, transform: `rotate(${layer.rot}deg)` } : null;
  const bg = design.bg;
  const setBg = (ch: Partial<Design['bg']>) => commit({ ...design, bg: { ...bg, ...ch } });

  return (
    <div className="modal-back ce-back">
      <div className="card ce" role="dialog" aria-modal="true" aria-label="Cover designer">
        <div className="row wrap ce-top">
          <h2 className="grow">Cover designer</h2>
          <button className="small" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)">↶ Undo</button>
          <button className="small" onClick={redo} disabled={!future.length} title="Redo (Ctrl+Y)">↷ Redo</button>
          <button className="small" onClick={download}>Download</button>
          <button className="small" onClick={onClose}>Cancel</button>
          <button className="primary small" onClick={setAsCover} disabled={saving}>{saving ? <><Spinner />Saving…</> : 'Set as cover'}</button>
        </div>
        {msg && <p className="small log">{msg}</p>}
        <div className="ce-body">
          <div className="ce-left">
            <div className={`ce-stage${cropping ? ' cropping' : ''}`} ref={stage} onPointerDown={onStageDown}
              onDoubleClick={(e) => { const l = hit(toBoard(e)); if (l?.kind === 'image' && !cropping) startCrop(l); }}>
              <canvas ref={canvas} width={800} height={800} />
              {guides.v != null && <i className="ce-guide v" style={{ left: `${guides.v / 10}%` }} />}
              {guides.h != null && <i className="ce-guide h" style={{ top: `${guides.h / 10}%` }} />}
              {box && layer && (
                <div className={`ce-sel${layer.locked ? ' locked' : ''}${cropping ? ' crop' : ''}`} style={box}>
                  {cropping ? (['tl', 't', 'tr', 'l', 'r', 'bl', 'b', 'br'] as const).map((k) => <span key={k} className={`ce-c ${k}`} onPointerDown={(e) => cropDrag(e, k, cropping)} />)
                  : !layer.locked && <>
                    <span className="ce-h rot" title="Rotate" onPointerDown={(e) => drag(e, 'rotate', layer)} />
                    <span className="ce-h br" title="Resize" onPointerDown={(e) => drag(e, 'scale', layer)} />
                    <span className="ce-h r" title="Width" onPointerDown={(e) => drag(e, 'width', layer)} />
                    <span className="ce-h b" title="Height" onPointerDown={(e) => drag(e, 'height', layer)} />
                  </>}
                </div>
              )}
            </div>
            {design.layers.some((l) => l.kind === 'grid' || (l.kind === 'image' && l.slot != null)) && <label className="small ce-redraw"><input type="checkbox" checked={design.redraw} onChange={(e) => commit({ ...design, redraw: e.target.checked })} /> Redraw with the new songs' covers on Refresh</label>}
          </div>

          <div className="ce-panel">
            <div className="seg ce-tabs" role="tablist">
              {([['templates', 'Templates'], ['add', 'Add'], ['bg', 'Background'], ['edit', 'Selected'], ['layers', 'Layers']] as [Tab, string][]).map(([t, n]) => (
                <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{n}</button>
              ))}
            </div>

            {tab === 'templates' && (
              <div className="ce-templates">
                {TEMPLATES.map((t) => { const des = t.make(ctx); return (
                  <button key={t.name} className="ce-tpl" onClick={() => { commit(des); setSel(null); }}><TemplateThumb design={des} covers={covers} /><span className="small">{t.name}</span></button>
                ); })}
                <button className="ce-tpl" onClick={() => { commit(blankDesign()); setSel(null); }}><span className="ce-blank" /><span className="small">Blank</span></button>
              </div>
            )}

            {tab === 'add' && (
              <div className="stack tight">
                <div className="row wrap"><button className="small" onClick={() => add(newLayer.text(ctx.title))}>+ Text</button>
                  {SHAPES.map(([k, n]) => <button key={k} className="small" onClick={() => add(newLayer.shape(k, k === 'record' ? '#d9661f' : '#ffffff'))}>+ {n}</button>)}</div>
                <p className="subhead">Icons</p>
                <div className="ce-icons">{ICON_NAMES.map((n) => <button key={n} title={ICONS[n].label} aria-label={ICONS[n].label} onClick={() => add(newLayer.icon(n))}><IconThumb name={n} color="currentColor" /></button>)}</div>
                <p className="subhead">Emoji</p>
                <div className="ce-emoji">{EMOJI.map((c) => <button key={c} onClick={() => add(newLayer.emoji(c))}>{c}</button>)}</div>
                <label className="small row">Any emoji: <input className="grow" maxLength={8} placeholder="Paste one here" onKeyDown={(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (e.key === 'Enter' && v) { add(newLayer.emoji(v)); (e.target as HTMLInputElement).value = ''; } }} /></label>
                <p className="subhead">This playlist's covers</p>
                <div className="row wrap">
                  {([2, 3, 4] as const).map((n) => <button key={n} className="small" onClick={() => add(newLayer.grid(n))}>+ {n}×{n} grid</button>)}
                </div>
                <div className="ce-covers">{covers.slice(0, 16).map((u, i) => <button key={u} title={`Cover #${i + 1} (changes on Refresh)`} onClick={() => add(newLayer.image({ slot: i }))}><img src={u} alt="" /></button>)}
                  {!covers.length && <span className="small muted">No album covers found for these songs.</span>}</div>
                <p className="subhead">From your library</p>
                <input placeholder="Find an album or artist" value={libFind} onChange={(e) => setLibFind(e.target.value)} />
                <div className="ce-covers">{libAlbums.map((a) => <button key={a.id} title={`${a.name} · ${a.artist}`} onClick={() => add(newLayer.image({ src: a.imageUrl }))}><img src={a.imageUrl} alt="" /></button>)}</div>
                <p className="subhead">Your own picture</p>
                <label className="button-like small filepick">Upload a picture…<input type="file" accept="image/*" hidden onChange={async (e) => {
                  const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
                  const { src, ratio } = await photoToDataUrl(f); const w = ratio >= 1 ? 600 : 600 * ratio, h = ratio >= 1 ? 600 / ratio : 600;
                  add(newLayer.image({ src, w, h, x: (BOARD - w) / 2, y: (BOARD - h) / 2 }));
                }} /></label>
              </div>
            )}

            {tab === 'bg' && (
              <div className="stack tight">
                <div className="seg">{(['solid', 'gradient'] as const).map((k) => <button key={k} className={bg.kind === k ? 'on' : ''} onClick={() => setBg({ kind: k })}>{k === 'solid' ? 'Solid' : 'Gradient'}</button>)}</div>
                <div className="row wrap"><Color title={bg.kind === 'solid' ? 'Color' : 'From'} value={bg.c1} onChange={(c) => setBg({ c1: c })} />{bg.kind === 'gradient' && <Color title="To" value={bg.c2} onChange={(c) => setBg({ c2: c })} />}
                  <button className="small" onClick={() => setBg({ c1: ctx.c1, c2: ctx.c2 })}>Use vibe colors</button></div>
                {bg.kind === 'gradient' && <Num label="Direction" value={bg.angle} min={0} max={360} step={5} suffix="°" onChange={(v) => setBg({ angle: v })} />}
                <label className="small">Pattern <select value={bg.pattern} onChange={(e) => setBg({ pattern: e.target.value as Pattern })}>{PATTERNS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                {bg.pattern !== 'none' && <><Color title="Pattern color" value={bg.pc} onChange={(c) => setBg({ pc: c })} /><Num label="Pattern strength" value={bg.pa} min={0.02} max={1} step={0.02} onChange={(v) => setBg({ pa: v })} /></>}
                <p className="subhead">Picture</p>
                <div className="row wrap">
                  <label className="button-like small filepick">Upload…<input type="file" accept="image/*" hidden onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; addBackground({ src: (await photoToDataUrl(f)).src });
                  }} /></label>
                </div>
                {covers.length > 0 && <div className="ce-covers">{covers.slice(0, 16).map((u, i) => <button key={u} title={`Cover #${i + 1}`} onClick={() => addBackground({ slot: i })}><img src={u} alt="" /></button>)}</div>}
              </div>
            )}

            {tab === 'edit' && (!layer ? <p className="small muted">Tap something on the cover to select it, or add something new.</p> : (
              <div className="stack tight">
                <b className="small">{label(layer)}</b>
                {layer.kind === 'text' && <>
                  <textarea rows={2} value={layer.text} onChange={(e) => patch(layer.id, { text: e.target.value })} aria-label="Text" />
                  <div className="row wrap">
                    <select value={layer.font} onChange={(e) => patch(layer.id, { font: e.target.value as FontKey })} aria-label="Font">{(Object.keys(FONTS) as FontKey[]).map((f) => <option key={f} value={f}>{FONTS[f].label}</option>)}</select>
                    <select value={layer.weight} onChange={(e) => patch(layer.id, { weight: +e.target.value })} aria-label="Weight">{[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}</select>
                    <label className="small"><input type="checkbox" checked={layer.italic} onChange={(e) => patch(layer.id, { italic: e.target.checked })} /> Italic</label>
                    <label className="small"><input type="checkbox" checked={layer.upper} onChange={(e) => patch(layer.id, { upper: e.target.checked })} /> CAPS</label>
                  </div>
                  <div className="seg">{(['left', 'center', 'right'] as const).map((a) => <button key={a} className={layer.align === a ? 'on' : ''} onClick={() => patch(layer.id, { align: a })}>{a[0].toUpperCase() + a.slice(1)}</button>)}</div>
                  <Num label="Size" value={Math.round(layer.size)} min={12} max={400} onChange={(v) => patch(layer.id, { size: v })} />
                  <Num label="Letter spacing" value={layer.spacing} min={-10} max={40} onChange={(v) => patch(layer.id, { spacing: v })} />
                  <Num label="Curve" value={layer.curve} min={-1} max={1} step={0.05} onChange={(v) => patch(layer.id, { curve: Math.abs(v) < 0.04 ? 0 : v })} />
                  <div className="row wrap"><Color title="Color" value={layer.color} onChange={(c) => patch(layer.id, { color: c })} /><Color title="Outline" value={layer.outline} onChange={(c) => patch(layer.id, { outline: c })} />
                    <label className="small"><input type="checkbox" checked={layer.shadow} onChange={(e) => patch(layer.id, { shadow: e.target.checked })} /> Shadow</label></div>
                  <Num label="Outline width" value={layer.outlineW} min={0} max={30} onChange={(v) => patch(layer.id, { outlineW: v })} />
                </>}
                {layer.kind === 'shape' && <>
                  <select value={layer.shape} onChange={(e) => patch(layer.id, { shape: e.target.value as ShapeKind })} aria-label="Shape">{SHAPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                  <div className="row wrap"><Color title={layer.shape === 'record' ? 'Label' : 'Fill'} value={layer.fill} onChange={(c) => patch(layer.id, { fill: c })} /><Color title="Outline" value={layer.stroke} onChange={(c) => patch(layer.id, { stroke: c })} /></div>
                  <Num label="Outline width" value={layer.strokeW} min={0} max={60} onChange={(v) => patch(layer.id, { strokeW: v })} />
                  {layer.shape === 'rect' && <Num label="Rounded corners" value={layer.radius} min={0} max={500} onChange={(v) => patch(layer.id, { radius: v })} />}
                </>}
                {layer.kind === 'icon' && <>
                  <Color title="Color" value={layer.color} onChange={(c) => patch(layer.id, { color: c })} />
                  <Num label="Line thickness" value={layer.weight} min={0.5} max={4} step={0.1} onChange={(v) => patch(layer.id, { weight: v })} />
                  <div className="ce-icons">{ICON_NAMES.map((n) => <button key={n} className={layer.icon === n ? 'on' : ''} title={ICONS[n].label} aria-label={ICONS[n].label} onClick={() => patch(layer.id, { icon: n })}><IconThumb name={n} color="currentColor" /></button>)}</div>
                </>}
                {layer.kind === 'emoji' && <label className="small row">Emoji <input value={layer.char} maxLength={8} onChange={(e) => patch(layer.id, { char: e.target.value })} /></label>}
                {layer.kind === 'image' && <>
                  {cropping ? <div className="ce-cropbar stack tight">
                    <Num label="Zoom" value={Math.round((layer.crop?.z ?? 1) * 100) / 100} min={1} max={5} step={0.05} onChange={(v) => patch(layer.id, { crop: { cx: 0.5, cy: 0.5, ...layer.crop, z: v } })} />
                    <span className="small muted">Drag the picture to move it. Pull the edges to crop.</span>
                    <div className="row wrap"><button className="small" onClick={() => resetCrop(layer)}>Reset</button><button className="primary small" onClick={() => setCrop(null)}>Done</button></div>
                  </div> : <div className="row wrap"><button className="small" onClick={() => startCrop(layer)}>Crop</button>
                    {!isBackground(layer) && <button className="small" onClick={() => makeBackground(layer)}>Make background</button>}</div>}
                  {layer.slot != null && <label className="small">Which cover <select value={layer.slot} onChange={(e) => patch(layer.id, { slot: +e.target.value })}>{Array.from({ length: Math.max(1, Math.min(16, covers.length)) }, (_, i) => <option key={i} value={i}>#{i + 1}</option>)}</select></label>}
                  <label className="small"><input type="checkbox" checked={layer.round} onChange={(e) => patch(layer.id, { round: e.target.checked })} /> Circle</label>
                  {!layer.round && <Num label="Rounded corners" value={layer.radius} min={0} max={300} onChange={(v) => patch(layer.id, { radius: v })} />}
                  <Color title="Border" value={layer.border} onChange={(c) => patch(layer.id, { border: c })} />
                  <Num label="Border width" value={layer.borderW} min={0} max={60} onChange={(v) => patch(layer.id, { borderW: v })} />
                </>}
                {layer.kind === 'grid' && <>
                  <div className="seg">{([2, 3, 4] as const).map((n) => <button key={n} className={layer.n === n ? 'on' : ''} onClick={() => patch(layer.id, { n })}>{n}×{n}</button>)}</div>
                  <Num label="Gap" value={layer.gap} min={0} max={80} onChange={(v) => patch(layer.id, { gap: v })} />
                  <Num label="Rounded corners" value={layer.radius} min={0} max={120} onChange={(v) => patch(layer.id, { radius: v })} />
                  <Num label="Start at cover" value={layer.start + 1} min={1} max={Math.max(1, covers.length)} onChange={(v) => patch(layer.id, { start: v - 1 })} />
                </>}
                <Num label="See-through" value={Math.round((1 - layer.opacity) * 100)} min={0} max={95} suffix="%" onChange={(v) => patch(layer.id, { opacity: 1 - v / 100 })} />
                <Num label="Rotation" value={layer.rot} min={0} max={359} suffix="°" onChange={(v) => patch(layer.id, { rot: v })} />
                <div className="row wrap">
                  <button className="small" onClick={() => patch(layer.id, { x: (BOARD - layer.w) / 2, y: (BOARD - layer.h) / 2 })}>Center</button>
                  <button className="small" onClick={() => move(layer.id, 1)}>Forward</button>
                  <button className="small" onClick={() => move(layer.id, -1)}>Backward</button>
                  <button className="small" onClick={() => duplicate(layer)}>Duplicate</button>
                  <button className="small" onClick={() => patch(layer.id, { locked: !layer.locked })}>{layer.locked ? 'Unlock' : 'Lock'}</button>
                  <button className="small" onClick={() => remove(layer.id)}>Delete</button>
                </div>
              </div>
            ))}

            {tab === 'layers' && (
              <ul className="ce-layers">
                {[...design.layers].reverse().map((l) => (
                  <li key={l.id} className={l.id === sel ? 'on' : ''}>
                    <button className="bare grow" onClick={() => { setSel(l.id); setTab('edit'); }}>{label(l)}</button>
                    <button className="bare" title={l.hidden ? 'Show' : 'Hide'} aria-label={l.hidden ? 'Show' : 'Hide'} onClick={() => patch(l.id, { hidden: !l.hidden })}>{l.hidden ? '◌' : '●'}</button>
                    <button className="bare" title={l.locked ? 'Unlock' : 'Lock'} aria-label={l.locked ? 'Unlock' : 'Lock'} onClick={() => patch(l.id, { locked: !l.locked })}>{l.locked ? '🔒' : '🔓'}</button>
                    <button className="bare" aria-label="Move up" onClick={() => move(l.id, 1)}>↑</button>
                    <button className="bare" aria-label="Move down" onClick={() => move(l.id, -1)}>↓</button>
                    <button className="bare x" aria-label="Delete" onClick={() => remove(l.id)}>×</button>
                  </li>
                ))}
                {!design.layers.length && <li className="small muted">Nothing yet. Add text, shapes, icons or covers.</li>}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
