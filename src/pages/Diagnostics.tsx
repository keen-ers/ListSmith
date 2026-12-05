import { useEffect, useState } from 'react';
import { db } from '../lib/db';
import { appChoice, builtInClientId, clientId, logout, resetAppChoice } from '../lib/auth';
import { me, type Me } from '../lib/spotify';
import { deleteCloudData, resetSyncCursor, syncNow } from '../lib/sync';
import { googleEmail, googleSignIn, googleSignOut, isGoogleSignedIn } from '../lib/google';
import { ACCENTS, AUTO_ACCENT, getTheme, setTheme, STYLES, SWATCH, type Accent, type Mode, type Style } from '../lib/theme';
import LogBox from '../components/LogBox';
import NeverPlay from '../components/NeverPlay';
import ServiceStatus from '../components/ServiceStatus';
import LanguagePicker from '../components/LanguagePicker';
import { KEYS, usePersisted } from '../lib/persist';
import { forgetRhythm, RHYTHM_ON } from '../lib/rhythm';
import CloudflareAI from '../components/CloudflareAI';
import { getWeather, getZip, lastWeatherError, setZip, type Weather } from '../lib/weather';


export default function Settings() {
  const [user, setUser] = useState<Me | null>(null);
  useEffect(() => { me().then(setUser).catch(() => undefined); }, []);
  const [theme, setThemeState] = useState(getTheme());
  const [rhythm, setRhythm] = usePersisted<boolean>(RHYTHM_ON, true);
  const pickTheme = (t: Partial<typeof theme>) => { const n = { ...theme, ...t }; setThemeState(n); setTheme(n); };
  const [langs, setLangs] = usePersisted<string[]>(KEYS.languages, []);
  const [zip, setZipState] = useState(getZip());
  const [wx, setWx] = useState<Weather | null | 'checking' | 'bad'>(null);
  useEffect(() => { if (getZip()) getWeather().then(setWx); }, []);
  async function saveZip() {
    const z = zip.trim();
    if (z && !/^\d{5}$/.test(z)) { setWx('bad'); return; }
    setZip(z); if (!z) { setWx(null); return; }
    setWx('checking'); const w = await getWeather(true); setWx(w ?? 'bad');
  }
  const [gErr, setGErr] = useState('');
  const [delState, setDelState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [delMsg, setDelMsg] = useState('');

  async function deleteEverything() {
    setDelState('busy'); setDelMsg('');
    try {
      const cloud = await deleteCloudData();
      await googleSignOut(true);
      await db.delete();
      resetSyncCursor();
      for (const k of Object.keys(localStorage)) if (k.startsWith('listsmith.')) localStorage.removeItem(k);
      setDelMsg(cloud ? 'Deleted from this device and your Google Drive.' : 'Deleted from this device.');
      setTimeout(() => location.reload(), 1200);
    } catch (e: any) { setDelMsg(`Couldn't finish: ${e.message}. Nothing on this device was removed.`); setDelState('idle'); }
  }

  const own = appChoice() === 'own';
  const id = clientId();
  async function exportBackup() {
    const data = { artists: await db.artists.toArray(), albums: await db.albums.toArray(), tracks: await db.tracks.toArray(), features: await db.features.toArray(), playlists: await db.playlists.toArray(), vibes: await db.vibes.toArray() };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `listsmith-backup-${new Date().toISOString().slice(0, 10)}.json` }).click();
  }

  const [restoreMsg, setRestoreMsg] = useState('');
  async function restore(file: File) {
    try {
      const data = JSON.parse(await file.text());
      await db.transaction('rw', [db.artists, db.albums, db.tracks, db.features, db.playlists, db.vibes], async () => {
        await db.artists.bulkPut(data.artists ?? []);
        await db.albums.bulkPut(data.albums ?? []);
        await db.tracks.bulkPut(data.tracks ?? []);
        await db.features.bulkPut(data.features ?? []);
        await db.playlists.bulkPut((data.playlists ?? []).map((p: any) => ({ ...p, id: String(p.spotifyId ?? p.id) })));
        await db.vibes.bulkPut((data.vibes ?? []).map((v: any) => ({ ...v, id: String(v.id) })));
      });
      setRestoreMsg(`Restored ${data.artists?.length ?? 0} artists and ${data.tracks?.length ?? 0} songs. Anything already here was kept.`);
    } catch (e: any) { setRestoreMsg(`That file couldn't be restored: ${e.message}`); }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <h2>Profile</h2>
        <div className="profile">
          {user?.images?.[0]?.url ? <img className="avatar" src={user.images[0].url} alt="" /> : <span className="avatar">{(user?.display_name ?? '?').slice(0, 1).toUpperCase()}</span>}
          <div className="grow minw0">
            <strong>{user?.display_name ?? 'Loading…'}</strong>
            <div className="muted small">
              {user?.product ? `Spotify ${user.product === 'premium' ? 'Premium' : 'Free'}` : ''}{user?.country ? ` · ${user.country}` : ''}
              {user?.external_urls?.spotify && <> · <a href={user.external_urls.spotify} target="_blank" rel="noreferrer">Open profile</a></>}
            </div>
          </div>
          <button className="ghost small" onClick={async () => { logout(); await db.kv.clear().catch(() => undefined); location.reload(); }}>Log out</button>
        </div>
        <div className="row wrap small">
          <span className="grow">Spotify app: {own ? `your own (…${id.slice(-6)})` : builtInClientId() ? 'the shared app' : 'not set'}</span>
          <button className="small" onClick={() => { resetAppChoice(); logout(); location.reload(); }}>Change Spotify app</button>
        </div>
        {user?.product && user.product !== 'premium' && own && <p className="muted small">Developer apps need Spotify Premium, so some features may not work.</p>}
      </section>

      <section className="card stack">
        <h2>Appearance</h2>
        <div className="stylepick" role="radiogroup" aria-label="Style">
          {(Object.keys(STYLES) as Style[]).map((st) => (
            <button key={st} role="radio" aria-checked={theme.style === st} className={`stylecard sc-${st}${theme.style === st ? ' on' : ''}`} onClick={() => pickTheme({ style: st })}>
              <span className="sc-art" aria-hidden="true"><i /><i /><i /></span>
              <b>{STYLES[st].name}</b>
              <span className="small muted">{STYLES[st].blurb}</span>
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Light or dark">
          {(['system', 'light', 'dark'] as Mode[]).map((m) => (
            <button key={m} className={theme.mode === m ? 'on' : ''} onClick={() => pickTheme({ mode: m })}>{{ system: 'Match device', light: 'Light', dark: 'Dark' }[m]}</button>
          ))}
        </div>
        <div className="swatches" role="group" aria-label="Color">
          {(Object.keys(ACCENTS) as Accent[]).map((a) => (
            <button key={a} className={theme.accent === a ? 'swatch on' : 'swatch'} style={{ background: a === 'auto' ? AUTO_ACCENT[theme.style] : SWATCH[a] }}
              aria-label={ACCENTS[a]} aria-pressed={theme.accent === a} title={ACCENTS[a]} onClick={() => pickTheme({ accent: a })} />
          ))}
        </div>
        
      </section>

      <section className="card stack">
        <h2>Languages</h2>
        <p className="muted small">Playlists only use songs in these languages. Songs it can't tell are kept.</p>
        <LanguagePicker value={langs} onChange={setLangs} />
      </section>

      <NeverPlay />

      <ServiceStatus />

      <CloudflareAI />

      <section className="card stack">
        <h2>Day and time memory</h2>
        <p className="muted small">Suggests the vibes you usually make at this day and time.</p>
        <div className="row wrap">
          <label className="small"><input type="checkbox" id="rhythm-on" checked={rhythm} onChange={(e) => setRhythm(e.target.checked)} /> Remember my vibes by day and time</label>
          <button className="ghost small" onClick={() => { if (confirm('Forget every vibe it has remembered, on all your devices?')) forgetRhythm(); }}>Forget what it remembered</button>
        </div>
      </section>

      <section className="card stack">
        <h2>Weather suggestions</h2>
        <p className="muted small">Suggests vibes for your weather and time of day. Leave empty to turn off.</p>
        <div className="row wrap">
          <input id="zip" inputMode="numeric" maxLength={5} placeholder="Zip code" value={zip} style={{ width: '7rem' }}
            onChange={(e) => { setZipState(e.target.value.replace(/\D/g, '')); setWx(null); }} onKeyDown={(e) => e.key === 'Enter' && saveZip()} />
          <button onClick={saveZip}>Save</button>
        </div>
        {wx === 'checking' && <LogBox text="Checking the weather…" busy />}
        {wx === 'bad' && <p className="error small">{/^\d{5}$/.test(zip.trim()) ? `Couldn't get the weather: ${lastWeatherError || 'no answer from the weather service'}` : 'Enter a US 5-digit zip code.'}</p>}
        {wx && typeof wx === 'object' && <p className="ok small">{wx.place}: {wx.tempF}°F, {wx.sky === 'clear' ? 'clear' : wx.sky}, {wx.phase}.</p>}
      </section>

      <section className="card stack">
        <h2>Google Drive</h2>
        {isGoogleSignedIn() ? <>
          <p className="muted small">Your library and settings are saved in {googleEmail() || 'your'} Google Drive. Sign in with the same Google account on another device to get them there.</p>
          <div className="row wrap">
            <button onClick={() => syncNow()}>Sync now</button>
            <button className="ghost" onClick={async () => { await googleSignOut(); location.reload(); }}>Sign out of Google on this device</button>
          </div>
        </> : <>
          <p className="muted small">Sign in to keep your library and settings in your Google Drive and on all your devices.</p>
          <div><button className="primary" onClick={() => googleSignIn().catch((e) => setGErr(e.message))}>Sign in with Google</button></div>
          {gErr && <p className="error small">{gErr}</p>}
        </>}
      </section>

      <section className="card stack">
        <h2>Backup</h2>
        <p className="muted">Download a copy of your library as a file.</p>
        <div className="row wrap"><button onClick={exportBackup}>Download backup</button>
          <label className="button-like">Restore from backup…
            <input type="file" id="restore-file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} /></label>
          <button className="ghost" onClick={async () => { if (confirm('Remove the library from this device only? If sync is on, it downloads again from your other devices.')) { resetSyncCursor(); await db.delete(); location.reload(); } }}>Clear this device</button></div>
        {restoreMsg && <LogBox text={restoreMsg} />}
      </section>

      <section className="card stack">
        <h2>Delete my data</h2>
        <p className="muted">Removes your data from this device and your Google Drive (your other devices clear too), and logs you out. Playlists in Spotify stay.</p>
        {delState === 'idle' && <button className="danger" onClick={() => setDelState('confirm')}>Delete my data…</button>}
        {delState !== 'idle' && (
          <div className="row wrap">
            <span className="grow small">This can't be undone.</span>
            <button className="ghost" disabled={delState === 'busy'} onClick={() => setDelState('idle')}>Cancel</button>
            <button className="primary danger-fill" disabled={delState === 'busy'} onClick={deleteEverything}>{delState === 'busy' ? 'Deleting…' : 'Yes, delete everything'}</button>
          </div>
        )}
        {delMsg && <LogBox text={delMsg} />}
      </section>
    </div>
  );
}
