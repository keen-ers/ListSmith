import { useEffect, useMemo, useState } from 'react';
import { db, type Album, type Artist, type Features } from '../lib/db';
import { describeVibe, LABELS, SCALE, seedStats, vibeFromSongs, type FeatureKey, type Vibe } from '../lib/vibes';
import { useLive } from '../lib/useLive';

const MIN_SONGS = 3; // fewer songs with audio data than this isn't enough to describe an album

/** Pick an album from your library, see what it sounds like, then use that as the vibe. */
export default function AlbumPicker({ artists, features, onUse, onClose }: {
  artists: Artist[]; features: Map<string, Features>;
  onUse: (vibe: Vibe, albumSongIds: string[], leaveOut: boolean, albumName: string) => void; onClose: () => void;
}) {
  const albums = useLive(() => db.albums.toArray(), [], [] as Album[]);
  const artistName = useMemo(() => new Map(artists.map((a) => [a.id, a.name])), [artists]);
  const [q, setQ] = useState('');
  const [album, setAlbum] = useState<Album | null>(null);
  const [songs, setSongs] = useState<{ ids: string[]; fs: Features[]; total: number } | null>(null);
  const [leaveOut, setLeaveOut] = useState(true);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return albums
      .filter((a) => a.name.toLowerCase().includes(s) || (artistName.get(a.artistId) ?? '').toLowerCase().includes(s))
      .sort((a, b) => (a.albumType === 'album' ? 0 : 1) - (b.albumType === 'album' ? 0 : 1) || b.releaseDate.localeCompare(a.releaseDate))
      .slice(0, 8);
  }, [q, albums, artistName]);

  // Every song on the album. Audio data is stored once per song, so other copies borrow it from the copy we keep.
  useEffect(() => {
    if (!album) { setSongs(null); return; }
    let live = true;
    (async () => {
      const onAlbum = await db.tracks.where('albumId').equals(album.id).toArray();
      const mains = new Map((await db.tracks.where('artistId').equals(album.artistId).filter((t) => t.isMain === 1).toArray()).map((t) => [t.dupeKey, t.id]));
      const fs: Features[] = [], ids: string[] = [];
      for (const t of onAlbum) {
        const keep = t.isMain ? t.id : mains.get(t.dupeKey) ?? t.id;
        const f = features.get(t.id) ?? features.get(keep);
        ids.push(keep);
        if (f) fs.push(f);
      }
      if (live) setSongs({ ids: [...new Set(ids)], fs, total: onAlbum.length });
    })();
    return () => { live = false; };
  }, [album, features]);

  const enough = !!songs && songs.fs.length >= MIN_SONGS;
  const vibe = album && enough ? vibeFromSongs(songs!.fs, `Like ${album.name}`, true) : null;
  const stats = enough ? seedStats(songs!.fs, true) : null;
  const rough = songs?.fs.some((f) => f.estimated || f.clip);

  return (
    <div className="seedbox stack tight">
      <div className="row wrap">
        <strong className="grow">Start from an album</strong>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      {!album && <input id="album-search" placeholder="Search your albums by name or artist" value={q} onChange={(e) => setQ(e.target.value)} />}
      {!album && results.length > 0 && (
        <ul className="results seedresults">
          {results.map((a) => (
            <li key={a.id}>
              <button className="bare row" onClick={() => { setAlbum(a); setQ(''); }}>
                {a.imageUrl && <img src={a.imageUrl} alt="" className="thumb" />}
                <span className="grow minw0">{a.name} <span className="muted small">{artistName.get(a.artistId)} · {a.releaseDate.slice(0, 4)}{a.albumType !== 'album' ? ` · ${a.albumType}` : ''}</span></span>
                <span className="small">Pick</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!album && q.trim().length >= 2 && results.length === 0 && <p className="muted small">No albums in your library match “{q}”.</p>}
      {album && (
        <div className="chips">
          <span className="chip saved on">
            <span className="bare">{album.name} · {artistName.get(album.artistId)}</span>
            <button className="bare x" aria-label="Pick a different album" onClick={() => setAlbum(null)}>×</button>
          </span>
        </div>
      )}
      {album && songs && !enough && <p className="muted small">Only {songs.fs.length} of its {songs.total} songs have audio data so far, which isn't enough to read the album. Try another one, or import or refresh this artist first.</p>}
      {vibe && stats && songs && (
        <div className="stack tight">
          <p className="describe"><span className="muted small">This album ({songs.fs.length} of {songs.total} songs measured):</span> {describeVibe(vibe).sentence}</p>
          <div className="seedstats">
            {(Object.keys(SCALE) as FeatureKey[]).filter((k) => stats[k]).map((k) => {
              const [lo, hi] = SCALE[k]; const s = stats[k];
              const p = (v: number) => ((v - lo) / (hi - lo)) * 100;
              return (
                <div key={k} className="seedstat small">
                  <span>{LABELS[k]}</span>
                  <span className="bar"><i style={{ left: `${p(s.lo)}%`, width: `${Math.max(1.5, p(s.hi) - p(s.lo))}%` }} /></span>
                  <span className="num muted">{k === 'tempo' ? Math.round(s.mean) : s.mean.toFixed(2)}</span>
                </div>
              );
            })}
          </div>
          {rough && <p className="muted small">Some songs are estimated, so this is approximate.</p>}
          <div className="row wrap small">
            <label><input type="checkbox" id="album-leave-out" checked={leaveOut} onChange={(e) => setLeaveOut(e.target.checked)} /> Leave this album's own songs out</label>
            <button className="primary" onClick={() => album && onUse(vibe, songs.ids, leaveOut, album.name)}>Use this vibe</button>
          </div>
        </div>
      )}
    </div>
  );
}
