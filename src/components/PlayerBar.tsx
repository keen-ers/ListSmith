import { useEffect, useState } from 'react';
import { Vinyl } from './Retro';
import {
  BROWSER, browserPlaybackSupported, getDevice, listDevices, next, onDevice, onError, onState, pollRemote, previous, seek, setDevice, setVolume, togglePlay,
  type Device, type NowPlaying,
} from '../lib/player';

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

export default function PlayerBar() {
  const [state, setState] = useState<NowPlaying | null>(null);
  const [device, setDev] = useState(getDevice());
  const [devices, setDevices] = useState<Device[]>([]);
  const [err, setErr] = useState('');
  const [pos, setPos] = useState(0);

  useEffect(() => onState((s) => { setState(s); setErr(''); if (s) setPos(s.position); }), []);
  useEffect(() => onError(setErr), []);
  useEffect(() => onDevice(setDev), []);

  // Tick the progress bar locally between updates.
  useEffect(() => {
    if (!state || state.paused) return;
    const t = setInterval(() => setPos((p) => Math.min(p + 1000, state.duration)), 1000);
    return () => clearInterval(t);
  }, [state]);

  // Other devices don't push updates, so check every few seconds.
  useEffect(() => {
    if (device === BROWSER) return;
    let live = true;
    const tick = () => pollRemote().then((s) => { if (live) { setState(s); if (s) setPos(s.position); } });
    tick();
    const t = setInterval(tick, 4000);
    return () => { live = false; clearInterval(t); };
  }, [device]);

  const refreshDevices = () => listDevices().then(setDevices).catch((e) => setErr(e.message));
  const run = (fn: () => Promise<unknown> | unknown) => Promise.resolve(fn()).catch((e: any) => setErr(e.message));

  return (
    <div className="playerbar">
      <div className="pb-track minw0">
        <Vinyl art={state?.imageUrl} spinning={state?.paused === false} size={44} />
        <div className="minw0">
          <div className="pb-name">{state?.name ?? 'Nothing playing'}</div>
          <div className="muted small pb-artist">{err ? <span className="pb-err">{err}</span> : state?.artists ?? 'Press Play on a generated list'}</div>
        </div>
      </div>
      <div className="pb-controls">
        <div className="row tight">
          <button className="ghost" aria-label="Previous" onClick={() => run(() => previous(device))}>⏮</button>
          <button className="primary round" aria-label={state?.paused === false ? 'Pause' : 'Play'} onClick={() => run(() => togglePlay(device))}>
            {state?.paused === false ? '❚❚' : '▶'}
          </button>
          <button className="ghost" aria-label="Next" onClick={() => run(() => next(device))}>⏭</button>
        </div>
        {state && (
          <div className="row small num pb-progress">
            <span>{mmss(pos)}</span>
            <input type="range" id="pb-seek" min={0} max={state.duration || 1} value={pos} disabled={device !== BROWSER}
              onChange={(e) => { setPos(+e.target.value); seek(+e.target.value); }} aria-label="Seek" />
            <span>{mmss(state.duration)}</span>
          </div>
        )}
      </div>
      <div className="pb-right row small">
        {device === BROWSER && (
          <input type="range" id="pb-volume" min={0} max={1} step={0.05} defaultValue={0.7} onChange={(e) => setVolume(+e.target.value)} aria-label="Volume" className="pb-vol" />
        )}
        <select id="pb-device" value={device} onFocus={refreshDevices} onMouseDown={refreshDevices} onChange={(e) => setDevice(e.target.value)} aria-label="Play on">
          <option value={BROWSER}>{browserPlaybackSupported ? 'This browser' : 'Spotify app (auto)'}</option>
          {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          {device !== BROWSER && !devices.some((d) => d.id === device) && <option value={device}>Other device</option>}
        </select>
      </div>
    </div>
  );
}
