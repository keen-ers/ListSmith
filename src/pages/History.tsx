import { useEffect, useState } from 'react';
import { db, deleteSynced, type SavedPlaylist } from '../lib/db';
import { sp } from '../lib/spotify';
import { refreshPlaylist } from '../lib/generate';
import { useLive } from '../lib/useLive';
import LogBox, { Spinner } from '../components/LogBox';
import Skeleton from '../components/Skeleton';
import { useStyle } from '../lib/theme';
import { vibeColors } from '../lib/cover';
import { nextRefresh, onAutoRefresh, SCHEDULE_LABELS, type Schedule } from '../lib/autorefresh';

export default function History() {
  const style = useStyle();
  const lists = useLive(() => db.playlists.orderBy('createdAt').reverse().toArray(), [], null as SavedPlaylist[] | null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});
  const say = (id: string, m: string) => setMsg((x) => ({ ...x, [id]: m }));
  const [auto, setAuto] = useState('');
  useEffect(() => { const off = onAutoRefresh(setAuto); return () => { off(); }; }, []);
  const setSchedule = (p: SavedPlaylist, v: Schedule | 'off') =>
    db.playlists.update(p.id, { schedule: v === 'off' ? undefined : v, refreshError: undefined });
  const when = (t: number) => new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

  async function refresh(p: SavedPlaylist) {
    setBusy(p.id);
    try {
      const n = await refreshPlaylist(p, (m) => say(p.id, m));
      say(p.id, `Refreshed with ${n} songs${p.pinned?.length ? ` (${p.pinned.length} pinned kept)` : ''}. Open it in Spotify to listen.`);
    } catch (e: any) { say(p.id, e.message); }
    setBusy(null);
  }

  const [confirm, setConfirm] = useState<string | null>(null);
  async function remove(p: SavedPlaylist, onSpotify: boolean) {
    setBusy(p.id);
    try {
      // Spotify has no real delete: removing it from your library (unfollowing) is what the Spotify app does too.
      if (onSpotify) await sp(`/playlists/${p.spotifyId}/followers`, { method: 'DELETE' });
      await deleteSynced('playlists', [p.id]);
      setConfirm(null);
    } catch (e: any) { say(p.id, `Couldn't remove it from Spotify: ${e.message}. It's still in your history.`); }
    setBusy(null);
  }

  if (!lists) return <section className="card stack"><h2>Saved playlists</h2><Skeleton rows={4} /></section>;
  return (
    <section className="card stack">
      <h2>Saved playlists</h2>
      {lists.length === 0 && <p className="muted">Playlists you save to Spotify show up here.</p>}
      {lists.some((p) => p.settings) && <p className="muted small">Refresh remixes a playlist with the same settings, keeping pinned songs. Auto-refresh runs when you open the app.</p>}
      {auto && <LogBox text={auto} busy className="small" />}
      <ul className={`results hist hist-${style}`}>
        {lists.map((p, i) => (
          <li key={p.id} className="stack tight">
            <div className="row wrap">
              {style === 'studio' && <i className="htile" aria-hidden="true" style={{ background: vibeColors(p.settings?.vibe?.ranges.energy?.ideal, p.settings?.vibe?.ranges.valence?.ideal)[1] }} />}
              {style === 'liner' && <span className="hno num" aria-hidden="true">{String(lists.length - i).padStart(2, '0')}</span>}
              {style === 'desk' && <i className={`led ${p.refreshError ? 'error' : p.schedule ? 'importing' : 'done'}`} aria-hidden="true" />}
              <span className="grow hname">{p.name} <span className="muted small">{p.vibe} · {p.trackIds.length} songs · {new Date(p.createdAt).toLocaleDateString()}
                {p.refreshedAt ? ` · refreshed ${new Date(p.refreshedAt).toLocaleDateString()}` : ''}</span></span>
              {p.settings && <button className="small" disabled={!!busy} onClick={() => refresh(p)}>{busy === p.id ? <><Spinner />Refreshing…</> : 'Refresh'}</button>}
              <a href={p.url} target="_blank" rel="noreferrer">Open in Spotify</a>
              <button className="small" disabled={!!busy} onClick={() => setConfirm(confirm === p.id ? null : p.id)} aria-label={`Delete ${p.name}`}>Delete</button>
            </div>
            {p.settings && (
              <div className="row wrap small">
                <label>Auto-refresh{' '}
                  <select value={p.schedule ?? 'off'} onChange={(e) => setSchedule(p, e.target.value as Schedule | 'off')} aria-label={`Auto-refresh ${p.name}`}>
                    {(Object.keys(SCHEDULE_LABELS) as (Schedule | 'off')[]).map((k) => <option key={k} value={k}>{SCHEDULE_LABELS[k]}</option>)}
                  </select>
                </label>
                {p.schedule && <span className="muted">Next: {nextRefresh(p)! <= Date.now() ? 'next time the app is open' : when(nextRefresh(p)!)}</span>}
                {p.refreshError && <span className="error">Last auto-refresh failed: {p.refreshError}</span>}
              </div>
            )}
            {confirm === p.id && (
              <div className="row wrap small">
                <span className="grow">Delete “{p.name}”?</span>
                <button className="small" disabled={!!busy} onClick={() => remove(p, false)}>From history only</button>
                <button className="small" disabled={!!busy} onClick={() => remove(p, true)}>From history and Spotify</button>
                <button className="small" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</button>
              </div>
            )}
            {msg[p.id] && <LogBox text={msg[p.id]} busy={busy === p.id} className="small" />}
          </li>
        ))}
      </ul>
    </section>
  );
}
