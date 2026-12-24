import type { DockItem } from '../kit/dock';
import { canvasOf, dice, starText } from '../kit/art';

/** 唱片封套的六種花色，同一場錄音每次都是同一種。 */
export const PRINTS = [['#d2512a', '#ffe3b0', '#fff6e2'], ['#1f6f6a', '#f3e6cc', '#fff6e2'], ['#e3a72f', '#3a2113', '#3a2113'], ['#7c2f4b', '#f4b45f', '#fff6e2'], ['#2f4a66', '#f0a35e', '#fff6e2'], ['#56652a', '#f5d98f', '#fff6e2']] as const;
export const printOf = (id: string) => { let sum = 0; for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0; return sum % PRINTS.length; };
export const printStyle = (kind: number) => { const [paper, print, words] = PRINTS[kind]; return { '--paper': paper, '--print': print, '--words': words } as React.CSSProperties; };

/** 七〇年代的幾何圖案：太陽、波浪、圓點、長條、扇形、三角。 */
export function Pattern({ kind }: { kind: number }) {
  const ink = PRINTS[kind][1];
  return (
    <svg viewBox="0 0 130 130" preserveAspectRatio="xMidYMax slice" aria-hidden>
      {kind === 0 && Array.from({ length: 6 }, (_, i) => <circle key={i} cx="65" cy="104" r={12 + i * 10} fill="none" stroke={ink} strokeWidth="4" />)}
      {kind === 1 && Array.from({ length: 8 }, (_, i) => <path key={i} d={`M-4 ${50 + i * 11}q17-18 34 0t34 0 34 0 34 0`} fill="none" stroke={ink} strokeWidth="4" />)}
      {kind === 2 && Array.from({ length: 30 }, (_, i) => <circle key={i} cx={16 + i % 6 * 20} cy={52 + Math.floor(i / 6) * 17} r={2.5 + i % 6 * 1.05} fill={ink} />)}
      {kind === 3 && [30, 52, 40, 70, 58, 76, 44, 60, 34].map((h, i) => <rect key={i} x={10 + i * 12.6} y={120 - h} width="8" height={h} fill={ink} />)}
      {kind === 4 && Array.from({ length: 11 }, (_, i) => { const a = Math.PI + i * Math.PI / 10; return <path key={i} d={`M65 130L${65 + 78 * Math.cos(a - .07)} ${130 + 78 * Math.sin(a - .07)}L${65 + 78 * Math.cos(a + .07)} ${130 + 78 * Math.sin(a + .07)}Z`} fill={ink} />; })}
      {kind === 5 && Array.from({ length: 15 }, (_, i) => { const row = Math.floor(i / 5), x = 5 + i % 5 * 24, y = 58 + row * 24; return <path key={i} d={i % 2 ? `M${x} ${y}h24v20Z` : `M${x} ${y}v20h24Z`} fill={ink} />; })}
    </svg>
  );
}

/** 左上角：一張小唱片，播放時會轉。 */
export const Logo = () => <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="23" fill="#17110d" stroke="#e8cf9f" strokeWidth="1.6" /><g className="vi-logo-turn">{[19.5, 17, 14.5].map(r => <circle key={r} cx="24" cy="24" r={r} fill="none" stroke="#4a3f38" />)}<path d="M24 24 3.5 18A21 21 0 0 1 9 9.3ZM24 24 44.5 30A21 21 0 0 1 39 38.7Z" fill="#fff" opacity=".2" /><circle cx="24" cy="24" r="11.5" fill="#e0692a" /><polygon points={starText(24, 24.3, 7.6)} fill="#fff1cc" /><circle cx="24" cy="24" r="1.3" fill="#17110d" /></g></svg>;

const SHAPES: Record<Exclude<DockItem['id'], 'lucky'>, React.ReactNode> = {
  home: <path d="M4 15 16 5l12 10M7 13v13h6v-7h6v7h6V13" />,
  rankings: <path d="M10 5h12v7a6 6 0 0 1-12 0ZM10 7H5c0 4 2 6 5 6.5M22 7h5c0 4-2 6-5 6.5M16 18v5M11 27h10M12.5 23h7" />,
  notifications: <path d="M16 5c5 0 7.5 3.5 7.5 8.5 0 5.5 2.5 7.5 2.5 7.5H6s2.5-2 2.5-7.5C8.5 8.5 11 5 16 5ZM13 25a3.2 3.2 0 0 0 6 0" />,
  me: <><circle cx="16" cy="11" r="5.5" /><path d="M5.5 27c1-6 5-8.5 10.5-8.5S25.5 21 26.5 27" /></>
};
/** 擴大機上的旋鈕：轉到哪一頁，哪一顆就亮。中間那顆金色的是召喚。 */
export function Icon({ item: { id } }: { item: DockItem }) {
  if (id === 'lucky') return (
    <svg viewBox="0 0 96 96" className="vi-gold-knob">
      <defs><radialGradient id="vi-gk" cx=".35" cy=".28" r=".8"><stop stopColor="#fff2c2" /><stop offset=".45" stopColor="#edb548" /><stop offset="1" stopColor="#a8650f" /></radialGradient></defs>
      <circle cx="48" cy="48" r="46" fill="#5c5348" /><circle cx="48" cy="48" r="43" fill="url(#vi-gk)" />
      {Array.from({ length: 40 }, (_, i) => { const a = i * Math.PI / 20; return <path key={i} d={`M${48 + 38 * Math.cos(a)} ${48 + 38 * Math.sin(a)}L${48 + 43 * Math.cos(a)} ${48 + 43 * Math.sin(a)}`} stroke="#8a530c" strokeWidth="1.6" opacity=".6" />; })}
      <circle cx="48" cy="48" r="34" fill="none" stroke="#fff4d0" strokeWidth="1.5" opacity=".7" /><polygon points={starText(48, 49.5, 24)} fill="#3a2113" stroke="#3a2113" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
  return <svg viewBox="0 0 32 32" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">{SHAPES[id]}</svg>;
}

/** 唱臂。原點在上面的軸心，轉幾度由樣式決定（--arm）。 */
export const Arm = ({ id }: { id: string }) => (
  <svg viewBox="0 0 150 330" className="vi-arm" aria-hidden>
    <defs><linearGradient id={`${id}-t`}><stop stopColor="#8c8478" /><stop offset=".5" stopColor="#fffaf0" /><stop offset="1" stopColor="#6e675d" /></linearGradient><radialGradient id={`${id}-b`} cx=".35" cy=".3"><stop stopColor="#fbf5e8" /><stop offset="1" stopColor="#a39a8b" /></radialGradient></defs>
    <circle cx="112" cy="46" r="32" fill="#5a5046" /><circle cx="112" cy="46" r="29.5" fill={`url(#${id}-b)`} /><circle cx="112" cy="46" r="21" fill="#4a4039" />
    <g className="vi-arm-turn"><path d="M112 8V190L56 262" fill="none" stroke="#6e675d" strokeWidth="10" strokeLinejoin="round" /><path d="M112 8V190L56 262" fill="none" stroke="#d8cfbf" strokeWidth="7" strokeLinejoin="round" /><path d="M110.5 8V189L55 261" fill="none" stroke="#fffaf0" strokeWidth="2.6" strokeLinejoin="round" /><rect x="98" y="-6" width="28" height="28" rx="4" fill="#33291f" /><path d="M98 2h28M98 9h28" stroke="#5b4b3c" strokeWidth="1.5" />
      <g transform="translate(56 262) rotate(38)"><rect x="-12" y="-5" width="24" height="38" rx="4" fill="#1f1812" /><rect x="-12" y="22" width="24" height="5" fill="#e0692a" /><path d="M12 6h9" stroke="#d8cfbf" strokeWidth="3.5" strokeLinecap="round" /></g>
    </g>
    <circle cx="112" cy="46" r="9" fill={`url(#${id}-b)`} />
  </svg>
);

/** 音量表。指針播放時會跟著擺，停下來就躺平。 */
export const Meter = ({ side }: { side: 'L' | 'R' }) => (
  <svg viewBox="0 0 162 92" className={`vi-meter vi-meter-${side}`} aria-hidden>
    <defs><linearGradient id={`vi-m${side}`} x2="0" y2="1"><stop stopColor="#fff6d8" /><stop offset="1" stopColor="#f5cb74" /></linearGradient></defs>
    <rect width="162" height="92" rx="9" fill="#1b120c" /><rect x="5" y="5" width="152" height="82" rx="5" fill={`url(#vi-m${side})`} className="vi-meter-face" />
    <path d="M27.8 52.6A74 74 0 0 1 116 38.9" fill="none" stroke="#3a2415" strokeWidth="2.4" /><path d="M116 38.9A74 74 0 0 1 134.2 52.6" fill="none" stroke="#c8321c" strokeWidth="5" />
    {Array.from({ length: 11 }, (_, i) => { const a = (-46 + i * 9.2) * Math.PI / 180, far = i % 5 ? 77 : 81; return <path key={i} d={`M${81 + 70 * Math.sin(a)} ${104 - 70 * Math.cos(a)}L${81 + far * Math.sin(a)} ${104 - far * Math.cos(a)}`} stroke={i > 7 ? '#c8321c' : '#3a2415'} strokeWidth="2" />; })}
    <text x="81" y="66" fontSize="13" fontWeight="700" textAnchor="middle" fill="#3a2415">{side}</text>
    <path className="vi-needle" d="M81 104V25" stroke="#a3240f" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M5 74H157V82A5 5 0 0 1 152 87H10A5 5 0 0 1 5 82Z" fill="#1b120c" /><circle cx="81" cy="80" r="4" fill="#5b4b3c" /><path d="M8 8H100L60 72H8Z" fill="#fff" opacity=".18" />
  </svg>
);

/** 胡桃木。開場畫一次掛成 --wood，左右可以無縫一直接。 */
export function wood() {
  const W = 480, H = 320, [canvas, pen] = canvasOf(W, H), roll = dice(12), TURN = Math.PI * 2 / W;
  pen.fillStyle = '#74401d'; pen.fillRect(0, 0, W, H);
  const bend = [roll() * 6, roll() * 6, roll() * 6], dip = (x: number, y: number) => 7 * Math.sin(x * TURN + bend[0] + y * .012) + 3 * Math.sin(x * TURN * 2 + bend[1] + y * .03) + 1.4 * Math.sin(x * TURN * 5 + bend[2]);
  for (let i = 0; i < 230; i += 1) {
    const y = roll() * (H + 30) - 15, thick = .5 + roll() ** 3 * 7, light = roll() < .45;
    pen.strokeStyle = light ? `rgba(206,136,72,${.05 + roll() * .12})` : `rgba(38,14,2,${.06 + roll() * .2})`; pen.lineWidth = thick; pen.beginPath();
    for (let x = -10; x <= W + 10; x += 12) pen.lineTo(x, y + dip(x, y));
    pen.stroke();
  }
  // 毛孔：短短的深色細線
  pen.strokeStyle = 'rgba(30,10,0,.34)'; pen.lineWidth = .8; pen.beginPath();
  for (let i = 0; i < 520; i += 1) { const x = roll() * W, y = roll() * H, long = 4 + roll() * 14; pen.moveTo(x, y + dip(x, y)); pen.lineTo(x + long, y + dip(x + long, y)); }
  pen.stroke();
  return `url(${canvas.toDataURL('image/jpeg', .82)})`;
}
