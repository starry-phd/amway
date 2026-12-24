import { useEffect, useState } from 'react';

/** 捲多少才算「往下看」或「往回捲」。手指停下來時的小晃動不算。 */
const STEP = 24;
export type Tuck = { tucked: boolean; /** 這個方向走到最遠的地方 */ edge: number };

/** 往下捲就收起來，往回捲或回到頂端就放回來。 */
export function follow({ tucked, edge }: Tuck, y: number): Tuck {
  if (y < 8) return { tucked: false, edge: y };
  const far = tucked ? Math.max(edge, y) : Math.min(edge, y);
  return Math.abs(y - far) > STEP ? { tucked: !tucked, edge: y } : { tucked, edge: far };
}

/** 手機捲到底會彈一下，超出範圍的不算。 */
const place = () => Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));

/** 播放列現在要不要收到選單後面。換了一場一定先放出來；stay 回傳 true 時先不收。 */
export function useTuck(track: string | undefined, stay: () => boolean): [tucked: boolean, open: () => void] {
  const [tucked, setTucked] = useState(false), [open, setOpen] = useState(() => () => {});
  useEffect(() => {
    let now: Tuck = { tucked: false, edge: place() }, last = now.edge, tall = document.documentElement.scrollHeight;
    const go = (next: Tuck) => { now = next; setTucked(next.tucked); };
    const scrolled = () => {
      const y = place(), moved = y - last, height = document.documentElement.scrollHeight;
      last = y;
      // 清單邊捲邊長高時，瀏覽器會自己調整位置，那不是使用者捲的
      if (height !== tall) { tall = height; now = { ...now, edge: now.edge + moved }; return; }
      const next = follow(now, y);
      go(next.tucked && !now.tucked && stay() ? { tucked: false, edge: next.edge } : next);
    };
    go(now);
    setOpen(() => () => go({ tucked: false, edge: place() }));
    addEventListener('scroll', scrolled, { passive: true });
    return () => removeEventListener('scroll', scrolled);
  }, [track]);
  return [tucked, open];
}
