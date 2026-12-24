import { player } from '../../player/engine';
import { cue, onCue, type CueDetail, type CueName } from '../cue';
import { lively, prefs } from './prefs';

/** 手指最後碰到的地方：愛心、墨點從那裡噴出來。 */
export const finger = { x: innerWidth / 2, y: innerHeight / 2, at: 0 };
const TAPPABLE = 'button, a[href], [role=button], [role=menuitem], summary, label, select';

/**
 * 有手感的款式共用：每個按鈕都有輕輕的一聲、畫面說發生了什麼就做出反應、自己按的播放暫停才出聲。
 * react 收到所有事件；touched 是按到可以按的東西的那一刻。<html> 上會有 data-lite（特效調少）和 data-playing。
 */
export function mountFeel({ react, touched }: { react: (name: CueName, detail: CueDetail) => void; touched?: (x: number, y: number) => void }): () => void {
  const root = document.documentElement, off = new AbortController(), options = { capture: true, passive: true, signal: off.signal };
  const hit = (event: Event) => { const target = event.target as Element | null; return target?.closest?.(TAPPABLE) && !target.closest('[data-silent]'); };
  let tap = 0;
  addEventListener('pointerdown', event => { Object.assign(finger, { x: event.clientX, y: event.clientY, at: performance.now() }); if (touched && event.isPrimary && hit(event)) touched(event.clientX, event.clientY); }, options);
  // 如果那個按鈕自己有更特別的聲音，就不重複
  addEventListener('click', event => { if (event.isTrusted && hit(event) && !tap) tap = window.setTimeout(() => { tap = 0; react('tap', {}); }); }, options);
  const stopCues = onCue((name, detail) => { clearTimeout(tap); tap = 0; react(name, detail); });
  let status = player.get().status;
  const stopPlayer = player.subscribe(() => {
    const now = player.get().status;
    if (now === status) return;
    const mine = performance.now() - finger.at < 4000; // 自己按的才有音效，鎖定畫面或自動下一場不出聲
    if (mine && now === 'playing') cue('play');
    if (mine && now === 'paused' && status === 'playing') cue('pause');
    status = now;
    root.toggleAttribute('data-playing', now === 'playing');
  });
  const effects = () => root.toggleAttribute('data-lite', !lively());
  effects();
  const stopPrefs = prefs.subscribe(effects);
  return () => { off.abort(); clearTimeout(tap); stopCues(); stopPlayer(); stopPrefs(); root.removeAttribute('data-lite'); root.removeAttribute('data-playing'); };
}

/** 晚一點才下載的東西：首頁都好了、使用者也沒開省流量才先抓。 */
export function later(run: () => void, ms = 6000) {
  const timer = setTimeout(() => { if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) run(); }, ms);
  return () => clearTimeout(timer);
}
