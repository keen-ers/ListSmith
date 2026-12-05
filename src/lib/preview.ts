// The ▷ button: plays a song's 30-second preview right in the page (no Spotify needed).
import type { Track } from './db';
import { findTrack } from './deezer';

let audio: HTMLAudioElement | null = null;
let current: string | null = null;
let unlocked = false;
// An empty sound played during the tap, so phones still allow playback after the lookup finishes.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
const subs = new Set<(id: string | null, state: 'loading' | 'playing' | 'idle' | 'error') => void>();
const emit = (s: 'loading' | 'playing' | 'idle' | 'error') => subs.forEach((f) => f(current, s));
export const onPreview = (fn: (id: string | null, s: 'loading' | 'playing' | 'idle' | 'error') => void) => { subs.add(fn); return () => { subs.delete(fn); }; };

export function stopPreview() { audio?.pause(); current = null; emit('idle'); }

export async function togglePreview(t: Track) {
  if (current === t.id) { stopPreview(); return; }
  audio ??= new Audio();
  audio.pause();
  if (!unlocked) { unlocked = true; audio.onerror = null; audio.src = SILENCE; audio.play().catch(() => undefined); }
  current = t.id;
  emit('loading');
  const fail = () => { if (current === t.id) { current = null; emit('error'); } };
  // Looked up fresh each time because Deezer's preview links expire.
  const found = await findTrack({ isrc: t.isrc, artist: t.artistNames.split(', ')[0] ?? '', title: t.name, ms: t.durationMs || 0 }).catch(() => null);
  if (current !== t.id) return; // another song was picked meanwhile
  if (!found?.preview) { fail(); return; }
  audio.src = found.preview;
  audio.volume = 0.8;
  audio.onplaying = () => current === t.id && emit('playing');
  audio.onended = () => { if (current === t.id) { current = null; emit('idle'); } };
  audio.onerror = fail;
  audio.play().catch(fail);
}
