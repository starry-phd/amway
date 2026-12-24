import type { HomeApp } from '../../shared/types';

/**
 * 「安裝 App」的狀態：這台裝置裝了沒、能不能一鍵安裝。
 * Android 的 Chrome 會送出 beforeinstallprompt（只送一次，所以 index.html 最前面先接住）；
 * iPhone 沒有這個事件，只能教使用者按「分享 → 加入主畫面」。
 */
type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
declare global { interface Window { __ECHO_INSTALL__?: InstallPrompt | null } }

const MARK = 'echo_app_installed';
const read = () => { try { return localStorage.getItem(MARK) === '1'; } catch { return false; } };
const write = (on: boolean) => { try { on ? localStorage.setItem(MARK, '1') : localStorage.removeItem(MARK); } catch { /* 無痕模式存不了就照瀏覽器回答 */ } };

let prompt: InstallPrompt | null = null;
let installed = false;
let checked = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach(run => run());

export const onInstallChange = (run: () => void) => { listeners.add(run); return () => { listeners.delete(run); }; };

/** iPad 的 Safari 預設自稱 Mac，只能從「有觸控螢幕」分辨。 */
export const isIpad = () => /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const isIos = () => /iPhone|iPod/.test(navigator.userAgent) || isIpad();
const isMobile = () => /Android/i.test(navigator.userAgent) || isIos();
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function markInstalled() { installed = true; write(true); changed(); }

/**
 * iPhone、iPad 不會告訴網頁「已經裝過了」，App 和瀏覽器的儲存空間又是分開的，所以靠會員帳號來認：
 * 用 App 打開 → 回傳要記到帳號上的裝置；用網頁打開、帳號上有記過 → 不再問。
 */
export function recognise(homeApps: HomeApp[] = []): HomeApp | null {
  if (!isIos()) return null;
  const device = isIpad() ? 'ipad' : 'iphone', known = homeApps.includes(device);
  if (isStandalone()) return known ? null : device;
  if (known) markInstalled();
  return null;
}

function accept(event: InstallPrompt) {
  event.preventDefault();
  prompt = event;
  installed = false; // 瀏覽器願意讓你安裝＝這台目前沒裝
  write(false);
  checked = true;
  changed();
}

export function watchInstall() {
  installed = read();
  if (isStandalone()) markInstalled();
  addEventListener('beforeinstallprompt', event => accept(event as InstallPrompt));
  addEventListener('appinstalled', () => { prompt = null; markInstalled(); });
  if (window.__ECHO_INSTALL__) accept(window.__ECHO_INSTALL__);
  const done = () => { if (!checked) { checked = true; changed(); } };
  const ask = (navigator as { getInstalledRelatedApps?: () => Promise<unknown[]> }).getInstalledRelatedApps;
  if (!ask) return done();
  setTimeout(done, 2500);
  ask.call(navigator).then(apps => { if (apps.length) markInstalled(); done(); }, done);
}

/** 瀏覽器說可以一鍵安裝（Android、電腦的 Chrome 和 Edge）；iPhone 沒有，只能照圖解做。 */
export const oneTap = () => Boolean(prompt);
/** 還沒安裝就要問：手機、平板一定問；電腦只有瀏覽器支援安裝時才問，不然按了也裝不了。 */
export const canSuggestInstall = () => checked && !isStandalone() && !installed && (isMobile() || oneTap());

/** 跳出系統安裝視窗；回傳 null＝這台沒有一鍵安裝，要改顯示圖解步驟。 */
export async function installNow(): Promise<boolean | null> {
  if (!prompt && !isIos() && isMobile()) {
    // Android 的安裝許可有時要等幾秒才送來
    await new Promise<void>(resolve => { const stop = onInstallChange(() => { if (prompt) finish(); }); const timer = setTimeout(finish, 3000); function finish() { stop(); clearTimeout(timer); resolve(); } });
  }
  if (!prompt) return null;
  const current = prompt;
  prompt = null;
  await current.prompt();
  return (await current.userChoice).outcome === 'accepted';
}
