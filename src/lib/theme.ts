// Look and feel, saved per device: a style (each with its own layout), light/dark mode and an accent color.
// index.html applies the saved choice before the page draws, so there's no flash of the wrong theme.
import { useEffect, useState } from 'react';

export type Mode = 'system' | 'light' | 'dark';
export const STYLES = {
  classic: { name: 'Classic', blurb: 'The original ListSmith look' },
  studio: { name: 'Studio', blurb: 'Dark and album-art forward' },
  liner: { name: 'Liner Notes', blurb: 'Editorial, like a record sleeve' },
  desk: { name: 'Mixing Desk', blurb: 'Dense, with faders and readouts' },
  retro: { name: 'Retro', blurb: 'Wood panels, tape decks and 70s color' },
  cafe: { name: 'Coffee Shop', blurb: 'Kraft paper, chalkboard and espresso' },
} as const;
export type Style = keyof typeof STYLES;
/** The four page layouts. Retro is built on the Mixing Desk layout and Coffee Shop on Liner Notes, each with its own look on top. */
export type Layout = 'classic' | 'studio' | 'liner' | 'desk';
export const LAYOUT: Record<Style, Layout> = { classic: 'classic', studio: 'studio', liner: 'liner', desk: 'desk', retro: 'desk', cafe: 'liner' };
// 'auto' is each style's own color: green for Classic, lime for Studio, vermilion for Liner Notes, amber for Mixing Desk.
export const ACCENTS = { auto: 'Style color', green: 'Green', blue: 'Blue', purple: 'Purple', orange: 'Orange', rose: 'Rose', slate: 'Slate' } as const;
export type Accent = keyof typeof ACCENTS;
export const AUTO_ACCENT: Record<Style, string> = { classic: '#2f6b4f', studio: '#b5e04a', liner: '#b83c17', desk: '#f0a020', retro: '#d9661f', cafe: '#8a5a3b' };
// Swatch shown in the picker, and the phone's status bar color.
export const SWATCH: Record<Exclude<Accent, 'auto'>, string> = { green: '#2f6b4f', blue: '#2a5d9f', purple: '#6a46a8', orange: '#b0521c', rose: '#a8355a', slate: '#3f4b57' };
const KEY = 'listsmith.theme';

export type Theme = { mode: Mode; accent: Accent; style: Style };
const DEFAULT: Theme = { mode: 'system', accent: 'auto', style: 'studio' };

export function getTheme(): Theme {
  try {
    const t = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || '{}') } as Theme;
    if (!(t.style in STYLES)) t.style = 'studio';
    if (!(t.accent in ACCENTS)) t.accent = 'auto';
    return t;
  } catch { return { ...DEFAULT }; }
}
export function applyTheme(t = getTheme()) {
  const el = document.documentElement;
  if (t.mode === 'system') delete el.dataset.theme; else el.dataset.theme = t.mode;
  el.dataset.accent = t.accent;
  el.dataset.style = LAYOUT[t.style]; // the layout's CSS
  el.dataset.skin = t.style; // the style's own look on top
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.accent === 'auto' ? AUTO_ACCENT[t.style] : SWATCH[t.accent]);
  window.dispatchEvent(new CustomEvent('listsmith-theme', { detail: t }));
}
export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* private mode */ }
  applyTheme(t);
}
/** The current layout (Retro uses Mixing Desk's, Coffee Shop uses Liner Notes'), updating when the style changes in Settings. */
export function useStyle(): Layout {
  const [s, setS] = useState<Layout>(() => LAYOUT[getTheme().style]);
  useEffect(() => {
    const on = (e: Event) => setS(LAYOUT[(e as CustomEvent<Theme>).detail.style]);
    window.addEventListener('listsmith-theme', on);
    return () => window.removeEventListener('listsmith-theme', on);
  }, []);
  return s;
}
