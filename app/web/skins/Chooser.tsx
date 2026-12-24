import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cx } from '../ui';
import { toast } from '../ui/feedback';
import { SKINS } from './registry';
import { chooseSkin } from './runtime';
import { SkinPreview } from './SkinPreview';
import './chooser.css';

const LAST = SKINS.length - 1;

/** 全螢幕選介面：左右滑，整頁不會上下捲。登記幾款就列幾款，不用改這裡。start：先看哪一款（有新的就先看新的）。 */
export default function Chooser({ start }: { start?: string }) {
  const dialog = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), stage = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState(''), [at, setAt] = useState(() => Math.max(0, SKINS.findIndex(({ id }) => id === start)));
  /** 寬螢幕放得下全部：並排，不用滑。 */
  const [fits, setFits] = useState(false);
  const go = (index: number) => setAt(Math.max(0, Math.min(LAST, index)));
  const open = () => { dialog.current!.showModal(); title.current!.focus({ preventScroll: true }); };
  useLayoutEffect(open, []);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([{ contentRect }]) => setFits(LAST < 3 && contentRect.width >= 56 * parseFloat(getComputedStyle(document.documentElement).fontSize)));
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const { style } = document.documentElement, before = style.overflow;
    style.overflow = 'hidden';
    return () => { style.overflow = before; };
  }, []);

  // 自己處理拖曳，不用瀏覽器的捲動對齊：那個要滑超過半張才會換，輕輕一撥會彈回去
  const drag = useRef({ x: 0, by: 0, on: false, slid: false });
  const down = (event: PointerEvent) => { drag.current = { x: event.clientX, by: 0, on: event.isPrimary && event.button === 0 && !fits, slid: false }; };
  const move = (event: PointerEvent) => {
    const my = drag.current, by = event.clientX - my.x;
    if (!my.on || (!my.slid && Math.abs(by) < 8)) return;
    if (!my.slid) { my.slid = true; row.current!.setPointerCapture(event.pointerId); row.current!.dataset.drag = ''; }
    my.by = by;
    const edge = (at === 0 && by > 0) || (at === LAST && by < 0); // 到底了：拉得動一點點，放開彈回來
    row.current!.style.setProperty('--drag', `${edge ? by * .3 : by}px`);
  };
  const up = () => {
    const my = drag.current;
    my.on = false;
    delete row.current!.dataset.drag;
    row.current!.style.removeProperty('--drag');
    if (Math.abs(my.by) > 32) go(at + (my.by < 0 ? 1 : -1));
  };
  const key = (event: KeyboardEvent) => { if (event.key === 'ArrowLeft') go(at - 1); if (event.key === 'ArrowRight') go(at + 1); };

  const choose = async (id: string) => {
    if (picked) return;
    setPicked(id);
    try { await chooseSkin(id); } catch { setPicked(''); toast.error('這一款沒有下載成功，請再按一次'); }
  };
  const tap = (index: number, id: string) => {
    if (drag.current.slid) return; // 剛剛是在滑，不是在按
    if (index !== at && !fits) go(index); else void choose(id); // 點到旁邊露出一角的那張，是想看它，不是要選它
  };
  return (
    // 一定要選：按返回鍵或 Esc 不會關掉，瀏覽器硬關也會再打開
    <dialog ref={dialog} aria-labelledby="chooser-title" className="chooser dark" onKeyDown={key} onCancel={event => event.preventDefault()} onClose={() => dialog.current && open()}>
      <h1 ref={title} id="chooser-title" tabIndex={-1} className="chooser-title">你喜歡哪一種介面？</h1>
      <div ref={stage} className={cx('chooser-stage', fits && 'chooser-fits')}>
        <div ref={row} className="chooser-row" style={{ '--at': at } as React.CSSProperties} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {SKINS.map((item, i) => (
            <button key={item.id} type="button" onClick={() => tap(i, item.id)} onFocus={event => { if (event.currentTarget.matches(':focus-visible')) go(i); }} style={{ '--i': i } as React.CSSProperties}
              className={cx('chooser-card', i === at && 'chooser-front', picked === item.id && 'chooser-picked', picked && picked !== item.id && 'chooser-other')}>
              <SkinPreview info={item} />
              <b className="chooser-name">{item.name}</b>
              <span className="chooser-go">{picked === item.id ? '準備中…' : '用這一款'}</span>
            </button>
          ))}
        </div>
        {!fits && <><button type="button" aria-label="上一款" disabled={at === 0} onClick={() => go(at - 1)} className="chooser-arrow left-3"><ChevronLeft className="size-7" aria-hidden /></button>
          <button type="button" aria-label="下一款" disabled={at === LAST} onClick={() => go(at + 1)} className="chooser-arrow right-3"><ChevronRight className="size-7" aria-hidden /></button></>}
      </div>
      <div className={cx('chooser-dots', fits && 'invisible')} aria-hidden>{SKINS.map(({ id }, i) => <i key={id} className={cx(i === at && 'chooser-dot-on')} />)}</div>
    </dialog>
  );
}
