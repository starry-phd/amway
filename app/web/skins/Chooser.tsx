import { ChevronLeft, ChevronRight, Dices } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type WheelEvent } from 'react';
import { deal, dealt, shuffled, turns } from '../core/shuffle';
import { saved } from '../core/store';
import { useAuthor } from '../features/credit/open';
import { cx } from '../ui';
import { toast } from '../ui/feedback';
import { SKINS } from './registry';
import { chooseSkin, RANDOM } from './runtime';
import { SkinPreview } from './SkinPreview';
import './chooser.css';

/** 介面每次出現的順序都不一樣。排第一的最顯眼，所以八款輪流，不會連續兩次都是同一款。 */
const FIRSTS = 'echo_skin_firsts', IDS = SKINS.map(({ id }) => id);
function order() {
  const first = deal(IDS, turns(FIRSTS));
  return shuffled(SKINS).sort((a, b) => Number(b.id === first) - Number(a.id === first));
}
/** 最後一張固定是 App 作者資訊。 */
const AUTHOR = 'author';
const cards = () => [
  ...order().map(info => ({ id: info.id, name: info.name, go: '用這一款', art: <SkinPreview info={info} /> })),
  { id: AUTHOR, name: 'App 作者資訊', go: '打開來看', art: <span aria-hidden className="skin-preview author-cover">{[0, 1, 2, 3, 4].map(i => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</span> }
];
const LAST = SKINS.length;
/** 前後幾張要先畫好；再遠的在畫面外，不畫，舊手機才不會卡。 */
const NEAR = 3;

/** 全螢幕選介面：左右滑，整頁不會上下捲。登記幾款就列幾款，不用改這裡。start：先看哪一款（有新的就先看新的）。 */
export default function Chooser({ start }: { start?: string }) {
  const dialog = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null), row = useRef<HTMLDivElement>(null);
  const author = useAuthor();
  const [list] = useState(cards);
  const [picked, setPicked] = useState(''), [first] = useState(() => Math.max(0, list.findIndex(({ id }) => id === start))), [at, setAt] = useState(first);
  const go = (index: number) => setAt(Math.max(0, Math.min(LAST, index)));
  const open = () => { dialog.current!.showModal(); title.current!.focus({ preventScroll: true }); };
  useLayoutEffect(open, []);
  // 真的出現在畫面上才算輪過；預覽還在下載時 React 會重算好幾次順序
  useEffect(() => { saved.set(FIRSTS, dealt(IDS, turns(FIRSTS), list[0].id)); }, []);
  useEffect(() => {
    // 桌機替捲軸預留的那一條也要蓋掉，右邊才不會露出一條縫
    const { style } = document.documentElement, before = { overflow: style.overflow, scrollbarGutter: style.scrollbarGutter };
    Object.assign(style, { overflow: 'hidden', scrollbarGutter: 'auto' });
    return () => { Object.assign(style, before); };
  }, []);

  // 自己處理拖曳，不用瀏覽器的捲動對齊：那個要滑超過半張才會換，輕輕一撥會彈回去
  const drag = useRef({ x: 0, by: 0, on: false, slid: false });
  const down = (event: PointerEvent) => { drag.current = { x: event.clientX, by: 0, on: event.isPrimary && event.button === 0, slid: false }; };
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
  // 滑鼠滾輪、觸控板：一次換一張，不會一滾就飛到最後
  const rolled = useRef(0);
  const wheel = (event: WheelEvent) => {
    const by = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (event.ctrlKey || Math.abs(by) < 8 || event.timeStamp - rolled.current < 320) return;
    rolled.current = event.timeStamp; go(at + Math.sign(by));
  };
  const key = (event: KeyboardEvent) => { if (event.key === 'ArrowLeft') go(at - 1); if (event.key === 'ArrowRight') go(at + 1); };

  const choose = async (id: string) => {
    if (picked) return;
    setPicked(id);
    try { await chooseSkin(id); } catch { setPicked(''); toast.error('這一款沒有下載成功，請再按一次'); }
  };
  const tap = (event: MouseEvent<HTMLElement>, index: number, id: string) => {
    if (drag.current.slid) return; // 剛剛是在滑，不是在按
    if (index !== at) go(index); // 點到旁邊露出一角的那張，是想看它，不是要選它
    else if (id === AUTHOR) { if (!picked) void author.open(event); }
    else void choose(id);
  };
  return <>
    {/* 一定要選：按返回鍵或 Esc 不會關掉，瀏覽器硬關也會再打開 */}
    <dialog ref={dialog} aria-labelledby="chooser-title" className="chooser dark" onKeyDown={key} onCancel={event => event.preventDefault()} onClose={() => dialog.current && open()}>
      <h1 ref={title} id="chooser-title" tabIndex={-1} className="chooser-title">你喜歡哪一種介面？</h1>
      <div className="chooser-stage" onWheel={wheel}>
        <div ref={row} className="chooser-row" style={{ '--at': at } as React.CSSProperties} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {list.map((item, i) => (
            <button key={item.id} type="button" onClick={event => tap(event, i, item.id)} onFocus={event => { if (event.currentTarget.matches(':focus-visible')) go(i); }} style={{ '--i': Math.abs(i - first) } as React.CSSProperties}
              className={cx('chooser-card', i === at && 'chooser-front', picked === item.id && 'chooser-picked', picked && picked !== item.id && 'chooser-other')}>
              {Math.abs(i - at) <= NEAR ? item.art : <span className="skin-preview" />}
              <b className="chooser-name">{item.name}</b>
              <span className="chooser-go">{picked === item.id ? '準備中…' : item.go}</span>
            </button>
          ))}
        </div>
        <button type="button" aria-label="上一張" disabled={at === 0} onClick={() => go(at - 1)} className="chooser-arrow left-3"><ChevronLeft className="size-7" aria-hidden /></button>
        <button type="button" aria-label="下一張" disabled={at === LAST} onClick={() => go(at + 1)} className="chooser-arrow right-3"><ChevronRight className="size-7" aria-hidden /></button>
      </div>
      <div className="chooser-dots" aria-hidden>{list.map(({ id }, i) => <i key={id} className={cx(i === at && 'chooser-dot-on')} />)}</div>
      <button type="button" onClick={() => void choose(RANDOM)} className="chooser-random"><Dices aria-hidden />{picked === RANDOM ? '準備中…' : '每次隨機換一款'}</button>
    </dialog>
    {author.screen}
  </>;
}
