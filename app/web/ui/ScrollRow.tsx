import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';

/**
 * 一排放不下就左右移動。手機用手指滑；電腦可以按住滑鼠拖，或按兩邊的箭頭（還有東西才出現）。
 * className 給外框（邊界），row 給裡面那一排（間距）。外框固定 min-w-0：放在 grid、flex 裡才不會被內容撐開，撐開了就不會捲。
 */
export function ScrollRow({ children, className = '', row = '', role, label }: { children: ReactNode; className?: string; row?: string; role?: 'navigation' | 'group' | 'tablist'; label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const check = useCallback(() => {
    if (!box.current) return; // 換頁的瞬間，大小改變的通知可能比清理早一步
    const { scrollLeft, clientWidth, scrollWidth } = box.current;
    const left = scrollLeft > 4, right = scrollLeft + clientWidth < scrollWidth - 4;
    setMore(now => now.left === left && now.right === right ? now : { left, right });
  }, []);
  useEffect(check);
  useEffect(() => {
    const size = new ResizeObserver(check);
    size.observe(box.current!);
    return () => size.disconnect();
  }, [check]);

  const down = (event: PointerEvent) => {
    drag.current = event.pointerType === 'mouse' && event.button === 0 && (more.left || more.right) ? { x: event.clientX, from: box.current!.scrollLeft, moved: false } : null;
  };
  const move = (event: PointerEvent) => {
    const start = drag.current;
    if (!start || !event.buttons) return;
    const distance = event.clientX - start.x;
    if (!start.moved && Math.abs(distance) < 6) return;
    if (!start.moved) { start.moved = true; box.current!.setPointerCapture(event.pointerId); }
    box.current!.scrollLeft = start.from - distance;
  };
  const arrow = (step: 1 | -1) => (
    // 按箭頭不搶走輸入框的游標
    <button type="button" tabIndex={-1} aria-label={step < 0 ? '往左看' : '往右看'} onPointerDown={event => event.preventDefault()}
      onClick={() => box.current!.scrollBy({ left: step * box.current!.clientWidth * .75, behavior: 'smooth' })}
      className={`absolute top-1/2 z-10 hidden size-10 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface text-brand-ink shadow-float transition hover:border-brand active:scale-90 pointer-fine:grid ${step < 0 ? 'left-1.5' : 'right-1.5'}`}>
      {step < 0 ? <ChevronLeft className="size-6" aria-hidden /> : <ChevronRight className="size-6" aria-hidden />}
    </button>
  );
  return (
    <div className={`relative min-w-0 ${className}`}>
      <div ref={box} role={role} aria-label={label} className={`scroll-row ${row}`} onScroll={check} onPointerDown={down} onPointerMove={move} onDragStart={event => event.preventDefault()}
        // 拖完放開不算按到
        onClickCapture={event => { if (drag.current?.moved) { event.preventDefault(); event.stopPropagation(); } drag.current = null; }}>
        {children}
      </div>
      {more.left && arrow(-1)}
      {more.right && arrow(1)}
    </div>
  );
}
