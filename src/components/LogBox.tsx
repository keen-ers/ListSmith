// A status box that shows progress. Any line with "N of M" in it gets a bar and a percentage
// while work is going on; while something is working without a count, a small spinning circle shows instead.
const COUNT = /(\d+)\s+of\s+(\d+)/;
const ACTIVE = /…|^(Analyzing|Importing|Genres|Checking|Adding|Looking|Gathering|Loading|Saving|Refreshing|Packing|Uploading)/;

export function Spinner({ label }: { label?: string }) {
  return <span className="spin vinyl-spin" role="status" aria-label={label ?? 'Loading'} />; // a tiny spinning record
}

export default function LogBox({ text, busy, className = '' }: { text: string; busy?: boolean; className?: string }) {
  const lines = text.split('\n').filter((l) => l.trim());
  if (!lines.length) return null;
  const working = busy ?? ACTIVE.test(text);
  const parsed = lines.map((line) => {
    const m = line.match(COUNT);
    const pct = m && +m[2] > 0 ? Math.min(100, Math.round((+m[1] / +m[2]) * 100)) : null;
    // A count is only progress while work is going on ("30 of 50 songs matched" is a result, not progress).
    return { line, pct: pct != null && (working || ACTIVE.test(line)) ? pct : null };
  });
  const spinner = working && parsed.every((p) => p.pct == null);
  return (
    <p className={`log ${className}`.trim()}>
      {parsed.map(({ line, pct }, i) => (
        <span key={i} className="logline">
          {spinner && i === 0 && <Spinner />}
          {line}
          {pct != null && (
            <span className="pbar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <span className="track"><i style={{ width: `${pct}%` }} /></span><b className="num">{pct}%</b>
            </span>
          )}
        </span>
      ))}
    </p>
  );
}
