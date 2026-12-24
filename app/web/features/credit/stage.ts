import { calm, lively } from '../../skins/kit/prefs';
import { make, type Scene } from './common';

export type Dragon = 'gold' | 'ink' | 'dust' | 'baby' | 'solid';

const LOAD: Record<Dragon, () => Promise<{ default: (box: HTMLElement) => Scene }>> = {
  gold: () => import('./gold'), ink: () => import('./ink'), dust: () => import('./dust'), baby: () => import('./baby'), solid: () => import('./solid')
};
const FONTS = ['dragon-song', 'dragon-brush', 'dragon-round'];
/** 減少動態效果時：先動這幾秒讓龍出場，之後停住，摸到才再動。 */
const CALM_SECONDS = 3;

/** 把一條龍放進 box。切到別的分頁就停，不耗電。丟出錯誤代表這台裝置畫不出來。 */
export async function openStage(box: HTMLElement, id: Dragon, gone: () => boolean): Promise<() => void> {
  const [module] = await Promise.all([LOAD[id](), ...FONTS.map(font => document.fonts.load(`40px ${font}`, '杜').catch(() => []))]);
  if (gone()) return () => undefined;
  const room = make('div', 'credit-fill');
  room.style.pointerEvents = 'auto';
  box.append(room);
  let scene: Scene;
  try { scene = module.default(room); } catch (error) { room.remove(); throw error; }

  let frame = 0, last = 0, budget = CALM_SECONDS;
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
  const sync = () => { const want = !document.hidden && (!calm() || budget > 0); if (want && !frame) { last = performance.now(); frame = requestAnimationFrame(loop); } else if (!want) stop(); };
  const wake = () => { budget = CALM_SECONDS * 2; sync(); };

  const fit = () => { const { clientWidth: w, clientHeight: h } = room; if (w && h) { scene.size(w, h); if (!frame) scene.frame(0); } };
  fit();
  const size = new ResizeObserver(fit);
  size.observe(room);
  sync();

  const off = new AbortController(), on = { signal: off.signal };
  const at = (event: { clientX: number; clientY: number }): [number, number] => { const from = room.getBoundingClientRect(); return [event.clientX - from.left, event.clientY - from.top]; };
  let press: { x: number; y: number; at: number } | null = null;
  room.addEventListener('pointerdown', event => {
    if (!event.isPrimary) return;
    const [x, y] = at(event);
    press = { x, y, at: performance.now() };
    room.setPointerCapture(event.pointerId);
    wake();
    scene.down?.(x, y);
  }, on);
  room.addEventListener('pointermove', event => { if (event.isPrimary) scene.move?.(...at(event), Boolean(press)); }, on);
  const end = (event: PointerEvent) => {
    if (!press || !event.isPrimary) return;
    const [x, y] = at(event);
    scene.up?.(x, y, event.type === 'pointerup' && performance.now() - press.at < 400 && Math.hypot(x - press.x, y - press.y) < 12);
    press = null;
  };
  room.addEventListener('pointerup', end, on); room.addEventListener('pointercancel', end, on);
  document.addEventListener('visibilitychange', sync, on);
  return () => { off.abort(); stop(); size.disconnect(); scene.end?.(); room.remove(); };
}
