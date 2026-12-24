import { canvasOf, dice, starText } from '../kit/art';
import type { DockItem } from '../kit/dock';

/** 天燈的外形，中心在 0,0，高 146。整款的照片、卡片、燈火都用同一個形狀。 */
export const LAMP = 'M-44-62Q0-84 44-62Q58 0 38 72H-38Q-58 0-44-62Z';
/** 左右兩片摺進去的紙，一片暗、一片亮。 */
export const RIBS = ['M-16-73Q-24 0-13 72H-38Q-58 0-44-62Q-30-69-16-73Z', 'M16-73Q24 0 13 72H38Q58 0 44-62Q30-69 16-73Z'] as const;
export const FLAME = 'M0 78Q-11 67 0 50Q11 67 0 78Z';
export const CLOUD = 'M-60 14A17 17 0 0 1-52-18A26 26 0 0 1-4-27A20 20 0 0 1 30-17A16 16 0 0 1 58-3A10 10 0 0 1 58 14Z';
export const PINE = 'M0-60L16-34H9L23-12H13L28 12H4V24H-4V12H-28L-13-12H-23L-9-34H-16Z';

/** 一層山的稜線：圓圓的山頭，像用剪刀慢慢剪出來的。SVG 和 Path2D 都能用。 */
export function ridge(seed: number, wide: number, top: number, high: number, step: number, bottom: number) {
  const roll = dice(seed);
  let x = -20, path = `M-20 ${bottom}V${top.toFixed(1)}`;
  while (x < wide + 20) { const next = x + step * (.7 + roll() * .7), y = top - roll() * high; path += `Q${((x + next) / 2).toFixed(1)} ${(y - high * .25).toFixed(1)} ${next.toFixed(1)} ${(y + roll() * high * .3).toFixed(1)}`; x = next; }
  return `${path}V${bottom}Z`;
}
/** 一圈圓圓的花邊。 */
export function scallop(r: number, count: number, deep = .1) {
  const at = (i: number, q: number) => { const a = i / count * Math.PI * 2; return `${(q * Math.cos(a)).toFixed(1)} ${(q * Math.sin(a)).toFixed(1)}`; };
  return `M${at(0, r)}${Array.from({ length: count }, (_, i) => `Q${at(i + .5, r * (1 + deep * 2))} ${at(i + 1, r)}`).join('')}Z`;
}

/** 紙的顆粒和纖維，只畫一次。畫布和樣式都用這一張。 */
let sheet: HTMLCanvasElement | undefined;
export function grain() {
  if (sheet) return sheet;
  const [canvas, pen] = canvasOf(160, 160), roll = dice(5), dots = pen.createImageData(160, 160);
  for (let i = 0; i < dots.data.length; i += 4) { const light = roll() > .42; dots.data[i] = dots.data[i + 1] = dots.data[i + 2] = light ? 255 : 40; dots.data[i + 3] = roll() ** 2 * (light ? 26 : 15); }
  pen.putImageData(dots, 0, 0);
  pen.lineWidth = .8;
  for (let i = 0; i < 46; i += 1) { const x = roll() * 160, y = roll() * 160, a = roll() * 7; pen.strokeStyle = `rgba(${roll() > .35 ? '255,255,255' : '70,30,50'},${.05 + roll() * .1})`; pen.beginPath(); pen.moveTo(x, y); pen.quadraticCurveTo(x + 6 * Math.cos(a + .5), y + 6 * Math.sin(a + .5), x + 11 * Math.cos(a), y + 11 * Math.sin(a)); pen.stroke(); }
  return sheet = canvas;
}

const svg = (box: string, inside: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="none">${inside}</svg>`)}")`;
const FIRE = '<linearGradient id="a" x2="0" y2="1"><stop stop-color="#e8542f"/><stop offset=".55" stop-color="#ff9a3d"/><stop offset="1" stop-color="#fff0a8"/></linearGradient>';
/** 剪好的紙型掛成變數，樣式檔拿去當遮罩和花樣。 */
export function cutPaper() {
  const { style } = document.documentElement, cuts: Record<string, string> = {
    '--grain': `url(${grain().toDataURL()})`,
    '--lamp': svg('-52 -74 104 147', `<path d="${LAMP}"/>`),
    '--ribs': svg('-52 -74 104 147', `<path d="${RIBS[0]}" fill="#a02414" opacity=".32"/><path d="${RIBS[1]}" fill="#fff" opacity=".17"/><path d="M-38 71H38" stroke="#6d2414" stroke-width="4"/>`),
    '--lamp-lit': svg('-90 -100 180 216', `<defs>${FIRE}<radialGradient id="g"><stop stop-color="#ffc45e" stop-opacity=".75"/><stop offset="1" stop-color="#ff9a3d" stop-opacity="0"/></radialGradient></defs><ellipse cy="18" rx="90" ry="96" fill="url(#g)"/><path d="${LAMP}" fill="url(#a)"/><path d="${RIBS[0]}" fill="#a02414" opacity=".28"/><path d="${RIBS[1]}" fill="#fff" opacity=".18"/><path d="M-38 72H38" stroke="#7c2a18" stroke-width="4"/><path d="${FLAME}" fill="#fffbe2"/>`),
    '--cloud': svg('-70 -48 138 64', `<path d="${CLOUD}"/>`),
    '--hill-1': svg('0 0 400 120', `<path d="${ridge(5, 400, 74, 62, 62, 124)}"/>`),
    '--hill-2': svg('0 0 400 120', `<path d="${ridge(9, 400, 66, 50, 50, 124)}"/>`),
    '--hill-3': svg('0 0 400 120', `<path d="${ridge(33, 400, 46, 34, 58, 124)}"/>`),
    '--hill-4': svg('0 0 400 120', `<path d="${ridge(41, 400, 26, 20, 74, 124)}"/>`),
    // 雲朵形的下緣，可以一直往旁邊接
    '--scallop': svg('0 0 120 24', '<path d="M0 0H120V9Q113 18 104 14Q94 26 78 18Q66 27 50 17Q38 25 26 16Q12 21 0 9Z"/>'),
    // 撕開的直邊，換頁用
    '--tear': svg('0 0 60 800', `<path d="M60 0H22${Array.from({ length: 16 }, (_, i) => `Q${i % 2 ? 2 : 34} ${i * 50 + 25} ${i % 2 ? 24 : 16} ${i * 50 + 50}`).join('')}H60Z"/>`)
  };
  for (const [name, value] of Object.entries(cuts)) style.setProperty(name, value);
  return () => { for (const name of Object.keys(cuts)) style.removeProperty(name); };
}

const Fire = ({ id }: { id: string }) => <linearGradient id={id} x2="0" y2="1"><stop stopColor="#e8542f" /><stop offset=".55" stopColor="#ff9a3d" /><stop offset="1" stopColor="#fff0a8" /></linearGradient>;
/** 一盞點亮的紙天燈，畫在別的 SVG 裡面用。 */
export const Lantern = ({ id }: { id: string }) => <><path d={LAMP} fill={`url(#${id})`} /><path d={RIBS[0]} fill="#a02414" opacity=".28" /><path d={RIBS[1]} fill="#fff" opacity=".18" /><path d="M-38 72H38" stroke="#7c2a18" strokeWidth="4" /><path d={FLAME} fill="#fffbe2" /></>;
/** 紙和紙之間的影子。 */
export const Lift = ({ id, dy = 3, blur = 2.5 }: { id: string; dy?: number; blur?: number }) => <filter id={id} x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy={dy} stdDeviation={blur} floodColor="#2a0c30" floodOpacity=".45" /></filter>;
export { Fire };

export const Logo = () => <svg viewBox="-60 -82 120 168" className="pa-logo"><defs><Fire id="pa-logo" /></defs><Lantern id="pa-logo" /><polygon points={starText(0, -6, 27)} fill="#fff8e6" /></svg>;

/** 底部選單的圖：兩層剪紙，後面一層透出來。 */
const SHAPES: Record<Exclude<DockItem['id'], 'lucky'>, React.ReactNode> = {
  home: <><path d="M3 28V16L16 5l13 11v12Z" opacity=".55" /><path d="M7 28V16.500L16 9l9 7.500V28h-6v-7h-6v7Z" /></>,
  rankings: <><path d="M4 5h24c0 7-3 9.500-7 10H11C7 14.500 4 12 4 5Z" opacity=".55" /><path d="M9 3h14v8a7 7 0 0 1-14 0ZM14.500 18h3l1 5h-5ZM9.500 24h13v4.500h-13Z" /></>,
  notifications: <><path d="M16 1c7 0 11 5 11 12 0 6 3 9 3 9l-28 1s3-4 3-10C5 6 9 1 16 1Z" opacity=".5" /><path d="M16 5c5 0 7.500 3.500 7.500 8.500 0 6 3 8.500 3 8.500h-21s3-2.500 3-8.500C8.500 8.500 11 5 16 5ZM12.500 25a3.500 3.500 0 0 0 7 0Z" /></>,
  me: <><path d="M2.500 29c0-8.500 5-13 13.500-13s13.500 4.500 13.500 13Z" opacity=".55" /><circle cx="16" cy="10" r="6.500" /><path d="M7 29c0-6 3-9.500 9-9.500s9 3.500 9 9.500Z" /></>
};
export function Icon({ item: { id } }: { item: DockItem }) {
  if (id !== 'lucky') return <svg viewBox="0 0 32 32" width="28" height="28" fill="currentColor">{SHAPES[id]}</svg>;
  return <svg viewBox="-50 -50 100 100" className="pa-sun"><defs><Lift id="pa-sun-lift" dy={3} blur={3} /></defs><path d={scallop(42, 18, .05)} fill="#f0a33c" filter="url(#pa-sun-lift)" /><circle r="37" fill="#ffd05a" filter="url(#pa-sun-lift)" /><g className="pa-sun-star"><polygon points={starText(0, 1, 23)} fill="#c93f25" filter="url(#pa-sun-lift)" /></g></svg>;
}
/** 一圈一圈挖空的紙，愈裡面愈亮，像紙雕燈箱。 */
const HOOPS = [['#3a2563', 178, 11], ['#5b2f74', 152, 9], ['#8f3f7d', 128, 11], ['#c9527f', 106, 8]] as const;
export const Hoops = ({ className }: { className?: string }) => (
  <svg viewBox="-200 -200 400 400" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden>
    <defs><radialGradient id="pa-hoop"><stop stopColor="#ffeec2" /><stop offset=".5" stopColor="#ffc27a" /><stop offset="1" stopColor="#e5678a" /></radialGradient><Lift id="pa-hoop-lift" dy={4} blur={5} /></defs>
    <circle r="150" fill="url(#pa-hoop)" />
    {[...HOOPS].reverse().map(([color, r, count], i) => <path key={color} d={`M-700-700H700V700H-700Z${scallop(r, count, .06 + i * .012)}`} fillRule="evenodd" fill={color} filter="url(#pa-hoop-lift)" />)}
    {[[-150, -120, 7], [148, -138, 9], [-168, 64, 6], [166, 88, 7], [-120, -168, 5], [118, 168, 5]].map(([x, y, r]) => <polygon key={x} points={starText(x, y, r)} fill="#ffe9b8" filter="url(#pa-hoop-lift)" />)}
  </svg>
);
/** 村子：松樹和亮著燈的小屋，站在最前面的山坡上。 */
export const Village = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 400 90" className={className} aria-hidden>
    {([[34, 60, .8, '#1f7a6d'], [70, 68, .6, '#2f9a7f'], [366, 58, .86, '#1f7a6d'], [335, 70, .55, '#2f9a7f'], [112, 76, .42, '#1f7a6d']] as const).map(([x, y, s, color]) => <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d={PINE} fill={color} />)}
    {([[298, 66, .82, '#ffe9c9', '#e8542f'], [252, 74, .62, '#ffd9b8', '#d13b5c'], [146, 78, .5, '#ffe9c9', '#c93f25']] as const).map(([x, y, s, wall, roof]) => <g key={x} transform={`translate(${x} ${y}) scale(${s})`}><rect x="-24" y="-28" width="48" height="44" fill={wall} /><path d="M-32-26L0-52L32-26Z" fill={roof} /><path d="M0-52L32-26H0Z" fill="#fff" opacity=".18" /><rect x="-15" y="-19" width="12" height="13" fill="#ffc94d" /><rect x="5" y="-19" width="12" height="13" fill="#ffc94d" /></g>)}
  </svg>
);
/** 平溪小火車，三節。 */
export const Train = () => <svg viewBox="0 0 196 40" className="pa-train" aria-hidden>{[0, 1, 2].map(i => <g key={i} transform={`translate(${i * 66} 1)`}><rect width="62" height="31" rx="5" fill={i ? '#ffe9c9' : '#ffd05a'} /><rect y="20" width="62" height="11" fill="#e8542f" />{[7, 25, 43].map(x => <rect key={x} x={x} y="5" width="13" height="12" rx="2" fill="#fff3b0" stroke="#2f6d86" strokeWidth="2" />)}<circle cx="14" cy="33" r="5" fill="#33203c" /><circle cx="48" cy="33" r="5" fill="#33203c" /></g>)}</svg>;
