// Music-themed icons for the cover designer, drawn with canvas lines on a 24×24 grid.
// Each one is drawn in a single color, so any icon can be recolored.
type Draw = (g: CanvasRenderingContext2D) => void;
const circle = (g: CanvasRenderingContext2D, x: number, y: number, r: number, fill = false) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); fill ? g.fill() : g.stroke(); };
const line = (g: CanvasRenderingContext2D, ...pts: number[]) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.stroke(); };
const poly = (g: CanvasRenderingContext2D, fill: boolean, ...pts: number[]) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); fill ? g.fill() : g.stroke(); };
const rrect = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill = false) => { g.beginPath(); g.roundRect(x, y, w, h, r); fill ? g.fill() : g.stroke(); };
const arc = (g: CanvasRenderingContext2D, x: number, y: number, r: number, a0: number, a1: number) => { g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke(); };
const star = (g: CanvasRenderingContext2D, cx: number, cy: number, R: number, r: number, n: number, fill: boolean) => {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i * Math.PI) / n, rad = i % 2 ? r : R; g.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); }
  g.closePath(); fill ? g.fill() : g.stroke();
};
const PI = Math.PI;

export const ICONS: Record<string, { label: string; draw: Draw }> = {
  vinyl: { label: 'Record', draw: (g) => { circle(g, 12, 12, 10); arc(g, 12, 12, 7, -2.4, -1.2); arc(g, 12, 12, 7, 0.7, 1.9); circle(g, 12, 12, 3); circle(g, 12, 12, 0.8, true); } },
  cassette: { label: 'Cassette', draw: (g) => { rrect(g, 2, 5, 20, 14, 2); circle(g, 8, 11, 2); circle(g, 16, 11, 2); line(g, 10, 11, 14, 11); line(g, 6, 19, 8, 15.5, 16, 15.5, 18, 19); } },
  cd: { label: 'CD', draw: (g) => { circle(g, 12, 12, 10); circle(g, 12, 12, 2.5); arc(g, 12, 12, 6.5, -2.6, -1.6); arc(g, 12, 12, 6.5, 0.5, 1.5); } },
  headphones: { label: 'Headphones', draw: (g) => { arc(g, 12, 13, 8.5, PI, 2 * PI); rrect(g, 2.5, 13, 4.5, 7.5, 1.5, true); rrect(g, 17, 13, 4.5, 7.5, 1.5, true); } },
  note: { label: 'Note', draw: (g) => { line(g, 15, 17, 15, 3); g.beginPath(); g.moveTo(15, 3); g.quadraticCurveTo(21, 5, 19.5, 10); g.stroke(); circle(g, 12, 17, 3.2, true); } },
  notes: { label: 'Notes', draw: (g) => { line(g, 9, 18, 9, 6, 20, 3.5, 20, 15.5); line(g, 9, 9, 20, 6.5); circle(g, 6.5, 18, 2.6, true); circle(g, 17.5, 15.5, 2.6, true); } },
  mic: { label: 'Microphone', draw: (g) => { rrect(g, 9, 2.5, 6, 11, 3); arc(g, 12, 10, 6.5, 0, PI); line(g, 12, 16.5, 12, 21); line(g, 8, 21, 16, 21); } },
  guitar: { label: 'Guitar', draw: (g) => { circle(g, 8.5, 15.5, 5.5); circle(g, 8.5, 15.5, 1.5, true); line(g, 11.5, 12.5, 19, 5); rrect(g, 18, 2.5, 4, 4, 1, true); line(g, 5, 19, 12, 12); } },
  piano: { label: 'Keys', draw: (g) => { rrect(g, 2, 5, 20, 14, 1.5); for (const x of [6, 10, 14, 18]) line(g, x, 5, x, 19); for (const x of [5, 9, 13, 17]) g.fillRect(x - 0.2, 5, 2.4, 8); } },
  drum: { label: 'Drum', draw: (g) => { g.beginPath(); g.ellipse(12, 8, 9, 3.5, 0, 0, 2 * PI); g.stroke(); line(g, 3, 8, 3, 17); line(g, 21, 8, 21, 17); g.beginPath(); g.ellipse(12, 17, 9, 3.5, 0, 0, PI); g.stroke(); line(g, 3, 8, 8, 20); line(g, 21, 8, 16, 20); line(g, 6, 2, 11, 6); line(g, 18, 2, 13, 6); } },
  speaker: { label: 'Speaker', draw: (g) => { rrect(g, 5, 2, 14, 20, 2); circle(g, 12, 14.5, 4); circle(g, 12, 14.5, 1, true); circle(g, 12, 6.5, 2); } },
  radio: { label: 'Radio', draw: (g) => { rrect(g, 2, 8, 20, 13, 2); line(g, 6, 8, 17, 2.5); circle(g, 16, 14.5, 3.5); line(g, 5, 12, 10, 12); line(g, 5, 15, 10, 15); line(g, 5, 18, 10, 18); } },
  boombox: { label: 'Boombox', draw: (g) => { rrect(g, 1.5, 8, 21, 12, 2); circle(g, 6.5, 14.5, 3); circle(g, 17.5, 14.5, 3); rrect(g, 10, 10, 4, 3, 0.5); line(g, 5, 8, 7, 4, 17, 4, 19, 8); } },
  turntable: { label: 'Turntable', draw: (g) => { rrect(g, 2, 4, 20, 16, 2); circle(g, 10, 12, 5.5); circle(g, 10, 12, 1, true); line(g, 18.5, 6.5, 18.5, 13, 14.5, 15.5); } },
  wave: { label: 'Sound wave', draw: (g) => { const h = [4, 9, 14, 7, 16, 10, 5]; h.forEach((v, i) => line(g, 3 + i * 3, 12 - v / 2, 3 + i * 3, 12 + v / 2)); } },
  eq: { label: 'Equalizer', draw: (g) => { [8, 14, 6, 17, 11].forEach((v, i) => rrect(g, 3 + i * 3.8, 21 - v, 2.6, v, 0.8, true)); } },
  play: { label: 'Play', draw: (g) => { poly(g, true, 7, 4, 20, 12, 7, 20); } },
  pause: { label: 'Pause', draw: (g) => { rrect(g, 6, 4, 4, 16, 1, true); rrect(g, 14, 4, 4, 16, 1, true); } },
  heart: { label: 'Heart', draw: (g) => { g.beginPath(); g.moveTo(12, 21); g.bezierCurveTo(2, 14, 1, 8, 4.5, 5); g.bezierCurveTo(7.5, 2.5, 11, 4, 12, 7); g.bezierCurveTo(13, 4, 16.5, 2.5, 19.5, 5); g.bezierCurveTo(23, 8, 22, 14, 12, 21); g.fill(); } },
  star: { label: 'Star', draw: (g) => star(g, 12, 12.5, 10, 4.2, 5, true) },
  sparkle: { label: 'Sparkle', draw: (g) => { star(g, 10, 13, 8, 2, 4, true); star(g, 19, 5, 3.5, 1, 4, true); } },
  sun: { label: 'Sun', draw: (g) => { circle(g, 12, 12, 4.5, true); for (let i = 0; i < 8; i++) { const a = (i * PI) / 4; line(g, 12 + Math.cos(a) * 7, 12 + Math.sin(a) * 7, 12 + Math.cos(a) * 10, 12 + Math.sin(a) * 10); } } },
  moon: { label: 'Moon', draw: (g) => { g.beginPath(); g.arc(12, 12, 9, 0.6, 2 * PI - 0.6, false); g.arc(17, 9, 7, 2 * PI - 0.9, 1.3, true); g.closePath(); g.fill(); } },
  cloud: { label: 'Cloud', draw: (g) => { g.beginPath(); g.moveTo(6, 19); g.arc(6.5, 14.5, 4.5, PI / 2, 1.5 * PI); g.arc(12, 9, 6, PI, 1.85 * PI); g.arc(18, 14, 4.5, 1.4 * PI, PI / 2); g.closePath(); g.fill(); } },
  rain: { label: 'Rain', draw: (g) => { ICONS.cloud.draw(g); for (const x of [7, 12, 17]) line(g, x, 20.5, x - 1.5, 23.5); } },
  bolt: { label: 'Lightning', draw: (g) => poly(g, true, 13.5, 2, 4.5, 13.5, 11, 13.5, 9.5, 22, 19.5, 9.5, 13, 9.5) },
  flame: { label: 'Flame', draw: (g) => { g.beginPath(); g.moveTo(12, 22); g.bezierCurveTo(5, 21, 3.5, 14, 8, 9.5); g.bezierCurveTo(8, 12.5, 10, 13, 10, 13); g.bezierCurveTo(9, 8, 12, 4, 14.5, 2); g.bezierCurveTo(14, 7, 20.5, 10, 19, 16); g.bezierCurveTo(18.2, 19.5, 15.5, 22, 12, 22); g.fill(); } },
  coffee: { label: 'Coffee', draw: (g) => { g.beginPath(); g.moveTo(3.5, 9); g.lineTo(16.5, 9); g.lineTo(15.5, 18); g.quadraticCurveTo(15, 21, 12, 21); g.lineTo(8, 21); g.quadraticCurveTo(5, 21, 4.5, 18); g.closePath(); g.fill(); arc(g, 17, 13, 3, -PI / 2, PI / 2); for (const x of [7, 10, 13]) { g.beginPath(); g.moveTo(x, 6.5); g.quadraticCurveTo(x - 1.5, 4.5, x, 2.5); g.stroke(); } } },
  car: { label: 'Car', draw: (g) => { g.beginPath(); g.moveTo(2, 16); g.lineTo(2, 12.5); g.lineTo(5.5, 11.5); g.lineTo(8.5, 6.5); g.lineTo(16, 6.5); g.lineTo(19, 11.5); g.lineTo(22, 12.5); g.lineTo(22, 16); g.closePath(); g.stroke(); circle(g, 7, 17, 2.4, true); circle(g, 17, 17, 2.4, true); line(g, 6, 11.5, 18, 11.5); } },
  palm: { label: 'Palm tree', draw: (g) => { g.beginPath(); g.moveTo(12, 22); g.quadraticCurveTo(13.5, 15, 12, 8); g.stroke(); for (const [x, y] of [[4, 8], [20, 8], [6, 3], [18, 3]]) { g.beginPath(); g.moveTo(12, 8); g.quadraticCurveTo((12 + x) / 2, y - 3, x, y + 2); g.stroke(); } } },
  mountain: { label: 'Mountains', draw: (g) => { poly(g, true, 1, 20, 9, 6, 17, 20); poly(g, true, 10, 20, 16, 11, 23, 20); } },
  ocean: { label: 'Waves', draw: (g) => { for (const y of [8, 13, 18]) { g.beginPath(); g.moveTo(2, y); for (let x = 2; x < 22; x += 5) g.quadraticCurveTo(x + 1.25, y - 3, x + 2.5, y), g.quadraticCurveTo(x + 3.75, y + 3, x + 5, y); g.stroke(); } } },
  globe: { label: 'Globe', draw: (g) => { circle(g, 12, 12, 10); g.beginPath(); g.ellipse(12, 12, 4.5, 10, 0, 0, 2 * PI); g.stroke(); line(g, 2, 12, 22, 12); line(g, 4, 7, 20, 7); line(g, 4, 17, 20, 17); } },
  cross: { label: 'Cross', draw: (g) => { rrect(g, 10.25, 2, 3.5, 20, 0.5, true); rrect(g, 5, 7, 14, 3.5, 0.5, true); } },
  crown: { label: 'Crown', draw: (g) => poly(g, true, 3, 18, 3, 7, 8, 12, 12, 5, 16, 12, 21, 7, 21, 18) },
  dice: { label: 'Dice', draw: (g) => { rrect(g, 3, 3, 18, 18, 3); for (const [x, y] of [[8, 8], [16, 8], [12, 12], [8, 16], [16, 16]]) circle(g, x, y, 1.4, true); } },
  smile: { label: 'Smile', draw: (g) => { circle(g, 12, 12, 10); circle(g, 8.5, 9.5, 1.3, true); circle(g, 15.5, 9.5, 1.3, true); arc(g, 12, 12.5, 5, 0.3, PI - 0.3); } },
  peace: { label: 'Peace', draw: (g) => { circle(g, 12, 12, 10); line(g, 12, 2, 12, 22); line(g, 12, 12, 5, 19); line(g, 12, 12, 19, 19); } },
  bars: { label: 'Signal', draw: (g) => { [5, 9, 13, 17].forEach((h, i) => rrect(g, 3 + i * 5, 21 - h, 3, h, 0.8, true)); } },
};
export const ICON_NAMES = Object.keys(ICONS);

/** Draws an icon in a w×h box centered on 0,0. */
export function drawIcon(g: CanvasRenderingContext2D, name: string, w: number, h: number, color: string, weight = 2) {
  const icon = ICONS[name]; if (!icon) return;
  const s = Math.min(w, h) / 24;
  g.save();
  g.translate(-12 * s, -12 * s); g.scale(s, s);
  g.strokeStyle = g.fillStyle = color; g.lineWidth = weight; g.lineCap = 'round'; g.lineJoin = 'round';
  icon.draw(g);
  g.restore();
}
