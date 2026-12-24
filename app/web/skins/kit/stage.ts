import { theme } from '../../core/theme';
import { areaOf, type Area } from './areas';
import { brandColor } from './art';
import { lively, onLean, prefs } from './prefs';

export type View = {
  w: number; h: number; dark: boolean; brand: string; area: Area;
  /** 捲了幾個畫面高。 */ scroll: number;
  /** 滑鼠或體感的位置，-1 到 1，會慢慢跟上。 */ x: number; y: number;
  /** 正在播放錄音。 */ playing: boolean;
};
export type Scene = {
  /** 大小、深淺、主題色或所在的頁面變了：重新準備要用的圖。 */
  set?(view: View): void;
  /** 每一格。time 秒、step 這一格過了幾秒。 */
  draw(view: View, time: number, step: number): void;
  /** 手指按在哪裡。 */
  touch?(x: number, y: number): void;
  destroy?(): void;
};

/**
 * 整個網站後面會動的背景。省電的規則都在這裡：25 秒沒人碰放慢、90 秒停下，
 * 分頁在背景或被視窗蓋住就停，特效調少或手機設定減少動態時只畫一張不會動的。
 */
export function createStage(name: string, build: (box: HTMLElement) => Scene) {
  let refresh: ((path: string) => void) | undefined, here = '';
  /** 出發前就先換背景；從返回鍵過來的，到了再補換。 */
  const paintFor = (path: string) => { here = path; refresh?.(path); };
  const arrive = (path: string) => { if (here !== path) paintFor(path); };
  function mount() {
    const box = document.createElement('div');
    box.className = name; box.ariaHidden = 'true';
    document.body.prepend(box);
    const scene = build(box), off = new AbortController(), passive = { passive: true, signal: off.signal };
    here = location.pathname;
    const view: View = { w: innerWidth, h: innerHeight, dark: theme.get().dark, brand: brandColor(), area: areaOf(here), scroll: scrollY / innerHeight, x: 0, y: 0, playing: false };
    const aim = { x: 0, y: 0 };
    let frame = 0, last = 0, clock = 0, used = performance.now(), covered = false, skip = 0;
    const still = () => scene.draw(view, clock || 8, 0);
    const loop = (now: number) => {
      frame = 0;
      if (document.hidden || covered || !lively()) return;
      const idle = now - used;
      if (idle > 90_000 && !view.playing) return; // 停在最後那一格，碰一下就繼續
      frame = requestAnimationFrame(loop);
      if (idle > 25_000 && (skip = (skip + 1) % 4)) return;
      const step = Math.min(.05, (now - last) / 1000);
      last = now; clock += step;
      view.x += (aim.x - view.x) * Math.min(1, step * 5); view.y += (aim.y - view.y) * Math.min(1, step * 5);
      view.playing = document.documentElement.hasAttribute('data-playing');
      scene.draw(view, clock, step);
    };
    const run = () => { if (!frame && lively()) { last = performance.now(); frame = requestAnimationFrame(loop); } };
    const wake = () => { used = performance.now(); run(); };
    const set = () => { scene.set?.(view); if (!lively()) still(); run(); };
    refresh = path => { const area = areaOf(path); used = performance.now(); if (area !== view.area) { view.area = area; set(); } else run(); };
    addEventListener('pointermove', event => { if (event.pointerType === 'mouse') { aim.x = event.clientX / innerWidth * 2 - 1; aim.y = event.clientY / innerHeight * 2 - 1; } wake(); }, passive);
    addEventListener('pointerdown', event => { wake(); if (lively()) scene.touch?.(event.clientX, event.clientY); }, passive);
    addEventListener('scroll', () => { view.scroll = scrollY / innerHeight; wake(); if (!lively()) still(); }, passive);
    addEventListener('keydown', wake, passive);
    document.addEventListener('visibilitychange', wake, passive);
    // 手機的網址列收起來時高度會變一點點，不用重畫
    addEventListener('resize', () => { if (innerWidth === view.w && Math.abs(innerHeight - view.h) < 140) return; view.w = innerWidth; view.h = innerHeight; set(); }, passive);
    const lean = onLean((x, y) => { aim.x = x; aim.y = y; });
    const watch = new MutationObserver(() => { const now = Boolean(document.querySelector('dialog[open]')); if (now !== covered) { covered = now; if (!covered) wake(); } });
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'], childList: true });
    const stopTheme = theme.subscribe(() => requestAnimationFrame(() => { if (off.signal.aborted) return; view.dark = theme.get().dark; view.brand = brandColor(); set(); }));
    const stopPrefs = prefs.subscribe(() => { if (lively()) wake(); else still(); });
    set();
    return () => { off.abort(); cancelAnimationFrame(frame); lean(); watch.disconnect(); stopTheme(); stopPrefs(); scene.destroy?.(); box.remove(); refresh = undefined; };
  }
  return { mount, paintFor, arrive };
}

/** 蓋滿畫面、會自己調整解析度的畫布。most：最多幾倍解析度，背景不需要太細。 */
export function fullCanvas(box: HTMLElement, most = 1.5) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  box.append(canvas);
  return { canvas, pen, size(w: number, h: number) { const scale = Math.min(most, devicePixelRatio); canvas.width = w * scale; canvas.height = h * scale; pen.setTransform(scale, 0, 0, scale, 0, 0); return scale; } };
}
