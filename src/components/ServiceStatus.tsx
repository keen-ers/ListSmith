// Settings → Service status: one tap tests every outside service ListSmith uses, so when something
// breaks you can see which piece failed.
import { useState } from 'react';
import { sp, type Me } from '../lib/spotify';
import { musicbrainzTags, wikidataTags, discogsTags, hasDiscogs } from '../lib/genres';
import { audioFeatures } from '../lib/reccobeats';
import { findTrack, previewBytes } from '../lib/deezer';
import { getWeather, getZip, lastWeatherError } from '../lib/weather';
import { syncNow, onSyncStatus, type SyncStatus } from '../lib/sync';
import { Spinner } from './LogBox';

// Every test goes through the same functions the app itself uses (same URLs, queues and parsing),
// so a green light here means the real feature works, and a red one shows the app's own error.
type Result = { state: 'idle' | 'testing' | 'ok' | 'fail' | 'off'; ms?: number; note?: string };
type Service = { id: string; name: string; what: string; test: () => Promise<string | void> };

const Off = (why: string) => Object.assign(new Error(why), { off: true });
const ADELE = { id: '4dpARuHxo51G3z768sgnrY', name: 'Adele' }; // a well-known artist with plenty of tags
const reach = (e: any) => (e instanceof TypeError ? 'couldn’t reach it (offline, or blocked by an ad blocker?)' : e?.message || String(e));

const SERVICES: Service[] = [
  { id: 'spotify', name: 'Spotify', what: 'Login, your songs and artists, saving playlists', test: async () => {
    // A fresh /me through the app's Spotify client (the cached one wouldn't actually ask Spotify).
    const u = await sp<Me>('/me').catch((e) => { throw new Error(reach(e)); });
    return `Signed in as ${u.display_name}`;
  } },
  { id: 'recco', name: 'ReccoBeats', what: 'Audio data (energy, mood, tempo…)', test: async () => {
    // Two well-known songs (Mr. Brightside, Blinding Lights); either one having data means it works.
    const got = await audioFeatures(['3n3Ppam7vgaVa1iaRUc9Lp', '0VjIjW4GlUZAMYd2vXMi3b']).catch((e) => { throw new Error(reach(e)); });
    if (!got.size) throw new Error('answered, but with no data');
  } },
  { id: 'deezer', name: 'Deezer previews', what: '▷ previews, BPM and audio data for songs ReccoBeats lacks', test: async () => {
    const t = await findTrack({ isrc: 'USIR20400274', artist: 'The Killers', title: 'Mr. Brightside' }).catch(() => { throw new Error('couldn’t reach Deezer'); });
    if (!t?.id) throw new Error('answered, but didn’t find the test song');
    if (!t.preview) throw new Error('found the song, but no preview came back');
    // Load it the way the ▷ button does (an audio element)…
    const ok = await new Promise<boolean>((done) => {
      const au = new Audio(); au.preload = 'metadata';
      const end = (v: boolean) => { clearTimeout(timer); au.src = ''; done(v); };
      const timer = setTimeout(() => end(false), 10000);
      au.onloadedmetadata = () => end(true); au.onerror = () => end(false);
      au.src = t.preview;
    });
    if (!ok) throw new Error('found the song, but its preview didn’t play');
    // …and download it the way audio analysis does, for songs ReccoBeats lacks.
    if (!(await previewBytes(t))?.byteLength) throw new Error('previews play, but couldn’t be downloaded for audio analysis');
    return t.bpm ? `${t.bpm} BPM` : undefined;
  } },
  { id: 'wikidata', name: 'Wikidata', what: 'Genres and sub-genres, found by Spotify ID', test: async () => {
    const tags = await wikidataTags(ADELE).catch((e) => { throw new Error(reach(e)); });
    if (!tags.length) throw new Error('answered, but with no genres');
    return `${tags.length} genres for Adele`;
  } },
  { id: 'discogs', name: 'Discogs', what: 'Detailed styles (Red Dirt, Honky Tonk, Neo Soul…)', test: async () => {
    if (!hasDiscogs()) throw Off('No Discogs key set (see README)');
    const tags = await discogsTags(ADELE).catch((e) => { throw new Error(reach(e)); });
    if (!tags.length) throw new Error('answered, but with no styles');
    return `${tags.length} styles for Adele`;
  } },
  { id: 'mb', name: 'MusicBrainz', what: 'Backup genre tags', test: async () => {
    const tags = await musicbrainzTags(ADELE).catch((e) => { throw new Error(reach(e)); });
    if (!tags.length) throw new Error('answered, but with no genres');
    return `${tags.length} genres for Adele`;
  } },
  { id: 'sync', name: 'Google Drive sync', what: 'Keeps your library and settings on every device', test: async () => {
    await syncNow();
    let s: SyncStatus = { state: 'idle' }; onSyncStatus((x) => { s = x; })();
    if (s.state === 'off' || s.state === 'signin') throw Off(s.message ?? 'Not signed in to Google');
    if (s.state === 'tap') throw new Error('Google sign-in needs a tap (tap the sync button at the top)');
    if (s.state === 'error') throw new Error(s.message ?? 'failed');
    return 'Up to date';
  } },
  { id: 'weather', name: 'Weather', what: 'Weather-aware suggestions', test: async () => {
    if (!getZip()) throw Off('No zip code set (below)');
    const w = await getWeather(true);
    if (!w) throw new Error(lastWeatherError || 'no answer');
    return `${w.place}: ${w.tempF}°F`;
  } },
];

export default function ServiceStatus() {
  const [res, setRes] = useState<Record<string, Result>>({});
  const run = async (s: Service) => {
    setRes((r) => ({ ...r, [s.id]: { state: 'testing' } }));
    const t = performance.now();
    try {
      const note = await s.test();
      setRes((r) => ({ ...r, [s.id]: { state: 'ok', ms: Math.round(performance.now() - t), note: note || undefined } }));
    } catch (e: any) {
      setRes((r) => ({ ...r, [s.id]: { state: e.off ? 'off' : 'fail', note: e.message } }));
    }
  };
  const busy = Object.values(res).some((r) => r.state === 'testing');
  return (
    <section className="card stack">
      <div className="row">
        <h2 className="grow">Service status</h2>
        <button className="primary small" disabled={busy} onClick={() => SERVICES.forEach(run)}>{busy ? <><Spinner />Testing…</> : 'Test all'}</button>
      </div>
      <ul className="services">
        {SERVICES.map((s) => {
          const r = res[s.id] ?? { state: 'idle' };
          return (
            <li key={s.id}>
              <span className={`dot ${r.state}`} aria-hidden="true" />
              <div className="grow minw0">
                <b>{s.name}</b> <span className="muted small">{s.what}</span>
                <div className="small">
                  {r.state === 'idle' && <span className="muted">Not tested yet</span>}
                  {r.state === 'testing' && <span className="muted"><Spinner />Testing…</span>}
                  {r.state === 'ok' && <span className="ok">Working{r.ms != null ? ` · ${r.ms} ms` : ''}{r.note ? ` · ${r.note}` : ''}</span>}
                  {r.state === 'off' && <span className="muted">Off · {r.note}</span>}
                  {r.state === 'fail' && <span className="error">Not working · {r.note}</span>}
                </div>
              </div>
              <button className="ghost small" disabled={r.state === 'testing'} onClick={() => run(s)}>Test</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
