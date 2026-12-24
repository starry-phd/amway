import type { DockItem } from '../kit/dock';
import { starText } from '../kit/art';

export const NEON = { pink: '#ff4fae', cyan: '#29d9ff', gold: '#ffc83a', green: '#3dff9e', violet: '#b387ff' };

/** 一根霓虹燈管：外面一圈光暈、有顏色的管子、中間發白的燈絲。不用模糊濾鏡，舊手機也跑得動。 */
export const Tube = ({ d, color, w = 4, className }: { d: string; color: string; w?: number; className?: string }) => (
  <g className={className} fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} stroke={color} strokeWidth={w * 4.2} opacity=".13" /><path d={d} stroke={color} strokeWidth={w * 2.3} opacity=".28" /><path d={d} stroke={color} strokeWidth={w} /><path d={d} stroke="#fff" strokeWidth={w * .4} opacity=".9" />
  </g>
);
/** 星星的外框，頂點用圓角接起來。 */
export const starLine = (x: number, y: number, r: number, inner = .5) => `M${starText(x, y, r, inner).split(' ').join('L')}Z`;

export const Logo = () => <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="22" fill="#1a0b38" stroke="#4b2a86" strokeWidth="2" /><Tube d="M24 5.500a18.5 18.5 0 1 1-.1 0Z" color={NEON.cyan} w={2.2} /><Tube d={starLine(24, 25, 11.5)} color={NEON.gold} w={2.6} /></svg>;

/** 底部選單的燈管圖。中間是掛著一圈燈泡的星星招牌。 */
export function Icon({ item }: { item: DockItem }) {
  if (item.id !== 'lucky') return <item.icon className="ne-glyph" strokeWidth={2.2} aria-hidden />;
  return (
    <svg viewBox="0 0 96 96" className="ne-star-sign">
      <circle cx="48" cy="48" r="45" fill="#2a1a4c" /><circle cx="48" cy="48" r="40" fill="#12062c" />
      {Array.from({ length: 16 }, (_, i) => <circle key={i} cx={48 + 42.5 * Math.cos(i * Math.PI / 8)} cy={48 + 42.5 * Math.sin(i * Math.PI / 8)} r="3" className={i % 2 ? 'ne-dot' : 'ne-dot ne-dot-2'} />)}
      <Tube d={starLine(48, 50, 24)} color={NEON.gold} w={5} />
    </svg>
  );
}

/** 星星娃娃：圓滾滾的角、眼睛、腮紅。招牌、夾娃娃機、預覽都用同一隻。 */
export const PLUSH = ['#ffcf3a', '#67e8ff', '#ff7ac8', '#8dff9e', '#ffa03a', '#c49bff', '#ff6a7c'];
export const Plush = ({ color, wink = 0 }: { color: string; wink?: number }) => (
  <g>
    <polygon points={starText(0, 0, 30, .58)} fill={color} stroke={color} strokeWidth="15" strokeLinejoin="round" />
    <polygon points={starText(1.5, 3, 30, .58)} fill="none" stroke="#2a1038" strokeOpacity=".16" strokeWidth="13" strokeLinejoin="round" />
    <polygon points={starText(0, -1, 27, .58)} fill={color} stroke={color} strokeWidth="13" strokeLinejoin="round" />
    <polygon points={starText(-2, -4, 21, .6)} fill="#fff" stroke="#fff" strokeWidth="8" strokeLinejoin="round" opacity=".26" />
    <path d="M-19-17Q-15-24-6-27" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" opacity=".7" />
    {wink === 1 ? <path d="M-13.5-1q4.5-6.5 9 0M4.5-1q4.5-6.5 9 0" stroke="#2a1038" strokeWidth="3" fill="none" strokeLinecap="round" /> : <><circle cx="-9" cy="-1" r="3.8" fill="#2a1038" /><circle cx="9" cy="-1" r="3.8" fill="#2a1038" /><circle cx="-7.8" cy="-2.4" r="1.3" fill="#fff" /><circle cx="10.2" cy="-2.4" r="1.3" fill="#fff" /></>}
    <path d={wink === 2 ? 'M-4.5 6q4.5 7 9 0Z' : 'M-4 6q4 5 8 0'} stroke="#2a1038" strokeWidth="2.5" fill={wink === 2 ? '#d62a5a' : 'none'} strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="-16.5" cy="6.5" r="4" fill="#ff4f86" opacity=".5" /><circle cx="16.5" cy="6.5" r="4" fill="#ff4f86" opacity=".5" />
  </g>
);

/** 紅燈籠。掛點在 (0, 0)，往下 58。 */
export const lanternPath = { body: 'M-11 9H11C25 13 27 33 11 41H-11C-27 33-25 13-11 9Z', ribs: 'M-4 9Q-15 25-4 41M4 9Q15 25 4 41M0 9V41' };
export const Lantern = ({ id }: { id: string }) => (
  <g>
    <circle cy="25" r="40" fill={`url(#${id}-glow)`} /><path d="M0 0V8" stroke="#4b2a86" strokeWidth="2" /><path d={lanternPath.body} fill={`url(#${id})`} /><path d={lanternPath.ribs} fill="none" stroke="#8d0f16" strokeOpacity=".5" strokeWidth="1.4" />
    <path d="M-9 6H9V10H-9ZM-9 40H9V44H-9Z" fill="#f2b632" /><path d="M-4 44V54M0 44V58M4 44V54" stroke="#f2b632" strokeWidth="1.8" />
  </g>
);
export const LanternInk = ({ id }: { id: string }) => <><radialGradient id={id} cy=".48"><stop stopColor="#ffe08a" /><stop offset=".5" stopColor="#ff6a3c" /><stop offset="1" stopColor="#cf1a22" /></radialGradient><radialGradient id={`${id}-glow`}><stop stopColor="#ff5a3c" stopOpacity=".55" /><stop offset="1" stopColor="#ff5a3c" stopOpacity="0" /></radialGradient></>;
