import { lively } from '../kit/prefs';

/**
 * 第一次捲到畫面裡的東西會有一次出場動畫（掛軸放下來、照片被墨染出來）：加上 ink-in 這個類別。
 * 每樣東西這次停留期間只演一次，來回捲動不會一直重播。沒有這個功能的瀏覽器就直接顯示。
 */
const done = new Set<string>();
let watcher: IntersectionObserver | null = null;
const names = new WeakMap<Element, string>();
export function appear(name: string) {
  return (element: HTMLElement | null) => {
    if (!element || done.has(name) || !lively() || typeof IntersectionObserver === 'undefined') return;
    watcher ||= new IntersectionObserver(entries => {
      let order = 0;
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        const box = target as HTMLElement;
        done.add(names.get(target)!); watcher!.unobserve(target);
        box.style.setProperty('--wait', `${Math.min(6, order++) * .08}s`); // 同時進來的，一張接一張
        box.classList.add('ink-in');
        setTimeout(() => box.classList.remove('ink-in'), 2200); // 演完就拿掉，不留著吃效能
      }
    }, { rootMargin: '0px 0px -4% 0px' });
    names.set(element, name);
    watcher.observe(element);
  };
}
