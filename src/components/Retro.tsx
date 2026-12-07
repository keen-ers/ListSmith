// Retro bits used around the app: a vinyl record (the album art is its label) and a cassette tape.
// Colors come from each style's own tokens, so they fit every style in light and dark.

/** A vinyl record. Spins while `spinning` is true. */
export function Vinyl({ art, spinning = false, size = 44, className = '' }: { art?: string; spinning?: boolean; size?: number; className?: string }) {
  return (
    <span className={`vinyl ${spinning ? 'spinning' : ''} ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <span className="vinyl-label" style={art ? { backgroundImage: `url(${art})` } : undefined} />
    </span>
  );
}

/** A cassette tape with a handwritten-style label. The reels turn while `rolling` is true. */
export function Cassette({ label, rolling = false }: { label: string; rolling?: boolean }) {
  const reel = (cx: number) => (
    <g className="reel" style={{ transformOrigin: `${cx}px 52px` }}>
      <circle cx={cx} cy={52} r={11} className="tape-hub" />
      {[0, 60, 120].map((a) => <rect key={a} x={cx - 1.5} y={43} width={3} height={18} rx={1} className="tape-spoke" transform={`rotate(${a} ${cx} 52)`} />)}
    </g>
  );
  return (
    <svg className={`cassette ${rolling ? 'rolling' : ''}`} viewBox="0 0 160 100" role="img" aria-label="Cassette tape">
      <rect x={2} y={2} width={156} height={96} rx={8} className="tape-shell" />
      <rect x={14} y={12} width={132} height={58} rx={4} className="tape-label" />
      <text x={80} y={27} textAnchor="middle" className="tape-text" style={{ fontSize: 10 }}
        {...(label.length > 22 ? { textLength: 124, lengthAdjust: 'spacingAndGlyphs' } : {})}>{label.length > 34 ? `${label.slice(0, 33)}…` : label}</text>
      <rect x={42} y={38} width={76} height={28} rx={14} className="tape-window" />
      {reel(56)}{reel(104)}
      <path d="M40 98 L48 80 H112 L120 98" className="tape-bottom" />
    </svg>
  );
}
