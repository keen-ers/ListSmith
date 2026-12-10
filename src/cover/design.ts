// The cover designer's data and drawing. A design is a background plus a stack of layers on a 1000×1000 board.
// It's saved with the playlist (and synced), so it can be edited later or redrawn with new songs on Refresh.
import { drawIcon } from './icons';

export const BOARD = 1000;
export type Pattern = 'none' | 'stripes' | 'dots' | 'sunburst' | 'grooves' | 'checker' | 'grid';
export type Background = { kind: 'solid' | 'gradient'; c1: string; c2: string; angle: number; pattern: Pattern; pc: string; pa: number };
export type ShapeKind = 'rect' | 'circle' | 'triangle' | 'star' | 'line' | 'record' | 'heart';
type Base = { id: string; x: number; y: number; w: number; h: number; rot: number; opacity: number; hidden?: boolean; locked?: boolean };
export type ShapeLayer = Base & { kind: 'shape'; shape: ShapeKind; fill: string; stroke: string; strokeW: number; radius: number };
export type IconLayer = Base & { kind: 'icon'; icon: string; color: string; weight: number };
export type EmojiLayer = Base & { kind: 'emoji'; char: string };
export type TextLayer = Base & { kind: 'text'; text: string; font: FontKey; size: number; weight: number; italic: boolean; color: string; align: 'left' | 'center' | 'right';
  outline: string; outlineW: number; shadow: boolean; curve: number; spacing: number; upper: boolean };
/** A picture: a fixed image (your photo or a chosen cover), or "slot" n = the playlist's nth album cover, filled in when drawn. */
export type ImageLayer = Base & { kind: 'image'; src?: string; slot?: number; radius: number; round: boolean; border: string; borderW: number; crop?: Crop };
/** Which part of the picture shows in the frame: z = zoom (1 = just covers the frame), cx/cy = the picture point at the frame's center (0–1). */
export type Crop = { z: number; cx: number; cy: number };
export type GridLayer = Base & { kind: 'grid'; n: 2 | 3 | 4; gap: number; radius: number; start: number };
export type Layer = ShapeLayer | IconLayer | EmojiLayer | TextLayer | ImageLayer | GridLayer;
export type Design = { v: 1; bg: Background; layers: Layer[]; redraw: boolean };

export const FONTS = {
  inter: { label: 'Inter', css: "'Inter Variable', Inter, system-ui, sans-serif" },
  tight: { label: 'Inter Tight', css: "'Inter Tight Variable', system-ui, sans-serif" },
  grotesk: { label: 'Space Grotesk', css: "'Space Grotesk Variable', system-ui, sans-serif" },
  fraunces: { label: 'Fraunces', css: "'Fraunces Variable', Georgia, serif" },
  mono: { label: 'JetBrains Mono', css: "'JetBrains Mono Variable', ui-monospace, monospace" },
  serif: { label: 'Georgia', css: 'Georgia, serif' },
  marker: { label: 'Handwritten', css: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive" },
} as const;
export type FontKey = keyof typeof FONTS;
const EMOJI_FONT = "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif";

export const uid = () => Math.random().toString(36).slice(2, 10);
const base = (x: number, y: number, w: number, h: number): Base => ({ id: uid(), x, y, w, h, rot: 0, opacity: 1 });
export const newLayer = {
  text: (text = 'Your title', o: Partial<TextLayer> = {}): TextLayer => ({ ...base(100, 420, 800, 160), kind: 'text', text, font: 'grotesk', size: 110, weight: 700, italic: false,
    color: '#ffffff', align: 'center', outline: '#000000', outlineW: 0, shadow: false, curve: 0, spacing: 0, upper: false, ...o }),
  shape: (shape: ShapeKind, fill = '#ffffff'): ShapeLayer => ({ ...base(350, 350, 300, shape === 'line' ? 24 : 300), kind: 'shape', shape, fill, stroke: '#000000', strokeW: 0, radius: 0 }),
  icon: (icon: string, color = '#ffffff'): IconLayer => ({ ...base(350, 350, 300, 300), kind: 'icon', icon, color, weight: 2 }),
  emoji: (char: string): EmojiLayer => ({ ...base(375, 375, 250, 250), kind: 'emoji', char }),
  image: (o: Partial<ImageLayer>): ImageLayer => ({ ...base(250, 250, 500, 500), kind: 'image', radius: 0, round: false, border: '#ffffff', borderW: 0, ...o }),
  grid: (n: 2 | 3 | 4 = 2): GridLayer => ({ ...base(0, 0, BOARD, BOARD), kind: 'grid', n, gap: 0, radius: 0, start: 0 }),
};
export const blankDesign = (): Design => ({ v: 1, redraw: true, layers: [],
  bg: { kind: 'gradient', c1: '#2a3a8f', c2: '#d9661f', angle: 135, pattern: 'none', pc: '#ffffff', pa: 0.15 } });

// ---------- images ----------
const cache = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImage(src: string) {
  if (!cache.has(src)) cache.set(src, new Promise((ok) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }));
  return cache.get(src)!;
}
/** Everything a design needs loaded before it can be drawn: pictures, fonts. */
export async function prepare(d: Design, covers: string[]) {
  const srcs = new Set<string>();
  for (const l of d.layers) {
    if (l.kind === 'image') { const s = imageSrc(l, covers); if (s) srcs.add(s); }
    if (l.kind === 'grid') covers.slice(l.start, l.start + l.n * l.n).forEach((s) => srcs.add(s));
  }
  const fonts = d.layers.filter((l): l is TextLayer => l.kind === 'text').map((l) => document.fonts?.load(`${l.italic ? 'italic ' : ''}${l.weight} 40px ${FONTS[l.font].css}`, l.text).catch(() => []));
  await Promise.all([...[...srcs].map(loadImage), ...fonts]);
}

// ---------- drawing ----------
function background(g: CanvasRenderingContext2D, b: Background) {
  if (b.kind === 'solid') g.fillStyle = b.c1;
  else {
    const a = (b.angle * Math.PI) / 180, r = BOARD / 2, dx = Math.cos(a) * r, dy = Math.sin(a) * r;
    const grad = g.createLinearGradient(r - dx, r - dy, r + dx, r + dy); grad.addColorStop(0, b.c1); grad.addColorStop(1, b.c2); g.fillStyle = grad;
  }
  g.fillRect(0, 0, BOARD, BOARD);
  if (b.pattern === 'none') return;
  g.save(); g.globalAlpha = b.pa; g.fillStyle = g.strokeStyle = b.pc;
  const c = BOARD / 2;
  switch (b.pattern) {
    case 'stripes': g.translate(c, c); g.rotate(-Math.PI / 4); for (let x = -BOARD; x < BOARD; x += 80) g.fillRect(x, -BOARD, 40, BOARD * 2); break;
    case 'dots': for (let y = 25; y < BOARD; y += 50) for (let x = (y / 50) % 2 ? 50 : 25; x < BOARD; x += 50) { g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill(); } break;
    case 'sunburst': for (let i = 0; i < 24; i += 2) { const a0 = (i * Math.PI) / 12, a1 = ((i + 1) * Math.PI) / 12; g.beginPath(); g.moveTo(c, c); g.arc(c, c, BOARD, a0, a1); g.closePath(); g.fill(); } break;
    case 'grooves': g.lineWidth = 3; for (let r = 30; r < BOARD * 0.75; r += 18) { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); } break;
    case 'checker': for (let y = 0; y < BOARD; y += 100) for (let x = (y / 100) % 2 ? 100 : 0; x < BOARD; x += 200) g.fillRect(x, y, 100, 100); break;
    case 'grid': g.lineWidth = 3; for (let p = 0; p <= BOARD; p += 100) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, BOARD); g.moveTo(0, p); g.lineTo(BOARD, p); g.stroke(); } break;
  }
  g.restore();
}

function shapePath(g: CanvasRenderingContext2D, l: ShapeLayer) {
  const { w, h } = l, x = -w / 2, y = -h / 2;
  g.beginPath();
  switch (l.shape) {
    case 'rect': case 'line': g.roundRect(x, y, w, h, l.shape === 'line' ? h / 2 : Math.min(l.radius, w / 2, h / 2)); break;
    case 'circle': case 'record': g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'triangle': g.moveTo(0, y); g.lineTo(w / 2, h / 2); g.lineTo(x, h / 2); g.closePath(); break;
    case 'star': for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, k = i % 2 ? 0.42 : 1; g.lineTo((Math.cos(a) * w * k) / 2, (Math.sin(a) * h * k) / 2); } g.closePath(); break;
    case 'heart': g.moveTo(0, h / 2); g.bezierCurveTo(-w * 0.55, h * 0.12, -w * 0.5, -h * 0.45, -w * 0.25, -h * 0.45); g.bezierCurveTo(-w * 0.08, -h * 0.45, 0, -h * 0.3, 0, -h * 0.22);
      g.bezierCurveTo(0, -h * 0.3, w * 0.08, -h * 0.45, w * 0.25, -h * 0.45); g.bezierCurveTo(w * 0.5, -h * 0.45, w * 0.55, h * 0.12, 0, h / 2); g.closePath(); break;
  }
}
function drawShape(g: CanvasRenderingContext2D, l: ShapeLayer) {
  shapePath(g, l);
  g.fillStyle = l.fill; g.fill();
  if (l.shape === 'record') { // grooves and a label in the fill color's opposite
    g.fillStyle = '#111'; g.fill();
    g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = Math.max(1, l.w / 200);
    for (let r = 0.48; r > 0.2; r -= 0.03) { g.beginPath(); g.ellipse(0, 0, (l.w * r), (l.h * r), 0, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.ellipse(0, 0, l.w * 0.17, l.h * 0.17, 0, 0, Math.PI * 2); g.fillStyle = l.fill; g.fill();
    g.beginPath(); g.ellipse(0, 0, l.w * 0.018, l.h * 0.018, 0, 0, Math.PI * 2); g.fillStyle = '#111'; g.fill();
  }
  if (l.strokeW > 0) { shapePath(g, l); g.strokeStyle = l.stroke; g.lineWidth = l.strokeW; g.stroke(); }
}

/** Where the picture sits in a w×h frame: s = scale, sx/sy/sw/sh = the part of the picture that shows. */
export function cropRect(iw: number, ih: number, w: number, h: number, crop?: Crop) {
  const s = Math.max(w / iw, h / ih) * Math.max(1, crop?.z ?? 1), sw = w / s, sh = h / s;
  const sx = Math.min(iw - sw, Math.max(0, (crop?.cx ?? 0.5) * iw - sw / 2)), sy = Math.min(ih - sh, Math.max(0, (crop?.cy ?? 0.5) * ih - sh / 2));
  return { s, sx, sy, sw, sh };
}
export const imageSrc = (l: ImageLayer, covers: string[]) => (l.slot != null ? covers[l.slot % Math.max(1, covers.length)] : l.src);
function fitCover(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height), sw = w / s, sh = h / s;
  g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
async function drawImageLayer(g: CanvasRenderingContext2D, l: ImageLayer, covers: string[], ghost = false) {
  const src = imageSrc(l, covers);
  const img = src ? await loadImage(src) : null;
  const { w, h } = l, x = -w / 2, y = -h / 2;
  const c = img && cropRect(img.width, img.height, w, h, l.crop);
  if (img && c && ghost) { // while cropping: the hidden parts, faded
    g.save(); g.globalAlpha *= 0.35; g.drawImage(img, x - c.sx * c.s, y - c.sy * c.s, img.width * c.s, img.height * c.s); g.restore();
  }
  g.save(); g.beginPath();
  if (l.round) g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); else g.roundRect(x, y, w, h, Math.min(l.radius, w / 2, h / 2));
  g.clip();
  if (img && c) g.drawImage(img, c.sx, c.sy, c.sw, c.sh, x, y, w, h); else { g.fillStyle = 'rgba(128,128,128,.35)'; g.fillRect(x, y, w, h); }
  g.restore();
  if (l.borderW > 0) { g.beginPath(); if (l.round) g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); else g.roundRect(x, y, w, h, Math.min(l.radius, w / 2, h / 2)); g.strokeStyle = l.border; g.lineWidth = l.borderW; g.stroke(); }
}
async function drawGrid(g: CanvasRenderingContext2D, l: GridLayer, covers: string[]) {
  const n = l.n, cell = (Math.min(l.w, l.h) - l.gap * (n - 1)) / n, cw = (l.w - l.gap * (n - 1)) / n, ch = (l.h - l.gap * (n - 1)) / n;
  void cell;
  for (let i = 0; i < n * n; i++) {
    const src = covers.length ? covers[(l.start + i) % covers.length] : undefined;
    const img = src ? await loadImage(src) : null;
    const x = -l.w / 2 + (i % n) * (cw + l.gap), y = -l.h / 2 + Math.floor(i / n) * (ch + l.gap);
    g.save(); g.beginPath(); g.roundRect(x, y, cw, ch, l.radius); g.clip();
    if (img) fitCover(g, img, x, y, cw, ch); else { g.fillStyle = `rgba(128,128,128,${0.25 + (i % 2) * 0.15})`; g.fillRect(x, y, cw, ch); }
    g.restore();
  }
}

export function fontOf(l: TextLayer, size = l.size) { return `${l.italic ? 'italic ' : ''}${l.weight} ${size}px ${FONTS[l.font].css}`; }
function drawText(g: CanvasRenderingContext2D, l: TextLayer) {
  const text = l.upper ? l.text.toUpperCase() : l.text;
  g.font = fontOf(l); g.textBaseline = 'middle'; g.fillStyle = l.color;
  try { (g as any).letterSpacing = `${l.spacing}px`; } catch { /* older browsers */ }
  if (l.shadow) { g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = l.size * 0.15; g.shadowOffsetY = l.size * 0.06; }
  const paint = (s: string, x: number, y: number) => {
    if (l.outlineW > 0) { g.save(); g.shadowColor = 'transparent'; g.strokeStyle = l.outline; g.lineWidth = l.outlineW * 2; g.lineJoin = 'round'; g.strokeText(s, x, y); g.restore(); }
    g.fillText(s, x, y);
  };
  if (l.curve && !text.includes('\n')) { // along an arc: positive bends up like a smile's top, negative like a smile
    const total = g.measureText(text).width, angle = Math.max(0.05, Math.abs(l.curve)) * Math.PI, r = total / angle, dir = Math.sign(l.curve);
    g.save(); g.translate(0, dir * r); g.textAlign = 'center';
    let a = -angle / 2;
    for (const ch of text) {
      const cw = g.measureText(ch).width + l.spacing; const mid = a + cw / 2 / r;
      g.save(); g.rotate(dir * mid); g.translate(0, -dir * r); paint(ch, 0, 0); g.restore();
      a += cw / r;
    }
    g.restore(); return;
  }
  const lines = text.split('\n'), lh = l.size * 1.12, x = l.align === 'left' ? -l.w / 2 : l.align === 'right' ? l.w / 2 : 0;
  g.textAlign = l.align;
  lines.forEach((s, i) => paint(s, x, (i - (lines.length - 1) / 2) * lh));
}

/** Draws the design on a canvas of any size. covers = the playlist's album covers, used by grids and cover slots. */
export async function render(canvas: HTMLCanvasElement, d: Design, covers: string[], opts: { skip?: string; cropping?: string } = {}) {
  await prepare(d, covers);
  const g = canvas.getContext('2d')!;
  const s = canvas.width / BOARD;
  g.setTransform(s, 0, 0, s, 0, 0);
  g.clearRect(0, 0, BOARD, BOARD);
  background(g, d.bg);
  for (const l of d.layers) {
    if (l.hidden || l.id === opts.skip) continue;
    g.save();
    g.translate(l.x + l.w / 2, l.y + l.h / 2); g.rotate((l.rot * Math.PI) / 180); g.globalAlpha = l.opacity;
    if (l.kind === 'shape') drawShape(g, l);
    else if (l.kind === 'icon') drawIcon(g, l.icon, l.w, l.h, l.color, l.weight);
    else if (l.kind === 'emoji') { g.font = `${Math.min(l.w, l.h) * 0.86}px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(l.char, 0, Math.min(l.w, l.h) * 0.04); }
    else if (l.kind === 'text') drawText(g, l);
    else if (l.kind === 'image') await drawImageLayer(g, l, covers, l.id === opts.cropping);
    else if (l.kind === 'grid') await drawGrid(g, l, covers);
    g.restore();
  }
}

/** The design as a JPEG (base64) under Spotify's 256 KB limit. */
export async function toSpotifyJpeg(d: Design, covers: string[]) {
  const c = document.createElement('canvas'); c.width = c.height = 640;
  await render(c, d, covers);
  let q = 0.9, out = '';
  do { out = c.toDataURL('image/jpeg', q).split(',')[1]; q -= 0.08; } while (out.length > 250_000 && q > 0.2);
  return out;
}
