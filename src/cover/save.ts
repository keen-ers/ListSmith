// Saving designed covers to Spotify, and redrawing them with new songs after a Refresh.
import { db, type SavedPlaylist } from '../lib/db';
import { sp } from '../lib/spotify';
import { toSpotifyJpeg, type Design } from './design';

/** The playlist's album covers, one per album, in playlist order. */
export async function coversFor(trackIds: string[]) {
  const tracks = await db.tracks.bulkGet(trackIds);
  return [...new Map(tracks.filter((t) => t?.imageUrl).map((t) => [t!.albumId, t!.imageUrl!])).values()];
}

async function pickUpNewCover(p: SavedPlaylist) {
  for (const wait of [1500, 3000, 6000]) {
    await new Promise((r) => setTimeout(r, wait));
    const url = (await sp<any[]>(`/playlists/${p.spotifyId}/images`).catch(() => []))?.[0]?.url;
    if (url && url !== p.imageUrl) { await db.playlists.update(p.id, { imageUrl: url }); return; }
  }
}

/** Uploads the design as the playlist's cover and keeps the design so it can be edited later. */
export async function saveDesign(p: SavedPlaylist, design: Design, covers: string[]) {
  const b64 = await toSpotifyJpeg(design, covers);
  await sp(`/playlists/${p.spotifyId}/images`, { method: 'PUT', body: b64, headers: { 'Content-Type': 'image/jpeg' } });
  await db.playlists.update(p.id, { design: structuredClone(design) });
  pickUpNewCover(p);
}

/** After a Refresh: redraw a designed cover with the new songs' album covers, if the design asks for that. */
export async function redrawAfterRefresh(p: SavedPlaylist, trackIds: string[]) {
  if (!p.design?.redraw || !p.design.layers.some((l) => l.kind === 'grid' || (l.kind === 'image' && l.slot != null))) return;
  const b64 = await toSpotifyJpeg(p.design, await coversFor(trackIds));
  await sp(`/playlists/${p.spotifyId}/images`, { method: 'PUT', body: b64, headers: { 'Content-Type': 'image/jpeg' } });
  pickUpNewCover(p);
}
