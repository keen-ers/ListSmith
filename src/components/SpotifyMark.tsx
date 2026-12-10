// Spotify credit (Developer Policy II.4): show the Spotify icon with Spotify content and link back to it.
// Branding rules: keep the icon green, black or white, at least 21 px, and don't change its shape.

const PATH = 'M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z';

export function SpotifyIcon({ size = 21, decorative }: { size?: number; decorative?: boolean }) {
  return (
    <svg className="spicon" width={size} height={size} viewBox="0 0 24 24" {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': 'Spotify' })}>
      <path fill="#1ED760" d={PATH} />
    </svg>
  );
}

type Kind = 'track' | 'album' | 'artist' | 'playlist';

export const spotifyUrl = (kind: Kind, id: string) => `https://open.spotify.com/${kind}/${id}`;

/** Icon link back to a song, album, artist or playlist on Spotify. Pass `label` to show text next to the icon. */
export function OnSpotify({ kind, id, url, name, label }: { kind: Kind; id?: string; url?: string; name?: string; label?: string }) {
  const href = url ?? (id && !id.startsWith('rb:') ? spotifyUrl(kind, id) : undefined);
  if (!href) return null;
  return (
    <a className={label ? 'onspotify' : 'onspotify icononly'} href={href} target="_blank" rel="noreferrer"
      title={name ? `Open ${name} on Spotify` : 'Open on Spotify'} aria-label={label ? undefined : name ? `Open ${name} on Spotify` : 'Open on Spotify'}>
      <SpotifyIcon decorative />{label && <span>{label}</span>}
    </a>
  );
}
