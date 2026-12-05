import { useState } from 'react';
import { builtInClientId, isValidClientId, login, ownClientId, redirectUri, useOwnApp, useSharedApp } from '../lib/auth';

/** First-run setup: connect your own free Spotify developer app (or the shared one, if the owner added you). */
export default function SpotifySetup({ onCancel }: { onCancel?: () => void }) {
  const [mode, setMode] = useState<'pick' | 'own'>(builtInClientId() ? 'pick' : 'own');
  const [id, setId] = useState(ownClientId());
  const [copied, setCopied] = useState(false);
  const valid = isValidClientId(id);
  const copy = async () => { try { await navigator.clipboard.writeText(redirectUri()); setCopied(true); } catch { /* select it manually */ } };

  if (mode === 'pick') {
    return (
      <div className="center card setup stack">
        <h1>Welcome to ListSmith</h1>
        <p>ListSmith needs your own free Spotify developer app. Setup takes about 5 minutes.</p>
        <button className="primary big" onClick={() => setMode('own')}>Set up my own Spotify app</button>
        <button onClick={() => { useSharedApp(); login(); }}>Use the shared app</button>
        <p className="muted small">Only works if the owner added your Spotify email.</p>
        {onCancel && <button className="ghost small" onClick={onCancel}>Cancel</button>}
      </div>
    );
  }

  return (
    <div className="center card setup stack">
      <h1>Connect your Spotify app</h1>
      <p className="muted small">Requires Spotify Premium.</p>
      <ol className="steps">
        <li>Open the <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">Spotify developer dashboard</a>, log in, and accept the terms if asked.</li>
        <li>Tap <b>Create app</b>. Use any name and description, for example “My ListSmith”.</li>
        <li>Under <b>Redirect URIs</b>, add this address exactly, then tap Add:
          <div className="row wrap copyrow"><code className="grow">{redirectUri()}</code><button className="small" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
        </li>
        <li>Under <b>Which API/SDKs</b>, tick <b>Web API</b> and <b>Web Playback SDK</b>. Agree to the terms and tap <b>Save</b>.</li>
        <li>Open the app's <b>Settings → User Management</b> and add your own name and the email of your Spotify account.</li>
        <li>Under <b>Basic Information</b>, copy the <b>Client ID</b> and paste it here. Never paste the Client Secret: ListSmith doesn't need it.</li>
      </ol>
      <label className="stack tight">
        <span className="small">Client ID</span>
        <input id="client-id" value={id} onChange={(e) => setId(e.target.value.trim())} placeholder="32 letters and numbers" autoComplete="off" spellCheck={false} />
      </label>
      {id && !valid && <p className="error small">That doesn't look like a Client ID. It's 32 letters and numbers, shown under Basic Information.</p>}
      <button className="primary big" disabled={!valid} onClick={() => { useOwnApp(id); login(); }}>Save and log in with Spotify</button>
      <div className="row wrap">
        {builtInClientId() && <button className="ghost small" onClick={() => setMode('pick')}>Back</button>}
        {onCancel && <button className="ghost small" onClick={onCancel}>Cancel</button>}
      </div>
      <p className="muted small">Saved to your Google Drive with your other settings, if you're signed in.</p>
    </div>
  );
}
