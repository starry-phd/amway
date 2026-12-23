import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { applyTheme } from './core/theme';
import { watchUpdates } from './features/about/update';
import { mountInstallBanner } from './install/banner';

applyTheme();
// 剛改版時存的錄音沒有加密，刪掉；想離線聽要再存一次
void globalThis.caches?.delete('echo-audio');
createRoot(document.getElementById('app')!).render(<App />);
mountInstallBanner();
watchUpdates();
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
