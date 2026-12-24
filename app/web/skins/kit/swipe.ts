import { useRef, type MouseEvent, type PointerEvent } from 'react';

/**
 * 左右撥一下就換一個。手指拖的時候把距離寫進 --drag（px），放開後呼叫 onStep(1 或 -1)。
 * 不用瀏覽器的捲動對齊：那個要滑超過半張才會換。上下捲動照常。元素要有 touch-action: pan-y。
 */
export function useSwipe({ onStep, edge, enough = 32 }: { onStep: (step: 1 | -1) => void; /** 這個方向已經到底了：只拉得動一點點 */ edge?: (step: 1 | -1) => boolean; enough?: number }) {
  const my = useRef({ x: 0, by: 0, on: false, slid: false });
  const down = (event: PointerEvent<HTMLElement>) => { my.current = { x: event.clientX, by: 0, on: event.isPrimary && event.button === 0, slid: false }; };
  const move = (event: PointerEvent<HTMLElement>) => {
    const state = my.current, by = event.clientX - state.x;
    if (!state.on || (!state.slid && Math.abs(by) < 8)) return;
    if (!state.slid) { state.slid = true; event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.dataset.drag = ''; }
    state.by = by;
    event.currentTarget.style.setProperty('--drag', `${(edge?.(by < 0 ? 1 : -1) ? by * .3 : by).toFixed(1)}px`);
  };
  const up = (event: PointerEvent<HTMLElement>) => {
    const { by } = my.current;
    my.current.on = false;
    delete event.currentTarget.dataset.drag;
    event.currentTarget.style.removeProperty('--drag');
    if (Math.abs(by) > enough) onStep(by < 0 ? 1 : -1);
  };
  return {
    /** 剛剛是在滑，不是在按。 */ slid: () => my.current.slid,
    swipe: { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onDragStart: (event: { preventDefault(): void }) => event.preventDefault(), onClickCapture: (event: MouseEvent) => { if (my.current.slid && event.isTrusted) { event.preventDefault(); event.stopPropagation(); } } }
  };
}
