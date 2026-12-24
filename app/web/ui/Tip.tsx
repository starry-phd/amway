import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cue } from '../skins/cue';

/**
 * 迷你驚嘆號：功能的說明都收在這裡，點了才在最上層浮出小視窗。
 * 只放「這是做什麼的」；金額、剩下幾次、錯誤這種現在就要知道的事，要直接寫在畫面上。
 */
export function Tip({ children, about, className }: { children: ReactNode; /** 這是哪一項的說明，給螢幕報讀用 */ about: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const box = bubble.current, from = button.current;
    if (!open || !box || !from) return;
    box.showPopover?.();
    const dot = from.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = box, edge = 10, gap = 12;
    const left = Math.max(edge, Math.min(dot.left + dot.width / 2 - w / 2, document.documentElement.clientWidth - w - edge));
    const below = dot.bottom + gap + h < innerHeight - edge || dot.top < innerHeight - dot.bottom;
    box.style.left = `${left}px`;
    box.style.top = `${Math.max(edge, below ? dot.bottom + gap : dot.top - gap - h)}px`;
    box.style.setProperty('--arrow', `${Math.max(18, Math.min(dot.left + dot.width / 2 - left, w - 18))}px`);
    box.dataset.side = below ? 'below' : 'above';
  }, [open]);

  // 點別的地方、捲動、按 Esc 都會收起來
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (event: Event) => { const target = event.target as Node; if (!bubble.current?.contains(target) && !button.current?.contains(target)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } };
    addEventListener('pointerdown', outside, true);
    addEventListener('scroll', outside, true);
    addEventListener('resize', close);
    addEventListener('keydown', escape, true);
    return () => { removeEventListener('pointerdown', outside, true); removeEventListener('scroll', outside, true); removeEventListener('resize', close); removeEventListener('keydown', escape, true); };
  }, [open]);

  return (
    // 放在開關或按鈕旁邊時，點說明不能連帶動到它
    <span className={className ? `ui-tip-box ${className}` : 'ui-tip-box'} onClick={event => { event.preventDefault(); event.stopPropagation(); }}>
      <button ref={button} type="button" className="ui-tip" aria-label={`${about}的說明`} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { if (!open) cue('tick'); setOpen(!open); }}><span aria-hidden>!</span></button>
      {open && <span ref={bubble} id={id} popover="manual" role="status" className="ui-tip-bubble">{children}</span>}
    </span>
  );
}
