import { lively } from './prefs';

/**
 * 第一次捲到畫面裡的東西會有一次出場動畫（掛軸放下來、票券撕開）：加上 look 這個類別，例如 ink-in。
 * 每樣東西這次停留期間只演一次，來回捲動不會一直重播。沒有這個功能的瀏覽器就直接顯示。
 */
const done = new Set<string>();
let watcher: IntersectionObserver | null = null;
const names = new WeakMap<Element, [name: string, look: string]>();
export function appear(id: string, look: string) {
  const name = `${look} ${id}`;
  return (element: HTMLElement | null) => {
    if (!element || done.has(name) || !lively() || typeof IntersectionObserver === 'undefined') return;
    watcher ||= new IntersectionObserver(entries => {
      let order = 0;
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        const box = target as HTMLElement, [key, className] = names.get(target)!;
        done.add(key); watcher!.unobserve(target);
        box.style.setProperty('--wait', `${Math.min(6, order++) * .08}s`); // 同時進來的，一張接一張
        box.classList.add(className);
        setTimeout(() => box.classList.remove(className), 2200); // 演完就拿掉，不留著吃效能
      }
    }, { rootMargin: '0px 0px -4% 0px' });
    names.set(element, [name, look]);
    watcher.observe(element);
  };
}
