import { useLayoutEffect, type RefObject } from 'react';

const GAP = 8;
/**
 * 答案面板多高，要看字級和標題長短；抽到的卡片會自動讓到面板上方，真的放不下才縮小。
 * 會被移動的卡片標 data-prize；卡片外面還有光芒的，再用 data-prize-part 標出不能被蓋住的部分。
 * 面板上緣是漸層的，卡片可以伸進去到第一行字；是一塊實心板子的，在 CSS 寫 --lip: 0。畫面頂端有布幕的，用 --roof 寫它垂下來幾 rem。
 */
export function useFit(panel: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const box = panel.current, room = box?.closest('dialog'), card = room?.querySelector<HTMLElement>('[data-prize]');
    if (!box || !room || !card) return;
    const parts = [...card.querySelectorAll('[data-prize-part]')];
    const edges = () => { const all = (parts.length ? parts : [card]).map(part => part.getBoundingClientRect()).filter(({ height }) => height); return { top: Math.min(...all.map(r => r.top)), bottom: Math.max(...all.map(r => r.bottom)), left: Math.min(...all.map(r => r.left)), right: Math.max(...all.map(r => r.right)) }; };
    const fit = (smooth: boolean) => {
      const { translate, scale } = getComputedStyle(card);
      card.style.translate = card.style.scale = '';
      const now = edges(), from = room.getBoundingClientRect(), look = getComputedStyle(box), inside = look.getPropertyValue('--lip').trim() === '0' ? 0 : (box.firstElementChild as HTMLElement).offsetTop;
      const roof = from.top + GAP + (parseFloat(look.getPropertyValue('--roof')) || 0) * parseFloat(getComputedStyle(document.documentElement).fontSize);
      const floor = from.top + box.offsetTop + inside - GAP, left = from.left + box.offsetLeft;
      if (now.bottom > floor && now.right > left && now.left < left + box.offsetWidth) { // 手機橫放時面板在旁邊，不用讓
        card.style.scale = String(Math.min(1, (floor - roof) / (now.bottom - now.top)));
        card.style.translate = `0 ${floor - edges().bottom}px`;
      }
      if (smooth && card.style.translate) card.animate([{ translate, scale }, { translate: card.style.translate, scale: card.style.scale }], { duration: 450, easing: 'cubic-bezier(.2, .9, .2, 1)' });
    };
    fit(true);
    let over = false;
    const again = () => { if (!over) fit(false); };
    void Promise.allSettled(card.getAnimations({ subtree: true }).filter(({ effect }) => Number.isFinite(Number(effect?.getComputedTiming().endTime))).map(({ finished }) => finished)).then(again);
    const size = new ResizeObserver(again);
    size.observe(box); size.observe(room);
    return () => { over = true; size.disconnect(); };
  }, [panel]);
}
