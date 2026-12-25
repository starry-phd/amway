import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

/** 放不下的一行字慢慢左右移動，整句都看得到；放得下、省電或減少動態時就不動，照平常用「…」收尾。 */
export function Sliding({ children }: { children: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(0);
  useLayoutEffect(() => {
    const line = box.current!;
    const measure = () => setOver(Math.max(0, (line.firstElementChild as HTMLElement).offsetWidth - line.clientWidth));
    const watch = new ResizeObserver(measure);
    watch.observe(line);
    measure();
    void document.fonts?.ready.then(measure);
    return () => watch.disconnect();
  }, [children]);
  return <span ref={box} className="sliding block truncate" data-over={over > 2 || undefined} style={{ '--over': `${-over}px`, '--time': `${Math.round(5 + over / 18)}s` } as CSSProperties}><span>{children}</span></span>;
}
