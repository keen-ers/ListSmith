// "From a photo…": pick a picture and get a vibe that matches its light and colors.
import { useState } from 'react';
import { vibeFromPhoto, type PhotoRead } from '../lib/photovibe';
import { describeVibe, type Vibe } from '../lib/vibes';
import { hasAI } from '../lib/cfai';

export default function PhotoPicker({ onUse, onClose }: { onUse: (v: Vibe) => void; onClose: () => void }) {
  const [read, setRead] = useState<PhotoRead | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function pick(f?: File) {
    if (!f) return;
    setErr(''); setBusy(true);
    try { setRead(await vibeFromPhoto(f)); } catch (e: any) { setErr(e.message); setRead(null); }
    setBusy(false);
  }
  return (
    <div className="seedbox photobox stack tight">
      <div className="row wrap">
        <strong className="grow">Start from a photo</strong>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <p className="small muted">{hasAI()
        ? "Matches what's in the photo and its colors. The photo isn't saved."
        : 'Matches the photo’s light and colors. Connect Cloudflare AI in Settings to also recognize what’s in it.'}</p>
      <label className="button-like photoinput">
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        {busy ? 'Reading the photo…' : read ? 'Pick another photo' : 'Choose a photo'}
      </label>
      {err && <p className="error small">{err}</p>}
      {read && (
        <div className="photoread">
          <img src={read.url} alt="The photo you picked" />
          <div className="stack tight grow minw0">
            <div className="swatches" aria-label="Main colors">{read.palette.map((c) => <i key={c} style={{ background: c }} title={c} />)}</div>
            <p><b>{read.vibe.name.replace(/^Photo: /, '')}</b> <span className="small muted">· {read.notes.join(', ')}</span></p>
            <p className="small">{describeVibe(read.vibe).sentence}</p>
            <div className="row wrap"><button className="primary" onClick={() => onUse(read.vibe)}>Use this vibe</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
