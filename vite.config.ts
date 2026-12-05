import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Spotify rejects "localhost" redirect URIs, so the dev server runs on 127.0.0.1.
// Music services (ReccoBeats, Deezer, Last.fm, MusicBrainz) are called straight from the browser.
// The only server function is Google sign-in renewal (functions/api/google).
export default defineConfig(({ mode }) => {
  // Set VITE_SYNC_URL in .env.local to your deployed address so Google sign-in works when running locally.
  const syncUrl = loadEnv(mode, process.cwd(), '').VITE_SYNC_URL;
  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: syncUrl ? { '/api/google': { target: syncUrl, changeOrigin: true } } : {},
    },
  };
});
