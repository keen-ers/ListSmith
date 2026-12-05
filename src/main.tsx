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
import { applyTheme } from './lib/theme';

applyTheme();

// Ask the browser not to clear the library when disk space runs low.
navigator.storage?.persist?.().catch(() => undefined);

// Lets phones install ListSmith as an app.
if ('serviceWorker' in navigator && location.hostname !== '127.0.0.1') navigator.serviceWorker.register('/sw.js').catch(() => undefined);

createRoot(document.getElementById('root')!).render(<App />);
