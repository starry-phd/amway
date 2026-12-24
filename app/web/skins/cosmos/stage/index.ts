import { theme, PALETTES } from '../../../core/theme';
import { areaOf } from '../../kit/areas';
import { onLean } from '../../kit/prefs';
import { createStage, type Stage } from './stage';

let stage: Stage = null;

let here = '';
/** 出發：曲速飛到那一頁所在的區域。 */
export function warpTo(path: string) { here = path; stage?.warp(areaOf(path)); }
/** 已經到了：從返回鍵過來的還沒飛過，補飛一次。 */
export function arrive(path: string) { if (here !== path) warpTo(path); }

/** 把銀河鋪在整個網站後面。 */
export function mountStage(): () => void {
  const canvas = document.createElement('canvas');
  canvas.className = 'cosmos-stage';
  canvas.ariaHidden = 'true';
  document.body.prepend(canvas);
  stage = createStage(canvas);
  if (!stage) { canvas.remove(); return () => {}; }
  const mine = stage, off = new AbortController(), passive = { passive: true, signal: off.signal };
  const paint = () => mine.theme(PALETTES.find(([id]) => id === theme.get().palette)?.[2] || PALETTES[0][2], !theme.get().dark);
  paint();
  here = location.pathname;
  mine.jump(areaOf(here));
  mine.scroll(scrollY / innerHeight);
  addEventListener('pointermove', event => { if (event.pointerType === 'mouse') mine.look(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2); }, passive);
  addEventListener('scroll', () => mine.scroll(scrollY / innerHeight), passive);
  addEventListener('pointerdown', mine.wake, passive);
  addEventListener('resize', mine.resize, passive);
  const still = onLean(mine.look);
  // 視窗打開時背景被蓋住，不用畫
  const covered = new MutationObserver(() => mine.pause(Boolean(document.querySelector('dialog[open]'))));
  covered.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'], childList: true });
  const unsubscribe = theme.subscribe(paint);
  return () => { off.abort(); still(); covered.disconnect(); unsubscribe(); mine.destroy(); canvas.remove(); if (stage === mine) stage = null; };
}
