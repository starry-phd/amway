import { theme } from '../../core/theme';
import type { CueDetail, CueName } from '../cue';
import { later, mountFeel } from './feel';

/** 有手感的款式一套用就要做的事：主題色代碼（樣式用得到）、聲音、背景、晚點先下載召喚。 */
export function mountSkin({ react, touched, stage, prepare, extra = [] }: { react: (name: CueName, detail: CueDetail) => void; touched?: (x: number, y: number) => void; stage: () => () => void; prepare: () => void; extra?: (() => () => void)[] }) {
  return () => {
    const root = document.documentElement, palette = () => { root.dataset.palette = theme.get().palette; };
    palette();
    const stops = [theme.subscribe(palette), mountFeel({ react, touched }), stage(), later(prepare), ...extra.map(run => run())];
    return () => { stops.forEach(stop => stop()); delete root.dataset.palette; };
  };
}

/** 手指按下去的那一點，冒出一個用完就收掉的小東西。視窗開著也看得到。 */
export function dropMark(look: string, x: number, y: number, ms = 640) {
  const dot = document.createElement('span');
  dot.className = look; dot.popover = 'manual'; dot.ariaHidden = 'true';
  dot.style.left = `${x}px`; dot.style.top = `${y}px`;
  document.body.append(dot);
  dot.showPopover?.();
  setTimeout(() => dot.remove(), ms);
}
