import { createRoot } from 'react-dom/client';
import App from './App';
import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/inter-tight';
import './styles.css';
import './styles/studio.css';
import './styles/liner.css';
import './styles/desk.css';
import './styles/retro.css';
import './styles/cafe.css';
import { applyTheme } from './lib/theme';
import { captureSharedLink } from './lib/share';

applyTheme();
captureSharedLink(); // a friend's shared vibe link (#vibe=…)
// A share link pasted into a tab where ListSmith is already open only changes the #hash, so start over to pick it up.
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#vibe=')) location.reload(); });

// Ask the browser not to clear the library when disk space runs low.
navigator.storage?.persist?.().catch(() => undefined);

// Lets phones install ListSmith as an app.
if ('serviceWorker' in navigator && location.hostname !== '127.0.0.1') navigator.serviceWorker.register('/sw.js').catch(() => undefined);

createRoot(document.getElementById('root')!).render(<App />);
