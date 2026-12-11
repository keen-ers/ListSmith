import { lazy, Suspense, useEffect, useState } from 'react';
import { canPlay, handleCallback, hasScope, hasClientId, isLoggedIn, login, resetAppChoice } from './lib/auth';
import PlayerBar from './components/PlayerBar';
import SyncBadge from './components/SyncBadge';
import { startAutoSync, syncNow } from './lib/sync';
import { googleEmail, googleSignIn, handleGoogleCallback, isGoogleSignedIn, skipGoogle, skippedGoogle } from './lib/google';
import { me, type Me } from './lib/spotify';
import SpotifySetup from './components/SpotifySetup';
import { estimateMissing } from './lib/estimate';
import { fillFromCopies } from './lib/copies';
import { fillFromClips } from './lib/clip';
import { preloadPools } from './lib/listening';
import { startReleaseChecks } from './lib/newreleases';
import { startAutoRefresh } from './lib/autorefresh';
import VibeBuilder from './pages/VibeBuilder';
// The other tabs load the first time you open them, so the app starts faster.
const Library = lazy(() => import('./pages/Library'));
const History = lazy(() => import('./pages/History'));
const Diagnostics = lazy(() => import('./pages/Diagnostics'));
import Toaster from './components/Toast';
import { useStyle, type Style } from './lib/theme';
import { db, type SavedPlaylist } from './lib/db';
import { useLive } from './lib/useLive';
import { vibeColors } from './lib/cover';

export type Tab = 'library' | 'vibe' | 'history' | 'diagnostics';

// Small line icons for the tabs (shown as a bottom bar on phones).
function Icon({ name }: { name: Tab }) {
  const d = {
    vibe: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
    library: 'M5 4v16M9 4v16M13 5l4 15M19 4v16',
    history: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.3-5.6M4 4v3h3',
    diagnostics: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2M17 7l1.4-1.4M5.6 18.4 7 17M17 17l1.4 1.4M5.6 5.6 7 7',
  }[name];
  return <svg className="tabicon" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
}

// Each style has its own wordmark.
function Logo({ style }: { style: Style }) {
  if (style === 'liner') return <strong className="logo">ListSmith<span className="dot">.</span></strong>;
  if (style === 'desk') return <strong className="logo">LISTSMITH</strong>;
  if (style === 'classic') return <strong className="logo"><img src="/icon-192.png" alt="" />ListSmith</strong>;
  return (
    <strong className="logo">
      <span className="mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h10M4 17h6" /></svg></span>ListSmith
    </strong>
  );
}

// Studio's sidebar lists your last few saved playlists.
function Recent({ onOpen }: { onOpen: () => void }) {
  const lists = useLive(() => db.playlists.orderBy('createdAt').reverse().limit(5).toArray(), [], [] as SavedPlaylist[]);
  if (!lists.length) return null;
  return (
    <div className="recent">
      <span className="recent-head">Recent</span>
      {lists.map((p) => (
        <button key={p.id} className="recent-item" onClick={onOpen} title={p.vibe}>
          <i style={{ background: vibeColors(p.settings?.vibe?.ranges.energy?.ideal, p.settings?.vibe?.ranges.valence?.ideal)[0] }} />
          <span>{p.name}</span>
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const style = useStyle();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [user, setUser] = useState<Me | null>(null);
  const [tab, setTab] = useState<Tab>(() => { try { return (sessionStorage.getItem('listsmith.tab') as Tab) || 'vibe'; } catch { return 'vibe'; } });
  const go = (t: Tab) => { setTab(t); try { sessionStorage.setItem('listsmith.tab', t); } catch { /* ignore */ } window.scrollTo({ top: 0 }); };

  const [restoring, setRestoring] = useState(false);
  useEffect(() => {
    handleGoogleCallback()
      .then(async () => {
        // A new device that just signed in to Google: bring everything down from Drive first, so the
        // Spotify app, settings and library are all there before anything else shows.
        if (isGoogleSignedIn() && (!hasClientId() || !isLoggedIn())) {
          setRestoring(true); setReady(true);
          await syncNow();
          setRestoring(false);
        }
      })
      .catch((e) => setError(e.message))
      .then(() => handleCallback())
      .catch((e) => setError(e.message))
      .then(async () => {
        if (isGoogleSignedIn() || isLoggedIn()) startAutoSync();
        if (isLoggedIn()) {
          try { setUser(await me()); } catch (e: any) { setError(e.message); }
          startAutoRefresh(); // scheduled playlists that are due
          startReleaseChecks(); // each artist checked weekly for new releases
          // Songs ReccoBeats doesn't know: first try their other versions (single, deluxe, re-release),
          // then estimate what's left from the rest of their album. After the first run this makes no calls.
          // Top songs, artists and albums, refreshed at most once a day so they open instantly.
          setTimeout(() => preloadPools().catch(() => undefined), 2000);
          setTimeout(() => fillFromCopies(undefined, undefined, true).catch(() => 0).then(() => estimateMissing()).then(() => fillFromClips()).catch(() => undefined), 3000);
        }
      })
      .finally(() => setReady(true));
  }, []);

  if (!ready) return <div className="center"><span className="spin" aria-hidden="true" />Loading…</div>;
  if (restoring) return <div className="center"><span className="spin" aria-hidden="true" />Getting your data from Google Drive…</div>;

  const signInGoogle = () => googleSignIn().catch((e) => setError(e.message));
  if (!isGoogleSignedIn() && !skippedGoogle() && !isLoggedIn()) {
    return (
      <div className="center card setup stack">
        <h1>ListSmith</h1>
        <p>Make playlists from a vibe, using songs from artists you choose.</p>
        {error && <p className="error">{error}</p>}
        <button className="primary big" onClick={signInGoogle}>Sign in with Google</button>
        <p className="muted small">Your library and settings are kept in your Google Drive, so any device you sign in on has them.</p>
        <button className="ghost small" onClick={() => { skipGoogle(); location.reload(); }}>Use without Google (this device only)</button>
      </div>
    );
  }

  if (!hasClientId()) {
    return (
      <>
        {error && <p className="error center">{error}</p>}
        <SpotifySetup />
      </>
    );
  }

  if (!isLoggedIn()) {
    return (
      <div className="center card setup stack">
        <h1>ListSmith</h1>
        <p>Make playlists from a vibe, using songs from artists you choose.</p>
        {error && <p className="error">{error}{/redirect|client/i.test(error) ? ' Check the Redirect URI and Client ID in your Spotify app, or set it up again below.' : ''}</p>}
        <button className="primary big" onClick={login}>Log in with Spotify</button>
        {isGoogleSignedIn() && <p className="muted small">Signed in to Google as {googleEmail() || 'you'}.</p>}
        <button className="ghost small" onClick={() => { resetAppChoice(); location.reload(); }}>Use a different Spotify app</button>
      </div>
    );
  }

  return (
    <div className={canPlay() ? `app has-player tab-${tab}` : `app tab-${tab}`}>
      <header className="topbar">
        <Logo style={style} />
        <nav aria-label="Main">
          {(['vibe', 'library', 'history', 'diagnostics'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'tab active' : 'tab'} aria-current={tab === t ? 'page' : undefined} onClick={() => go(t)}>
              <Icon name={t} />
              <span>{{ library: 'Library', vibe: 'Build', history: 'History', diagnostics: 'Settings' }[t]}</span>
            </button>
          ))}
        </nav>
        {style === 'studio' && <Recent onOpen={() => go('history')} />}
        <div className="topbar-right">
          <SyncBadge />
          <button className="userchip" onClick={() => go('diagnostics')} title="Profile and settings" aria-label="Profile and settings">
            {user?.images?.[0]?.url ? <img className="avatar sm" src={user.images[0].url} alt="" /> : <span className="avatar sm">{(user?.display_name ?? '?').slice(0, 1).toUpperCase()}</span>}
            <span className="small hide-narrow">{user?.display_name}</span>
          </button>
        </div>
      </header>
      <div className="appmain">
      {error && <p className="error">{error}</p>}
      {!isGoogleSignedIn() && (
        <p className="log row wrap">Sign in with Google to keep your library in your Google Drive and on all your devices.
          <button className="small primary" onClick={signInGoogle}>Sign in with Google</button></p>
      )}
      {!canPlay() ? (
        <p className="log row wrap">Reconnect Spotify to play songs here.
          <button className="small primary" onClick={login}>Reconnect Spotify</button></p>
      ) : !hasScope('user-library-read') && (
        <p className="log row wrap">Reconnect Spotify to use your liked songs.
          <button className="small primary" onClick={login}>Reconnect Spotify</button></p>
      )}
      <main>
        <Suspense fallback={<p className="muted">Loading…</p>}>
        {tab === 'library' && <Library />}
        {tab === 'vibe' && <VibeBuilder onGo={go} />}
        {tab === 'history' && <History onGo={go} />}
        {tab === 'diagnostics' && <Diagnostics />}
        </Suspense>
      </main>
      </div>
      {canPlay() && <PlayerBar />}
      <Toaster />
    </div>
  );
}

