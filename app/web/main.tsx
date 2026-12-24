import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { warmUp } from './core/query';
import { applyTheme } from './core/theme';
import { watchUpdates } from './features/about/update';
import { watchInstall } from './install/state';
import { startSkin } from './skins/runtime';
import { Button } from './ui';

declare global { interface Window { __ECHO_RETRY__?: () => boolean } }

applyTheme();
warmUp();
// 12 月 24 日凌晨改過兩次離線存檔的放法，用舊放法存的刪掉，不然會一直占著空間
void globalThis.caches?.delete('echo-audio');
globalThis.indexedDB?.deleteDatabase('echo-offline');
const root = createRoot(document.getElementById('app')!);
const Trouble = () => (
  <main className="grid min-h-dvh place-content-center justify-items-center gap-4 p-6 text-center">
    <h1 className="text-2xl font-extrabold">畫面沒有下載成功</h1>
    <p>可能是網路中斷，或網站剛更新。</p>
    <Button size="lg" onClick={() => location.reload()}>重新整理</Button>
  </main>
);
// 介面下載好才開始畫，在那之前是一顆呼吸的星星。每一款都下載失敗就自動重試幾次，還是不行才請使用者自己按
startSkin().then(() => root.render(<App />), () => { if (!window.__ECHO_RETRY__?.()) root.render(<Trouble />); });
watchInstall();
watchUpdates();
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
