import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { applyTheme } from './core/theme';
import { watchUpdates } from './features/about/update';
import { mountInstallBanner } from './install/banner';

applyTheme();
// 12 月 24 日凌晨改過兩次離線存檔的放法，用舊放法存的刪掉，不然會一直占著空間
void globalThis.caches?.delete('echo-audio');
globalThis.indexedDB?.deleteDatabase('echo-offline');
createRoot(document.getElementById('app')!).render(<App />);
mountInstallBanner();
watchUpdates();
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
