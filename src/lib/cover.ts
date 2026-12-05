// Cover art for playlists saved to Spotify: up to four album covers in a grid with the vibe name on a band,
// or a color gradient when there aren't enough covers. Needs the ugc-image-upload permission.
import type { Scored } from './vibes';
import { sp } from './spotify';

const SIZE = 640;
const load = (src: string) => new Promise<HTMLImageElement>((ok, bad) => {
  const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = bad; i.src = src;
});

/** Hue from mood (blue sad → orange happy), brightness from energy. */
export function vibeColors(energy = 0.5, valence = 0.5): [string, string] {
  const hue = 220 - valence * 190, sat = 45 + energy * 35, light = 26 + energy * 14;
  return [`hsl(${hue} ${sat}% ${light}%)`, `hsl(${(hue + 40) % 360} ${sat}% ${light + 9}%)`];
}

export async function makeCover(list: Scored[], title: string): Promise<string> {
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const avg = (k: 'energy' | 'valence') => list.reduce((a, s) => a + (s.f[k] ?? 0.5), 0) / Math.max(1, list.length);
  const [c1, c2] = vibeColors(avg('energy'), avg('valence'));
  const grad = g.createLinearGradient(0, 0, SIZE, SIZE); grad.addColorStop(0, c1); grad.addColorStop(1, c2);
  g.fillStyle = grad; g.fillRect(0, 0, SIZE, SIZE);
  // Four different albums' covers, if they load (Spotify's image server allows this).
  const urls = [...new Map(list.filter((s) => s.track.imageUrl).map((s) => [s.track.albumId, s.track.imageUrl!])).values()].slice(0, 4);
  if (urls.length === 4) {
    const imgs = await Promise.all(urls.map((u) => load(u).catch(() => null)));
    if (imgs.every(Boolean)) imgs.forEach((im, i) => g.drawImage(im!, (i % 2) * (SIZE / 2), Math.floor(i / 2) * (SIZE / 2), SIZE / 2, SIZE / 2));
  }
  // Title band.
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, SIZE - 150, SIZE, 150);
  g.fillStyle = '#fff'; g.textBaseline = 'middle';
  let fs = 56; const name = title.split(' · ')[0];
  do { g.font = `700 ${fs}px system-ui, sans-serif`; fs -= 4; } while (g.measureText(name).width > SIZE - 60 && fs > 24);
  g.fillText(name, 30, SIZE - 92);
  g.font = '500 26px system-ui, sans-serif'; g.globalAlpha = 0.8; g.fillText('ListSmith', 30, SIZE - 40); g.globalAlpha = 1;
  let q = 0.88, out = '';
  try {
    do { out = c.toDataURL('image/jpeg', q).split(',')[1]; q -= 0.1; } while (out.length > 250_000 && q > 0.3); // Spotify's limit is 256 KB
  } catch { // a cover image without CORS made the canvas unreadable: gradient only
    g.fillStyle = grad; g.fillRect(0, 0, SIZE, SIZE - 150); out = c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }
  return out;
}

export async function uploadCover(playlistId: string, list: Scored[], title: string) {
  const b64 = await makeCover(list, title);
  await sp(`/playlists/${playlistId}/images`, { method: 'PUT', body: b64, headers: { 'Content-Type': 'image/jpeg' } });
}
