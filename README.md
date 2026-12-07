# ListSmith

Make Spotify playlists from a vibe, like "upbeat good-mood country", using songs from artists you pick.

**Use it:** https://listsmith.pages.dev

- Spotify provides the discographies and saves the playlists.
- ReccoBeats provides audio features such as energy, mood and tempo.
- Your library and settings are kept in your own Google Drive, in a hidden folder that only ListSmith can see. On a new device you just sign in with Google.

Free to use. Not affiliated with Spotify or Google.

## Getting started

You need a Spotify Premium account and a Google account.

1. Open https://listsmith.pages.dev and tap **Sign in with Google**. You can skip this, but then your library will only stay on that one device.
2. Tap **Set up my own Spotify app**. The app walks you through it, and it takes about 5 minutes:
   1. Open the [Spotify developer dashboard](https://developer.spotify.com/dashboard) and tap **Create app**.
   2. Add the redirect address the setup screen shows you.
   3. Tick **Web API** and **Web Playback SDK**.
   4. Under **User Management**, add your own Spotify email.
   5. Paste the app's **Client ID** into ListSmith.

   You need your own Spotify app because Spotify lets each developer app have only 5 users.
3. Log in with Spotify.
4. **Library:** search for a few artists, put them in a crate (such as `Country`), then click **Import**. Each artist takes about 10 to 30 seconds.
5. **Vibe Builder:** pick a crate and a vibe, then **Generate**. Swap songs you don't want, then **Save to Spotify**.

**More ways to start a vibe:** type it ("rainy Sunday coffee, 90 minutes"), pick a photo, start from songs or an album, or open a friend's **Share** link or QR code.

**Discover:** the Library suggests similar artists you haven't added yet, with a sample and one-tap import.

**Optional AI:** in **Settings → Cloudflare AI**, connect your own free Cloudflare account to let AI read what you type and recognize what's in photos. It runs on your account's free allowance (10,000 Neurons a day). This enables a couple of cool AI features, such as making a vibe from a photo and natural language. To enable this, follow the instructions in Settings.

**On your phone:** add the site to your home screen.

- **iPhone:** in Safari, tap Share → **Add to Home Screen**, then sign in again from the icon.
- **Android:** in Chrome, tap ⋮ → **Install app**.

Phone browsers can't play Spotify inside the page, so ListSmith plays through the Spotify app. To connect Spotify to ListSmith on a mobile device, first open Spotify, start playing a song, then open ListSmith, and it will automatically connect.

**Deleting your data:** go to **Settings → Delete my data**. This removes your data from the device and from your Google Drive.

[Privacy policy](https://listsmith.pages.dev/privacy.html) · [Terms](https://listsmith.pages.dev/terms.html)

## Run your own copy

Do this only if you want to change the code or host ListSmith yourself.

### Run it on your computer

1. Install [Node.js](https://nodejs.org) (LTS).
2. Create a Spotify app at https://developer.spotify.com/dashboard:
   - Use the redirect URI `http://127.0.0.1:5173/callback`.
   - Tick **Web API** and **Web Playback SDK**.
   - Add yourself under **User Management**.
   - The account that owns the app needs Spotify Premium.
3. In the project folder, copy `.env.example` to `.env.local`. Then paste your Spotify **Client ID** into it.
4. Run:
   ```
   npm install
   npm run dev
   ```
5. Open http://127.0.0.1:5173. Use `127.0.0.1`, not `localhost`, because Spotify rejects `localhost`.

**Optional, for better genres:** register an app at https://www.discogs.com/settings/developers. Then put its key and secret in `.env.local` as `VITE_DISCOGS_KEY` and `VITE_DISCOGS_SECRET`. These two values end up inside the built site, where anyone can read them, so use an app made only for ListSmith. Without Discogs, genres come from Spotify, Wikidata and MusicBrainz (which are worse).

### Put it online with Google Drive sync (free)

This uses Cloudflare Pages. The only part that runs on a server is a small function that adds the Google client secret when someone signs in. It stores nothing.

1. Make a free Cloudflare account, then run:
   ```
   npx wrangler@4 login
   npm run deploy
   ```
   The first time, create the project with `main` as the production branch. Note the address it prints, such as `https://your-name.pages.dev`.
2. In the Spotify dashboard, add `https://your-name.pages.dev/callback` as another redirect URI.
3. At https://console.cloud.google.com, create a project and set up sign-in:
   1. **APIs & Services → Library:** turn on the **Google Drive API**.
   2. **Google Auth Platform → Branding:** enter the app name and your email. Use your site as the home page, `/privacy.html` as the privacy policy and `/terms.html` as the terms.
   3. **Audience:** choose External, then **Publish app**. While the app is in testing, it's limited to 100 users and sign-ins expire after 7 days.
   4. **Data access:** add only `https://www.googleapis.com/auth/drive.appdata`, `openid` and `email`. Google doesn't need to review this.
   5. **Clients → Create client → Web application:** add these redirect URIs, then copy the Client ID and Client secret:
      - `https://your-name.pages.dev/google-callback`
      - `http://127.0.0.1:5173/google-callback`
4. Save both values in Cloudflare, not in the code. Then deploy again:
   ```
   npx wrangler@4 pages secret put GOOGLE_CLIENT_ID --project-name listsmith
   npx wrangler@4 pages secret put GOOGLE_CLIENT_SECRET --project-name listsmith
   npm run deploy
   ```
5. To use Google sign-in while running locally, add `VITE_SYNC_URL=https://your-name.pages.dev` to `.env.local`.
6. Edit the contact email in `public/privacy.html` and `public/terms.html`.

After a code change, run `npm run deploy` again.

### Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app locally at http://127.0.0.1:5173 |
| `npm run typecheck` | Checks the code for type errors |
| `npm run build` | Type-checks, then builds the site into `dist/` |
| `npm run preview` | Serves the built `dist/` locally |
| `npm run clean` | Deletes `dist/` |
| `npm run deploy` | Clean build, then uploads it to Cloudflare Pages |
| `npm run release` | Commits, sets the version, tags, pushes to GitHub and publishes a release. It asks for everything it needs. |

## How it's organized

| File | What it does |
|---|---|
| `src/lib/auth.ts` | Spotify login (PKCE) |
| `src/lib/spotify.ts` | Spotify API calls, paced to stay under rate limits |
| `src/lib/importer.ts` | Artist → albums → tracks → features |
| `src/lib/reccobeats.ts` | Audio features from ReccoBeats |
| `src/lib/deezer.ts`, `clip.ts`, `bpm.ts` | Preview analysis for songs ReccoBeats doesn't have |
| `src/lib/genres.ts` | Genres from Spotify, Wikidata, Discogs and MusicBrainz |
| `src/lib/vibes.ts`, `generate.ts` | Vibe presets, scoring and playlist order |
| `src/lib/vibetext.ts`, `aivibe.ts` | Typed vibes: word matching, and the optional AI reader |
| `src/lib/photovibe.ts`, `scene.ts` | Vibes from a photo's colors, plus optional scene recognition |
| `src/lib/share.ts` | Share links and QR codes |
| `src/lib/discover.ts` | Similar artists from Deezer |
| `src/lib/rhythm.ts`, `suggest.ts` | "For right now" suggestions, including vibes you usually make at this day and time |
| `src/lib/cfai.ts` | Each user's own Cloudflare Workers AI account |
| `src/lib/db.ts` | Browser database (IndexedDB via Dexie) |
| `src/lib/sync.ts`, `drive.ts`, `google.ts` | Google Drive sync and sign-in |
| `functions/api/google/` | Google token exchange |
| `functions/api/ai.ts` | Passes AI requests to the user's own Cloudflare account (stores nothing) |
| `src/pages/` | Library, Vibe Builder, History and Settings (all but the Vibe Builder load when first opened) |
| `scripts/release.mjs` | The `npm run release` helper |

All music services and the weather are called straight from your browser.

## Known limits

- A Spotify developer app allows 5 users, and its owner needs Premium.
- Playing songs inside the app needs Premium and Chrome, Edge or Firefox.
- Some songs have no audio data and are skipped. The Library shows how many songs each artist has with data.
- When Spotify or ReccoBeats asks the app to slow down, the import pauses and shows when it will continue.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You can use, copy and change ListSmith for any noncommercial purpose. You can't sell it or use it to make money.
