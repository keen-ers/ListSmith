// "Share this vibe": a link and a QR code a friend opens to build the same vibe from their own library.
import { useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { shareLink, type SharedVibe } from '../lib/share';
import { toast } from './Toast';

/** A QR code drawn as one SVG path, dark on white so phone cameras read it in light and dark themes. */
function Qr({ text }: { text: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
    const n = qr.getModuleCount(); let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${n + 4} ${n + 4}`} role="img" aria-label="QR code for the share link" shapeRendering="crispEdges">
      <rect width={n + 4} height={n + 4} fill="#fff" /><path d={d} fill="#000" />
    </svg>
  );
}

export default function SharePanel({ make, onClose }: { make: (withOptions: boolean) => SharedVibe; onClose: () => void }) {
  const [withOptions, setWithOptions] = useState(true);
  const shared = make(withOptions);
  const url = shareLink(shared);
  const copy = () => navigator.clipboard.writeText(url).then(() => toast('Link copied.'), () => toast("Couldn't copy. Select the link and copy it."));
  const canShare = typeof navigator.share === 'function';
  const send = () => navigator.share({ title: `${shared.vibe.name} · a ListSmith vibe`, text: `Try this vibe in ListSmith: ${shared.vibe.name}`, url }).catch(() => undefined);
  return (
    <div className="seedbox sharebox stack tight">
      <div className="row wrap">
        <strong className="grow">Share “{shared.vibe.name}”</strong>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <p className="small muted">Friends get this vibe built from their own library. Your songs aren't shared.</p>
      <div className="sharebody">
        <Qr text={url} />
        <div className="stack tight grow minw0">
          <label className="small"><input type="checkbox" checked={withOptions} onChange={(e) => setWithOptions(e.target.checked)} /> Include genres, length and filters</label>
          <input className="sharelink" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Share link" />
          <div className="row wrap">
            <button className="primary" onClick={copy}>Copy link</button>
            {canShare && <button onClick={send}>Send…</button>}
          </div>
          <p className="tiny muted">Genres they don't have are skipped.</p>
        </div>
      </div>
    </div>
  );
}
