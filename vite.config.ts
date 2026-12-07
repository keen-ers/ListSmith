import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Spotify rejects "localhost" redirect URIs, so the dev server runs on 127.0.0.1.
// Music services (ReccoBeats, Deezer, Discogs, Wikidata, MusicBrainz) are called straight from the browser.
// The server functions in functions/api are Google sign-in renewal and the optional Cloudflare AI relay.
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
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          // Libraries go in their own files. They rarely change, so browsers keep them cached between releases.
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
            if (id.includes('node_modules/dexie')) return 'dexie';
          },
        },
      },
    },
  };
});
