import type { CSSProperties } from 'react';

/**
 * 捲到才排版，一百多張卡片切換條件時才不會卡住。
 * 量過的高度要記著，返回清單時才能捲回原來的位置。guess：還沒量過時先當成多高，換一款介面高度不同，所以一起當成代碼。
 */
const heights = new Map<string, number>();
const measure = new ResizeObserver(entries => entries.forEach(({ target, contentRect }) => heights.set((target as HTMLElement).dataset.paint!, contentRect.height)));
const watch = (card: HTMLElement | null) => { if (card) measure.observe(card); return () => { if (card) measure.unobserve(card); }; };

export function lazyPaint(id: string, guess: number) {
  const key = `${guess}:${id}`;
  return { ref: watch, 'data-paint': key, style: { contentVisibility: 'auto', containIntrinsicHeight: `auto ${heights.get(key) || guess}px` } as CSSProperties };
}
