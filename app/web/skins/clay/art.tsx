import { useEffect, useLayoutEffect, useRef } from 'react';
import type { DockItem } from '../kit/dock';
import { cx } from '../../ui';
import { theme } from '../../core/theme';
import { later, piece, ready } from './shapes';
import './art.css';

/** 把燒好的一塊黏土放進畫面。大小由樣式決定。 */
export function Clay({ shape, className, style }: { shape: string; className?: string; style?: React.CSSProperties }) {
  const box = useRef<HTMLCanvasElement>(null), palette = theme.use(state => state.palette), last = useRef('');
  useLayoutEffect(() => {
    const paint = () => { const canvas = box.current; if (!canvas) return; const from = piece(shape); canvas.width = from.width; canvas.height = from.height; canvas.getContext('2d', { willReadFrequently: true })!.drawImage(from, 0, 0); canvas.dataset.ready = ''; };
    const wait = last.current && last.current !== palette; // 換主題色：等新的顏色套上去再畫
    last.current = palette;
    // 燒過的馬上放；沒燒過的排隊，一次燒一塊，手機才不會卡住
    if (wait) requestAnimationFrame(paint); else if (ready(shape)) paint(); else later(paint);
  }, [shape, palette]);
  return <canvas ref={box} aria-hidden className={cx('cl-piece', className)} style={style} />;
}

const NAME = [...'繁星回聲'];
/** 四塊捏出來的字。 */
export const Logo = () => <span className="cl-tiles">{NAME.map((letter, i) => <i key={letter} style={{ '--i': i } as React.CSSProperties}>{letter}</i>)}</span>;
export const Icon = ({ item: { id } }: { item: DockItem }) => <Clay shape={id} />;

/** 星星夥伴：會眨眼、眼睛看著手指。唱歌時嘴巴會動。 */
export function Buddy({ className, singing, happy, ...rest }: { className?: string; singing?: boolean; happy?: boolean; 'data-prize-part'?: boolean }) {
  const face = useRef<SVGGElement>(null), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const look = (event: PointerEvent) => {
      const { left, top, width, height } = box.current!.getBoundingClientRect(), x = event.clientX - left - width / 2, y = event.clientY - top - height * .55, far = Math.hypot(x, y) || 1, reach = Math.min(1, far / 160);
      face.current!.style.transform = `translate(${(x / far * 5 * reach).toFixed(1)}px, ${(y / far * 4 * reach).toFixed(1)}px)`;
    };
    addEventListener('pointermove', look, { passive: true }); addEventListener('pointerdown', look, { passive: true });
    return () => { removeEventListener('pointermove', look); removeEventListener('pointerdown', look); };
  }, []);
  return (
    <span {...rest} ref={box} className={cx('cl-buddy', singing && 'cl-singing', className)} aria-hidden>
      <Clay shape="buddy" />
      <svg viewBox="0 0 200 200"><g ref={face} className="cl-look">
        {happy ? <path d="M70 114q8-11 16 0M114 114q8-11 16 0" fill="none" stroke="#4a2a45" strokeWidth="6.5" strokeLinecap="round" /> : <g className="cl-eyes">{[79, 121].map(x => <g key={x}><ellipse cx={x} cy="112" rx="8.5" ry="11" fill="#4a2a45" /><circle cx={x - 3} cy="107.5" r="3.4" fill="#fff" /><circle cx={x + 3} cy="116" r="1.5" fill="#fff" opacity=".7" /></g>)}</g>}
        {singing || happy ? <path className="cl-mouth" d="M89 128Q100 125 111 128 111 145 100 145T89 128Z" fill="#8c2f45" stroke="#4a2a45" strokeWidth="3.5" strokeLinejoin="round" /> : <path d="M90 130Q100 143 110 130" fill="none" stroke="#4a2a45" strokeWidth="5.5" strokeLinecap="round" />}
      </g></svg>
    </span>
  );
}
