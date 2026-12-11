// Keeps saved playlists' name, description and cover in step with Spotify, and changes them from the app.
import { db, type SavedPlaylist } from './db';
import { replacePlaylistItems, sp } from './spotify';
import type { Settings } from './generate';
import { uploadCover } from './cover';
import type { Scored } from './vibes';

// Spotify sends descriptions HTML-escaped ("Rock &amp; Roll").
const unescape = (s: string) => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };

let lastCheck = 0;
/** Picks up renames, new descriptions and new covers made in Spotify. At most once every 2 minutes. */
export async function pullFromSpotify(lists: SavedPlaylist[], force = false) {
  if (!force && Date.now() - lastCheck < 120_000) return;
  lastCheck = Date.now();
  for (const p of lists) {
    try {
      const d = await sp<any>(`/playlists/${p.spotifyId}?fields=name,description,images(url)`, {}, true);
      const next = { name: d.name as string, description: unescape(d.description ?? ''), imageUrl: d.images?.[0]?.url as string | undefined };
      if (next.name !== p.name || next.description !== (p.description ?? '') || next.imageUrl !== p.imageUrl) await db.playlists.update(p.id, next);
    } catch { /* deleted on Spotify, offline or rate-limited: leave it as it is */ }
  }
}

/** Renames the playlist and sets its description, on Spotify and here. */
export async function saveDetails(p: SavedPlaylist, name: string, description: string) {
  name = name.trim() || p.name;
  description = description.replace(/\s*\n\s*/g, ' ').trim(); // Spotify descriptions are one line
  await sp(`/playlists/${p.spotifyId}`, { method: 'PUT', body: JSON.stringify({ name, description }) });
  await db.playlists.update(p.id, { name, description });
}

/** Spotify takes a little while to process a new cover, so look for it a few times. */
async function fetchCover(p: SavedPlaylist) {
  for (const wait of [1500, 3000, 6000]) {
    await new Promise((r) => setTimeout(r, wait));
    const imgs = await sp<any[]>(`/playlists/${p.spotifyId}/images`).catch(() => []);
    const url = imgs?.[0]?.url as string | undefined;
    if (url && url !== p.imageUrl) { await db.playlists.update(p.id, { imageUrl: url }); return; }
  }
}

/** Uploads a picture as the cover: cropped square, 640 px, JPEG under Spotify's 256 KB limit. */
export async function setCoverFromFile(p: SavedPlaylist, file: File) {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height), size = Math.min(640, side);
  const c = document.createElement('canvas'); c.width = c.height = size;
  c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  let q = 0.9, b64 = '';
  do { b64 = c.toDataURL('image/jpeg', q).split(',')[1]; q -= 0.1; } while (b64.length > 250_000 && q > 0.2);
  await sp(`/playlists/${p.spotifyId}/images`, { method: 'PUT', body: b64, headers: { 'Content-Type': 'image/jpeg' } });
  await fetchCover(p);
}

/** Makes the usual ListSmith cover (four album covers and the name) from the playlist's current songs. */
export async function remakeCover(p: SavedPlaylist) {
  const tracks = await db.tracks.bulkGet(p.trackIds);
  const feats = await db.features.bulkGet(p.trackIds);
  const list = tracks.flatMap((t, i) => (t ? [{ track: t, f: feats[i] ?? ({} as any), score: 1 } as Scored] : []));
  await uploadCover(p.spotifyId, list, p.name);
  await fetchCover(p);
}

/**
 * Puts new songs and settings into a saved playlist on Spotify. It keeps its link, followers and cover
 * (a cover from the designer set to redraw gets the new songs' album art). A description ListSmith wrote
 * is rewritten for the new vibe; one you wrote yourself is kept.
 */
export async function updateSavedPlaylist(p: SavedPlaylist, next: { name: string; vibe: string; trackIds: string[]; settings: Settings; pinned: string[]; sentence: string }) {
  if (!next.trackIds.length) throw new Error('There are no songs to put in it. Generate first.');
  await replacePlaylistItems(p.spotifyId, next.trackIds.map((id) => `spotify:track:${id}`));
  const ours = !p.description || p.description.startsWith('Made with ListSmith');
  const description = ours ? `Made with ListSmith · ${next.sentence}` : p.description!;
  const name = next.name.trim() || p.name;
  if (name !== p.name || description !== (p.description ?? '')) await saveDetails(p, name, description);
  await db.playlists.update(p.id, { vibe: next.vibe, trackIds: next.trackIds, settings: next.settings, pinned: next.pinned, refreshedAt: Date.now(), refreshError: undefined });
  if (p.design?.redraw) await import('../cover/save').then((m) => m.redrawAfterRefresh(p, next.trackIds)).catch(() => undefined);
}
