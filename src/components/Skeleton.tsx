// Gray placeholder shapes shown while data loads, so the page doesn't jump when it arrives.
export default function Skeleton({ rows = 0, chips = 0 }: { rows?: number; chips?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Loading">
      {chips > 0 && <div className="chips">{Array.from({ length: chips }, (_, i) => <span key={i} className="sk chip-sk" style={{ width: `${4 + ((i * 37) % 5)}rem` }} />)}</div>}
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="sk-row"><span className="sk thumb-sk" /><span className="grow stack tight"><span className="sk line" style={{ width: `${55 + ((i * 29) % 35)}%` }} /><span className="sk line short" /></span></div>
      ))}
    </div>
  );
}
