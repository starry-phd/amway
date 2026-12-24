import type { AroundNavHandler } from 'wouter';
import { finger } from './feel';
import { lively } from './prefs';

/**
 * 換頁時蓋住整個畫面的東西（布幕、鐵捲門、紙……）。樣式寫在自己那一款：
 * .veil-X[data-phase=in] 是蓋上來的動畫，[data-phase=out] 是退開；--x、--y 是手指按的地方。
 * 蓋滿的那一刻才真的換頁；動畫被瀏覽器暫停也一定會換。
 */
export function createVeil({ look, inside = '', cover, clear, before }: { look: string; inside?: string; cover: number; clear: number; /** 一按下去就做的事：聲音、換背景 */ before: (path: string) => void }): AroundNavHandler {
  let go: (() => void) | undefined, drop: (() => void) | undefined;
  return (navigate, path, options) => {
    before(new URL(path, location.href).pathname);
    if (!lively()) { go = undefined; navigate(path, options); return; }
    const flying = Boolean(go);
    go = () => navigate(path, options); // 還沒蓋滿又點了別頁，就改去後來點的那頁
    if (flying) return;
    drop?.();
    const veil = document.createElement('div'), fresh = performance.now() - finger.at < 1500;
    veil.className = `veil ${look}`; veil.ariaHidden = 'true'; veil.innerHTML = inside; veil.dataset.phase = 'in';
    veil.style.setProperty('--x', `${fresh ? finger.x : innerWidth / 2}px`); veil.style.setProperty('--y', `${fresh ? finger.y : innerHeight / 2}px`);
    document.body.append(veil);
    const timers = [setTimeout(() => {
      const next = go; go = undefined; next?.();
      requestAnimationFrame(() => requestAnimationFrame(() => { veil.dataset.phase = 'out'; })); // 等新的一頁排好再退開
      timers.push(setTimeout(() => drop?.(), clear + 80));
    }, cover)];
    drop = () => { timers.forEach(clearTimeout); veil.remove(); drop = undefined; };
  };
}
