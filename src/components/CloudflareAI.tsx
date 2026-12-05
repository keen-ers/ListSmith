// Settings → Cloudflare AI: each person connects their own free Cloudflare account to switch on the AI features.
import { useState } from 'react';
import { AI_VIBEBOX, cfAccount, cfToken, hasAI, setCloudflare, testAI } from '../lib/cfai';
import { usePersisted } from '../lib/persist';
import LogBox from './LogBox';

export default function CloudflareAI() {
  const [account, setAccount] = useState(cfAccount());
  const [token, setToken] = useState(cfToken());
  const [connected, setConnected] = useState(hasAI());
  const [aiBox, setAiBox] = usePersisted<boolean>(AI_VIBEBOX, false);
  const [state, setState] = useState<{ busy?: boolean; ok?: string; err?: string }>({});
  const validId = /^[0-9a-f]{32}$/i.test(account.trim());

  async function save() {
    setCloudflare(account, token); setConnected(hasAI());
    if (!hasAI()) { setState({}); return; }
    setState({ busy: true });
    try { await testAI(); setState({ ok: 'Connected.' }); }
    catch (e: any) { setState({ err: e.message }); }
  }
  function disconnect() { setCloudflare('', ''); setAccount(''); setToken(''); setConnected(false); setState({}); }

  return (
    <section className="card stack">
      <h2>Cloudflare AI <span className="muted small">optional</span></h2>
      <p className="muted small">Use your own free Cloudflare account for the AI vibe box and for recognizing what's in photos. The free plan includes 10,000 Neurons a day and never charges you. If you run out, AI pauses until 00:00 UTC.</p>
      <details className="small">
        <summary>How to get these</summary>
        <ol>
          <li>Sign up or log in at <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noreferrer">dash.cloudflare.com</a>.</li>
          <li>In the dashboard, open <b>Workers AI</b> (under AI) and choose <b>Use REST API</b>.</li>
          <li>Choose <b>Create a Workers AI API Token</b>, then <b>Create API Token</b>, and copy the token.</li>
          <li>On the same page, under <b>Get Account ID</b>, copy the Account ID.</li>
          <li>Paste both below and press <b>Save and test</b>.</li>
        </ol>
        <p className="muted">Your token is stored in ListSmith and your Google Drive, and only sent to Cloudflare.</p>
      </details>
      <div className="row wrap">
        <input id="cf-account" placeholder="Account ID" value={account} onChange={(e) => setAccount(e.target.value)} style={{ width: '20rem', maxWidth: '100%' }} autoComplete="off" spellCheck={false} />
        <input id="cf-token" type="password" placeholder="API token" value={token} onChange={(e) => setToken(e.target.value)} style={{ width: '20rem', maxWidth: '100%' }} autoComplete="off" />
      </div>
      <div className="row wrap">
        <button className="primary" disabled={state.busy || !validId || token.trim().length < 20} onClick={save}>Save and test</button>
        {connected && <button className="ghost" onClick={disconnect}>Disconnect</button>}
        {account && !validId && <span className="small error">An Account ID is 32 letters and numbers.</span>}
      </div>
      {state.busy && <LogBox text="Testing with Cloudflare…" busy />}
      {state.ok && <p className="ok small">{state.ok}</p>}
      {state.err && <p className="error small">{state.err}</p>}
      <div className="row wrap small">
        <span>Vibe box</span>
        <span className="seg" role="group" aria-label="Vibe box">
          <button className={!aiBox ? 'on' : ''} aria-pressed={!aiBox} onClick={() => setAiBox(false)}>Word matching</button>
          <button className={aiBox ? 'on' : ''} aria-pressed={aiBox} onClick={() => setAiBox(true)}>AI</button>
        </span>
        {!connected && aiBox && <span className="muted">Using word matching until Cloudflare is connected.</span>}
      </div>
    </section>
  );
}
