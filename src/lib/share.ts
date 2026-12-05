// Share a vibe: a link (or QR code) that opens ListSmith with your vibe already set, so a friend
// can build the same feel from their own library. Only the recipe travels, never songs or your library.
// The recipe sits in the link's #hash, so it never reaches a server.
import type { HolidayMode } from './filters';
import type { Settings } from './generate';
import type { Flow, Vibe } from './vibes';

export type SharedVibe = {
  vibe: Vibe;
  from?: string; // the sharer's first name, shown to the friend
  crates?: string[]; // genre crates; a friend only gets the ones they also have
  length?: number; byTime?: boolean;
  flow?: Flow | null; years?: [number, number] | null;
  explicit?: boolean; holiday?: HolidayMode; perArtist?: number; hits?: number;
};

const PENDING = 'listsmith.pendingShare'; // kept on this device only (see LOCAL_ONLY in sync.ts)
const r2 = (x: number) => Math.round(x * 100) / 100;

const toB64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

/** What gets shared from the Vibe Builder's current settings. */
export function fromSettings(s: Settings, vibeName: string, sentence: string, from: string | undefined, withOptions: boolean): SharedVibe {
  const ranges = Object.fromEntries(Object.entries(s.vibe.ranges).map(([k, r]) =>
    [k, { min: r2(r!.min), max: r2(r!.max), ideal: r2(r!.ideal), ...(r!.weight != null ? { weight: r2(r!.weight) } : {}) }]));
  const out: SharedVibe = { vibe: { name: vibeName, description: sentence, ranges }, from: from?.split(' ')[0] || undefined };
  if (!withOptions) return out;
  return {
    ...out,
    crates: s.crates.length ? s.crates : undefined,
    length: s.length, byTime: s.byTime,
    flow: s.flowOn ? s.flow : null, years: s.years ?? null,
    explicit: s.allowExplicit, holiday: s.holiday,
    perArtist: s.perArtist < 999 ? s.perArtist : undefined, hits: s.hits || undefined,
  };
}

export function shareLink(v: SharedVibe): string {
  const clean = JSON.parse(JSON.stringify(v)); // drops undefined
  return `${location.origin}/#vibe=${toB64(JSON.stringify(clean))}`;
}

export function parseShared(code: string): SharedVibe | null {
  try {
    const v = JSON.parse(fromB64(code));
    if (!v?.vibe || typeof v.vibe.name !== 'string' || typeof v.vibe.ranges !== 'object') return null;
    // Only known features with numbers between their limits.
    const ranges: Vibe['ranges'] = {};
    for (const [k, r] of Object.entries<any>(v.vibe.ranges)) {
      if (!['energy', 'valence', 'tempo', 'danceability', 'acousticness', 'instrumentalness', 'speechiness'].includes(k)) continue;
      if (![r?.min, r?.max, r?.ideal].every((n) => typeof n === 'number' && isFinite(n))) continue;
      (ranges as any)[k] = { min: r.min, max: r.max, ideal: r.ideal, ...(typeof r.weight === 'number' ? { weight: r.weight } : {}) };
    }
    if (!Object.keys(ranges).length) return null;
    return { ...v, vibe: { name: String(v.vibe.name).slice(0, 80), description: String(v.vibe.description ?? '').slice(0, 300), ranges },
      from: typeof v.from === 'string' ? v.from.slice(0, 40) : undefined };
  } catch { return null; }
}

/** Called once at startup: a shared link's recipe is set aside, so it survives the Google and Spotify sign-ins. */
export function captureSharedLink() {
  const m = location.hash.match(/^#vibe=([\w-]+)/);
  if (!m) return;
  if (parseShared(m[1])) try { localStorage.setItem(PENDING, m[1]); } catch { /* blocked */ }
  history.replaceState(null, '', location.pathname + location.search);
}

export function pendingShare(): SharedVibe | null {
  try { const c = localStorage.getItem(PENDING); return c ? parseShared(c) : null; } catch { return null; }
}
export function clearPendingShare() { try { localStorage.removeItem(PENDING); } catch { /* blocked */ } }
