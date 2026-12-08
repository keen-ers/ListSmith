// Starting points for the cover designer. Each one is an ordinary design you can change freely.
import { BOARD, newLayer, type Design } from './design';

type Ctx = { title: string; c1: string; c2: string };
const d = (bg: Design['bg'], layers: Design['layers']): Design => ({ v: 1, redraw: true, bg, layers });

export const TEMPLATES: { name: string; make: (c: Ctx) => Design }[] = [
  { name: 'Vibe colors', make: ({ title, c1, c2 }) => d({ kind: 'gradient', c1, c2, angle: 135, pattern: 'none', pc: '#ffffff', pa: 0.1 }, [
    newLayer.text(title, { y: 600, h: 200, size: 120, font: 'grotesk', align: 'left', x: 70, w: 860 }),
    newLayer.text('LISTSMITH', { y: 800, h: 80, size: 40, font: 'mono', align: 'left', x: 74, w: 600, weight: 500, spacing: 6, color: '#ffffff', opacity: 0.75 }),
  ]) },
  { name: 'Cover grid', make: ({ title }) => d({ kind: 'solid', c1: '#111111', c2: '#111111', angle: 0, pattern: 'none', pc: '#ffffff', pa: 0.1 }, [
    newLayer.grid(2),
    { ...newLayer.shape('rect', '#000000'), x: 0, y: 770, w: BOARD, h: 230, opacity: 0.6 },
    newLayer.text(title, { x: 50, y: 800, w: 900, h: 170, size: 96, align: 'left' }),
  ]) },
  { name: 'Cassette label', make: ({ title }) => d({ kind: 'solid', c1: '#f3e6cc', c2: '#f3e6cc', angle: 0, pattern: 'none', pc: '#000000', pa: 0.1 }, [
    { ...newLayer.shape('rect', '#e9a23b'), x: 0, y: 690, w: BOARD, h: 60 }, { ...newLayer.shape('rect', '#d9661f'), x: 0, y: 750, w: BOARD, h: 60 }, { ...newLayer.shape('rect', '#8c3b1a'), x: 0, y: 810, w: BOARD, h: 60 },
    { ...newLayer.icon('cassette', '#3a2314'), x: 260, y: 90, w: 480, h: 480, weight: 1.4 },
    newLayer.text(title, { y: 560, h: 120, size: 84, font: 'fraunces', italic: true, weight: 800, color: '#3a2314' }),
  ]) },
  { name: 'Vinyl', make: ({ title, c1 }) => d({ kind: 'solid', c1: '#1b1b1b', c2: '#1b1b1b', angle: 0, pattern: 'grooves', pc: '#ffffff', pa: 0.05 }, [
    { ...newLayer.shape('record', c1), x: 120, y: 120, w: 760, h: 760 },
    newLayer.text(title, { x: 150, y: 120, w: 700, h: 140, size: 70, curve: 0.55, font: 'tight', upper: true, spacing: 4 }),
  ]) },
  { name: 'Sunset 70s', make: ({ title }) => d({ kind: 'gradient', c1: '#f6c453', c2: '#d9661f', angle: 90, pattern: 'sunburst', pc: '#ffffff', pa: 0.18 }, [
    { ...newLayer.shape('circle', '#8c3b1a'), x: 300, y: 260, w: 400, h: 400 },
    newLayer.text(title, { y: 700, h: 200, size: 130, font: 'fraunces', italic: true, weight: 900, color: '#fff3dc', outline: '#8c3b1a', outlineW: 10 }),
  ]) },
  { name: 'Coffee shop', make: ({ title }) => d({ kind: 'solid', c1: '#e9dcc4', c2: '#e9dcc4', angle: 0, pattern: 'dots', pc: '#6e4b28', pa: 0.08 }, [
    { ...newLayer.icon('coffee', '#6b4226'), x: 330, y: 150, w: 340, h: 340 },
    newLayer.text(title, { y: 540, h: 160, size: 104, font: 'fraunces', italic: true, weight: 700, color: '#2b1d14' }),
    { ...newLayer.shape('line', '#8a5a3b'), x: 330, y: 720, w: 340, h: 8 },
    newLayer.text('freshly brewed', { y: 750, h: 80, size: 44, font: 'marker', weight: 400, color: '#6b4226' }),
  ]) },
  { name: 'Big emoji', make: ({ title, c1, c2 }) => d({ kind: 'gradient', c1, c2, angle: 160, pattern: 'none', pc: '#ffffff', pa: 0.1 }, [
    { ...newLayer.emoji('🎧'), x: 250, y: 140, w: 500, h: 500 },
    newLayer.text(title, { y: 700, h: 160, size: 96 }),
  ]) },
  { name: 'Minimal', make: ({ title }) => d({ kind: 'solid', c1: '#f5f3ee', c2: '#f5f3ee', angle: 0, pattern: 'none', pc: '#000000', pa: 0.1 }, [
    newLayer.text(title, { x: 70, y: 70, w: 860, h: 300, size: 120, align: 'left', color: '#111', font: 'tight', weight: 800 }),
    { ...newLayer.shape('circle', '#d9661f'), x: 620, y: 620, w: 300, h: 300 },
  ]) },
];
