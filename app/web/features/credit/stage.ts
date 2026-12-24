import { calm, lively } from '../../skins/kit/prefs';
import { make, type Scene } from './common';
import type { Dragon } from './pick';

const LOAD: Record<Dragon, () => Promise<{ default: (box: HTMLElement) => Scene }>> = {
  gold: () => import('./gold'), ink: () => import('./ink'), dust: () => import('./dust'), baby: () => import('./baby'), solid: () => import('./solid')
};
const FONTS = ['dragon-song', 'dragon-brush', 'dragon-round'];
/** 減少動態效果時：先動這幾秒讓龍出場，之後停住，摸到才再動。 */
const CALM_SECONDS = 3;

/**
 * 把一條龍放進 box：看得到才動，滑走、切到別的分頁就停，不耗電。
 * 直的滑是捲動頁面，橫的拖、點一下、抓住龍才是玩；丟出錯誤代表這台裝置畫不出來。
 */
export async function openStage(box: HTMLElement, id: Dragon, gone: () => boolean): Promise<() => void> {
  const [module] = await Promise.all([LOAD[id](), ...FONTS.map(font => document.fonts.load(`40px ${font}`, '杜').catch(() => []))]);
  if (gone()) return () => undefined;
  const room = make('div', 'credit-fill');
  room.style.pointerEvents = 'auto';
  box.append(room);
  let scene: Scene;
  try { scene = module.default(room); } catch (error) { room.remove(); throw error; }

  let frame = 0, last = 0, seen = false, budget = CALM_SECONDS;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const gap = now - last;
    if (!lively() && gap < 30) return; // 省電模式畫一半的格數就好
    last = now;
    const step = Math.min(.05, gap / 1000);
    if (calm() && (budget -= step) < 0) { stop(); return; }
    scene.frame(step);
  };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  const sync = () => { const want = seen && !document.hidden && (!calm() || budget > 0); if (want && !frame) { last = performance.now(); frame = requestAnimationFrame(loop); } else if (!want) stop(); };
  const wake = () => { budget = CALM_SECONDS * 2; sync(); };

  const fit = () => { const { clientWidth: w, clientHeight: h } = room; if (w && h) { scene.size(w, h); if (!frame) scene.frame(0); } };
  fit();
  const size = new ResizeObserver(fit), view = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; sync(); });
  size.observe(room); view.observe(room);

  const off = new AbortController(), on = { signal: off.signal };
  const at = (event: { clientX: number; clientY: number }): [number, number] => { const from = room.getBoundingClientRect(); return [event.clientX - from.left, event.clientY - from.top]; };
  // 手指剛放上來還不知道是要捲動還是要玩：動了、放開了、或按著不動才算開始
  let press: { x: number; y: number; at: number; held: boolean; wait: number } | null = null;
  const start = () => { if (!press || press.held) return; press.held = true; clearTimeout(press.wait); scene.down?.(press.x, press.y); };
  room.addEventListener('touchstart', event => { const touch = event.touches[0]; if (event.touches.length === 1 && scene.holds?.(...at(touch))) event.preventDefault(); }, { ...on, passive: false });
  room.addEventListener('pointerdown', event => {
    if (!event.isPrimary) return;
    wake();
    const [x, y] = at(event);
    press = { x, y, at: performance.now(), held: false, wait: 0 };
    if (event.pointerType === 'touch' && !scene.holds?.(x, y)) press.wait = window.setTimeout(start, 180); else { room.setPointerCapture(event.pointerId); start(); }
  }, on);
  room.addEventListener('pointermove', event => {
    const [x, y] = at(event);
    if (press && !press.held && Math.abs(x - press.x) > 6) start();
    if (!press || press.held) scene.move?.(x, y, Boolean(press));
  }, on);
  const end = (event: PointerEvent) => {
    if (!press) return;
    const [x, y] = at(event), done = event.type === 'pointerup', tap = done && performance.now() - press.at < 400 && Math.hypot(x - press.x, y - press.y) < 12;
    if (done) start(); else clearTimeout(press.wait);
    if (press.held) scene.up?.(x, y, tap);
    press = null;
  };
  room.addEventListener('pointerup', end, on); room.addEventListener('pointercancel', end, on);
  document.addEventListener('visibilitychange', sync, on);
  return () => { off.abort(); clearTimeout(press?.wait); stop(); size.disconnect(); view.disconnect(); scene.end?.(); room.remove(); };
}
