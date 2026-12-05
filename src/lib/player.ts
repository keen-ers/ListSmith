// Plays songs without saving a playlist, using Spotify's Web Playback SDK.
// The app becomes a Spotify device called "ListSmith" (Premium required), or it can
// send the queue to another device you have open, like your phone or the Spotify desktop app.
import { getAccessToken } from './auth';
import { createPlaylist, me, replacePlaylistItems, sp, spAll } from './spotify';

declare global {
  interface Window { Spotify?: any; onSpotifyWebPlaybackSDKReady?: () => void }
}

export type NowPlaying = {
  paused: boolean; trackId?: string; name?: string; artists?: string; imageUrl?: string;
  position: number; duration: number;
};
export type Device = { id: string; name: string; type: string; is_active: boolean };

let player: any = null;
let browserDeviceId: string | null = null;
let readyPromise: Promise<string> | null = null;
const listeners = new Set<(s: NowPlaying | null) => void>();
const errorListeners = new Set<(msg: string) => void>();

export const onState = (fn: (s: NowPlaying | null) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const onError = (fn: (msg: string) => void) => { errorListeners.add(fn); return () => { errorListeners.delete(fn); }; };
const emitError = (msg: string) => errorListeners.forEach((f) => f(msg));

/** Loads the SDK once and resolves with this browser's device id. */
export function startBrowserPlayer(): Promise<string> {
  readyPromise ??= new Promise<string>((resolve, reject) => {
    const init = () => {
      player = new window.Spotify.Player({
        name: 'ListSmith',
        getOAuthToken: (cb: (t: string) => void) => { getAccessToken().then(cb).catch(() => emitError('Spotify login expired. Log out and back in.')); },
        volume: 0.7,
      });
      player.addListener('ready', ({ device_id }: any) => { browserDeviceId = device_id; resolve(device_id); });
      player.addListener('not_ready', () => { browserDeviceId = null; });
      player.addListener('initialization_error', ({ message }: any) => { emitError(`This browser can't play Spotify: ${message}`); reject(new Error(message)); });
      player.addListener('authentication_error', () => { emitError('Spotify needs you to reconnect to allow playback.'); reject(new Error('auth')); });
      player.addListener('account_error', () => { emitError('Playing in the app needs Spotify Premium on the logged-in account.'); reject(new Error('premium')); });
      player.addListener('playback_error', ({ message }: any) => emitError(`Playback problem: ${message}`));
      player.addListener('player_state_changed', (st: any) => {
        if (!st) { listeners.forEach((f) => f(null)); return; }
        const t = st.track_window?.current_track;
        const s: NowPlaying = {
          paused: st.paused, trackId: t?.id, name: t?.name, artists: t?.artists?.map((a: any) => a.name).join(', '),
          imageUrl: t?.album?.images?.[0]?.url, position: st.position, duration: st.duration,
        };
        listeners.forEach((f) => f(s));
      });
      player.connect();
    };
    if (window.Spotify) { init(); return; }
    window.onSpotifyWebPlaybackSDKReady = init;
    const tag = document.createElement('script');
    tag.src = 'https://sdk.scdn.co/spotify-player.js';
    tag.async = true;
    tag.onerror = () => reject(new Error('Could not load the Spotify player.'));
    document.body.appendChild(tag);
  });
  return readyPromise;
}

export const BROWSER = 'browser';
/** Spotify's in-browser player doesn't run in phone browsers. Phones play through the Spotify app instead. */
export const browserPlaybackSupported = !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

export async function listDevices(): Promise<Device[]> {
  const r = await sp<{ devices: Device[] }>('/me/player/devices');
  return (r.devices ?? []).filter((d) => d.id !== browserDeviceId);
}

/** Plays these tracks in order, starting at `index`, on this browser or another device. */
// Speakers such as Echo or Cast devices can only take over playback of a real playlist, not a loose
// list of songs. So unsaved lists play through one private playlist, "ListSmith · Now playing",
// whose songs are replaced on each Play (one extra request, skipped when the list hasn't changed).
// It stays in your library: Spotify wouldn't play it once it was unfollowed.
const NOW_NAME = 'ListSmith · Now playing';
const nowKey = (user: string) => `listsmith.nowPlaying2.${user}`; // v2: v1's playlist was unfollowed and wouldn't play
const isNowName = (n: unknown) => String(n ?? '').toLowerCase().replace(/[^a-z]/g, '') === 'listsmithnowplaying';
const DAY = 86400_000;

/**
 * Each device used to remember its own "Now playing" playlist, so a phone, a computer and a
 * home-screen app could each make one. Once a day this looks in your library, keeps one (the same
 * one on every device: the lowest id) and removes the extras.
 */
async function sharedNowPlaying(user: string): Promise<string | undefined> {
  const mine = (await spAll<any>('/me/playlists?limit=50')).filter((p) => p?.owner?.id === user && isNowName(p.name));
  if (!mine.length) return undefined;
  const ids = mine.map((p) => p.id as string).sort();
  for (const extra of ids.slice(1)) await sp(`/playlists/${extra}/followers`, { method: 'DELETE' }).catch(() => undefined);
  return ids[0];
}

let inFlight: Promise<string | null> = Promise.resolve(null);
/** One at a time, so pressing Play twice quickly can't make two playlists. */
function nowPlayingContext(trackIds: string[]): Promise<string | null> {
  inFlight = inFlight.catch(() => null).then(() => nowPlayingContextOnce(trackIds));
  return inFlight;
}

async function nowPlayingContextOnce(trackIds: string[]): Promise<string | null> {
  try {
    const user = (await me()).id;
    const uris = trackIds.map((id) => `spotify:track:${id}`);
    const sig = String(uris.join(',').split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0));
    let saved: { id: string; sig: string; checked?: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem(nowKey(user)) || 'null'); } catch { /* none yet */ }
    let id = saved?.id;
    let checked = saved?.checked ?? 0;
    if (!id || Date.now() - checked > DAY) {
      const found = await sharedNowPlaying(user).catch(() => id);
      if (found !== id) { id = found; saved = null; } // another device's copy wins: refill it below
      checked = Date.now();
    }
    if (id && saved?.sig !== sig) {
      try { await replacePlaylistItems(id, uris); }
      catch (e: any) { if (e.status === 404 || e.status === 403) id = undefined; else throw e; } // deleted, make a new one
    }
    if (!id) {
      id = (await createPlaylist(NOW_NAME, 'What you last played from ListSmith. Replaced each time you press Play.', false, uris)).id;
    }
    try { localStorage.setItem(nowKey(user), JSON.stringify({ id, sig, checked })); } catch { /* storage blocked */ }
    return `spotify:playlist:${id}`;
  } catch {
    return null; // fall back to a plain list of songs
  }
}

/** contextId: a saved Spotify playlist with exactly these songs, played as itself. */
export async function playTracks(trackIds: string[], index = 0, device: string = BROWSER, contextId?: string) {
  if (device === BROWSER && !browserPlaybackSupported) {
    // On a phone: use the Spotify app (or another open device), preferring one that's already active.
    const devices = await listDevices();
    const pick = devices.find((d) => d.is_active) ?? devices.find((d) => d.type === 'Smartphone') ?? devices[0];
    if (!pick) throw new Error('Open the Spotify app on this phone (play and pause anything), then press Play again.');
    setDevice(pick.id);
    device = pick.id;
  }
  const deviceId = device === BROWSER ? await startBrowserPlayer() : device;
  if (device === BROWSER) await player?.activateElement?.(); // lets browsers that block autoplay start sound
  const playUris = () => sp(`/me/player/play?device_id=${deviceId}`, {
    method: 'PUT', body: JSON.stringify({ uris: trackIds.map((id) => `spotify:track:${id}`), offset: { position: index } }),
  });
  const context = contextId ? `spotify:playlist:${contextId}` : await nowPlayingContext(trackIds);
  if (!context) return playUris();
  try {
    await sp(`/me/player/play?device_id=${deviceId}`, { method: 'PUT', body: JSON.stringify({ context_uri: context, offset: { position: index } }) });
  } catch {
    return playUris(); // e.g. a just-made playlist Spotify hasn't caught up with yet
  }
  // Spotify can accept the request and still not start. If the wanted song isn't playing shortly after, use the plain list.
  await new Promise((r) => setTimeout(r, 1500));
  const st = await sp<any>('/me/player').catch(() => null);
  if (!st?.is_playing || st?.context?.uri !== context) await playUris();
}

/**
 * Adds the songs to the end of your Spotify queue, after whatever is playing now.
 * Spotify takes one song per request and needs something already playing (or paused) on a device.
 * Spotify has no way to take songs back out of the queue, so this only adds.
 */
export async function addToQueue(trackIds: string[], onProgress?: (done: number) => void): Promise<number> {
  const st = await sp<any>('/me/player').catch(() => null);
  const deviceId: string | undefined = st?.device?.id;
  if (!deviceId) throw new Error('Start playing something in Spotify first (pausing is fine), then add to queue.');
  let done = 0;
  for (const id of trackIds) {
    await sp(`/me/player/queue?uri=${encodeURIComponent(`spotify:track:${id}`)}&device_id=${deviceId}`, { method: 'POST' });
    done++;
    onProgress?.(done);
  }
  return done;
}

export async function togglePlay(device: string) {
  if (device === BROWSER && player) return player.togglePlay();
  const st = await sp<any>('/me/player');
  await sp(`/me/player/${st?.is_playing ? 'pause' : 'play'}?device_id=${device}`, { method: 'PUT' });
}
export async function next(device: string) {
  if (device === BROWSER && player) return player.nextTrack();
  await sp(`/me/player/next?device_id=${device}`, { method: 'POST' });
}
export async function previous(device: string) {
  if (device === BROWSER && player) return player.previousTrack();
  await sp(`/me/player/previous?device_id=${device}`, { method: 'POST' });
}
export const seek = (ms: number) => player?.seek(ms);
export const setVolume = (v: number) => player?.setVolume(v);

// Which device the app plays on. Remembered between visits.
let device: string = (() => { try { return localStorage.getItem('listsmith.device') || BROWSER; } catch { return BROWSER; } })();
const deviceListeners = new Set<(d: string) => void>();
export const getDevice = () => device;
export function setDevice(d: string) {
  device = d;
  try { localStorage.setItem('listsmith.device', d); } catch { /* storage blocked */ }
  deviceListeners.forEach((f) => f(d));
}
export const onDevice = (fn: (d: string) => void) => { deviceListeners.add(fn); return () => { deviceListeners.delete(fn); }; };

/** For other devices: read what's playing (the browser player reports this itself). */
export async function pollRemote(): Promise<NowPlaying | null> {
  const st = await sp<any>('/me/player').catch(() => null);
  const t = st?.item;
  if (!t) return null;
  return { paused: !st.is_playing, trackId: t.id, name: t.name, artists: t.artists?.map((a: any) => a.name).join(', '),
    imageUrl: t.album?.images?.[0]?.url, position: st.progress_ms ?? 0, duration: t.duration_ms ?? 0 };
}
