import type { DockItem } from '../kit/dock';
import { starText } from '../kit/art';

/** 金屬漸層，每個 SVG 自己放一份。 */
export const Gilt = ({ id }: { id: string }) => (
  <>
    <linearGradient id={`${id}-v`} x2="0" y2="1"><stop stopColor="#fff3bf" /><stop offset=".45" stopColor="#e2b04a" /><stop offset=".56" stopColor="#a87420" /><stop offset="1" stopColor="#f7dc8c" /></linearGradient>
    <linearGradient id={`${id}-h`}><stop stopColor="#8f6118" /><stop offset=".5" stopColor="#fff0b5" /><stop offset="1" stopColor="#8f6118" /></linearGradient>
  </>
);
/** 有切面的金星：每一道稜線一邊亮一邊暗。 */
export const GoldStar = ({ x, y, r, id }: { x: number; y: number; r: number; id: string }) => (
  <g>
    <polygon points={starText(x, y, r)} fill={`url(#${id}-v)`} stroke="#fff3bf" strokeWidth={r * .05} strokeLinejoin="round" />
    {[0, 1, 2, 3, 4].map(i => { const a = -Math.PI / 2 + i * Math.PI * .4, b = a + Math.PI / 5, c = a - Math.PI / 5; return <g key={i}><path d={`M${x} ${y}L${x + r * Math.cos(a)} ${y + r * Math.sin(a)}L${x + r * .46 * Math.cos(b)} ${y + r * .46 * Math.sin(b)}Z`} fill="#6d440a" opacity=".36" /><path d={`M${x} ${y}L${x + r * Math.cos(a)} ${y + r * Math.sin(a)}L${x + r * .46 * Math.cos(c)} ${y + r * .46 * Math.sin(c)}Z`} fill="#fffbe6" opacity=".3" /></g>; })}
  </g>
);

export const Logo = () => <svg viewBox="0 0 48 48"><defs><Gilt id="th-logo" /></defs><circle cx="24" cy="24" r="22.500" fill="#4a0b14" stroke="url(#th-logo-v)" strokeWidth="2.600" />{Array.from({ length: 16 }, (_, i) => <circle key={i} cx={24 + 18.600 * Math.cos(i * Math.PI / 8)} cy={24 + 18.600 * Math.sin(i * Math.PI / 8)} r="1.200" fill={i % 2 ? '#fff3bf' : '#e2b04a'} />)}<GoldStar x={24} y={24.500} r={14} id="th-logo" /></svg>;

/** 底部選單的圖：金色的小道具。中間是要頒出去的那顆星。 */
const SHAPES: Record<Exclude<DockItem['id'], 'lucky'>, React.ReactNode> = {
  home: <><path d="M4 26V13L16 4l12 9v13Z" /><path d="M8 26V15c5 1 7-1 8-3 1 2 3 4 8 3v11" fill="none" stroke="#4a0b14" strokeWidth="1.800" /><path d="M2.500 27.500h27" stroke="currentColor" strokeWidth="2.600" /></>,
  rankings: <><path d="M9 4h14v7a7 7 0 0 1-14 0Z" /><path d="M9 6H4.500c0 5 2 7 5 7.500M23 6h4.500c0 5-2 7-5 7.500" fill="none" stroke="currentColor" strokeWidth="2.200" /><path d="M14.500 17h3l1 6h-5ZM10 24h12v4H10Z" /></>,
  notifications: <><path d="M16 4c5 0 8 3.500 8 9 0 6 3 8 3 8H5s3-2 3-8c0-5.500 3-9 8-9Z" /><path d="M12.500 24a3.500 3.500 0 0 0 7 0Z" /><circle cx="16" cy="3.500" r="1.800" /></>,
  me: <><circle cx="16" cy="10" r="6" /><path d="M4.500 28c.6-7 5-10.500 11.500-10.500S27 21 27.500 28Z" /><path d="m16 18.500-3 2.300 3 2.200 3-2.200Z" fill="#4a0b14" /></>
};
export function Icon({ item: { id } }: { item: DockItem }) {
  if (id === 'lucky') return <svg viewBox="0 0 96 96" className="th-medal"><defs><Gilt id="th-medal" /></defs><circle cx="48" cy="48" r="45" fill="url(#th-medal-v)" /><circle cx="48" cy="48" r="37" fill="#5b0c19" stroke="#8f6118" strokeWidth="2" /><g className="th-medal-rays">{Array.from({ length: 20 }, (_, i) => <path key={i} d={`M48 48L${48 + 35 * Math.cos(i * Math.PI / 10 - .07)} ${48 + 35 * Math.sin(i * Math.PI / 10 - .07)}L${48 + 35 * Math.cos(i * Math.PI / 10 + .07)} ${48 + 35 * Math.sin(i * Math.PI / 10 + .07)}Z`} fill="#e2b04a" opacity=".55" />)}</g><GoldStar x={48} y={49} r={27} id="th-medal" /></svg>;
  return <svg viewBox="0 0 32 32" width="28" height="28" fill="currentColor" strokeLinecap="round" strokeLinejoin="round">{SHAPES[id]}</svg>;
}

/** 金邊流蘇的半圓布幔，一格可以一直往旁邊接。只畫明暗和金邊，布的顏色由樣式決定，才會跟著主題色。 */
export const swag = (w: number, h: number, fringe = true) => {
  const drop = (k: number) => `M-6 0H${w + 6}Q${w * .92} ${h * k} ${w / 2} ${h * k}Q${w * .08} ${h * k}-6 0Z`;
  const svg = (inside: string, tall: number) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${tall}" preserveAspectRatio="none">${inside}</svg>`)}")`;
  const tall = h + (fringe ? 12 : 4), edge = (d: number) => `M-3 ${d}Q${w * .08} ${h + d} ${w / 2} ${h + d}Q${w * .92} ${h + d} ${w + 3} ${d}`;
  return {
    shape: svg(`<path d="${drop(1)}"/>`, tall),
    trim: svg(`${[.84, .66, .46, .26].map((k, i) => `<path d="${drop(k)}" fill="${i % 2 ? '#000' : '#fff'}" opacity="${i % 2 ? .3 : .17}"/>`).join('')}<path d="${edge(0)}" fill="none" stroke="#7d5312" stroke-width="7"/><path d="${edge(0)}" fill="none" stroke="#f1cd78" stroke-width="4"/>${fringe ? `<path d="${edge(6)}" fill="none" stroke="#e2b04a" stroke-width="10" stroke-dasharray="1.700 1.900"/>` : ''}`, tall)
  };
};
