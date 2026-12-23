import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { warmUp } from './core/query';
import { applyTheme } from './core/theme';
import { watchUpdates } from './features/about/update';
import { mountInstallBanner } from './install/banner';
import { startSkin } from './skins/runtime';

applyTheme();
warmUp();
// 12 月 24 日凌晨改過兩次離線存檔的放法，用舊放法存的刪掉，不然會一直占著空間
void globalThis.caches?.delete('echo-audio');
globalThis.indexedDB?.deleteDatabase('echo-offline');
// 介面還沒下載好就先不畫，才不會先閃一下別的樣子；網路太慢最多等三秒，之後到了再換上
const root = createRoot(document.getElementById('app')!);
void Promise.race([startSkin(), new Promise(resolve => { setTimeout(resolve, 3000); })]).then(() => root.render(<App />));
mountInstallBanner();
watchUpdates();
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
