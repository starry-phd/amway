import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { applyTheme } from './core/theme';
import { watchUpdates } from './features/about/update';
import { mountInstallBanner } from './install/banner';

applyTheme();
createRoot(document.getElementById('app')!).render(<App />);
mountInstallBanner();
watchUpdates();
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
