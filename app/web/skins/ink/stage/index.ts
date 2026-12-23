import { theme } from '../../../core/theme';
import { areaOf } from '../../kit/areas';
import { onLean } from '../../kit/prefs';
import { createLife } from './life';
import { createStage, type Rgb, type Stage } from './stage';

let stage: Stage | null = null;
let here = '';
/** 出發：換上那一頁的畫，從空白開始重新畫。 */
export function paintFor(path: string) { here = path; stage?.paint(areaOf(path)); }
/** 已經到了：從返回鍵過來的還沒換過，補換一次。 */
export function arrive(path: string) { if (here !== path) paintFor(path); }
/** 在畫上滴一滴墨。 */
export const inkDrop = (x: number, y: number, black: number, seal: number, width: number, force?: number) => stage?.drop(x, y, [black, seal], width, force);

/** #rrggbb → 0–1 的三個數字。 */
export const rgb = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255) as Rgb;
export const sealColor = () => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();

/** 把畫掛在整個網站後面：會自己畫出來的山水，和畫裡會動的東西。 */
export function mountStage(): () => void {
  const picture = document.createElement('canvas'), creatures = document.createElement('canvas');
  for (const canvas of [creatures, picture]) { canvas.className = 'ink-stage'; canvas.ariaHidden = 'true'; document.body.prepend(canvas); }
  const life = createLife(creatures), mine = stage = createStage(picture, life);
  if (!mine) { picture.remove(); creatures.remove(); return () => {}; }
  const off = new AbortController(), passive = { passive: true, signal: off.signal };
  const paint = () => { const { dark } = theme.get(), seal = sealColor(); mine.theme(rgb(seal), !dark); life.theme(dark, seal); };
  const unsubscribe = theme.subscribe(paint);
  paint();
  here = location.pathname;
  mine.scroll(scrollY / innerHeight);
  mine.paint(areaOf(here));

  // 手指劃過就留下筆跡：按得愈慢愈濃，劃得愈快愈淡。觸控捲動時 pointermove 會被瀏覽器收走，所以另外聽 touchmove
  let last: { x: number; y: number; at: number } | null = null;
  const draw = (x: number, y: number, mouse: boolean) => {
    const now = performance.now(), from = last;
    last = { x, y, at: now };
    life.touch(x, y, false);
    if (!from || now - from.at > 160) return;
    const far = Math.hypot(x - from.x, y - from.y);
    if (far < 2) { last = from; return; }
    const speed = far / Math.max(8, now - from.at);
    mine.ink([from.x, from.y], [x, y], [(mouse ? .07 : .15) / (1 + speed * .8), 0], (mouse ? 6 : 9) + Math.min(7, speed * 3));
  };
  addEventListener('pointermove', event => { if (event.pointerType === 'mouse') { mine.look(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2); draw(event.clientX, event.clientY, true); } }, passive);
  addEventListener('touchmove', event => { const touch = event.touches[0]; if (touch) draw(touch.clientX, touch.clientY, false); }, passive);
  addEventListener('pointerdown', event => { last = null; mine.wake(); life.touch(event.clientX, event.clientY, true); mine.drop(event.clientX, event.clientY, [.34, 0], 15, .9); }, passive);
  addEventListener('scroll', () => mine.scroll(scrollY / innerHeight), passive);
  let width = innerWidth, height = innerHeight;
  // 手機的網址列收起來時高度會變一點點，不用重畫
  addEventListener('resize', () => { if (innerWidth === width && Math.abs(innerHeight - height) < 140) return; width = innerWidth; height = innerHeight; mine.resize(); }, passive);
  const still = onLean(mine.look);
  // 視窗打開時背景被蓋住，不用畫
  const covered = new MutationObserver(() => mine.pause(Boolean(document.querySelector('dialog[open]'))));
  covered.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'], childList: true });
  return () => { off.abort(); still(); covered.disconnect(); unsubscribe(); mine.destroy(); picture.remove(); creatures.remove(); if (stage === mine) stage = null; };
}
