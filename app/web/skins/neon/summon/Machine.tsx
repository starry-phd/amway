import { NEON, Plush, starLine, Tube } from '../art';
import { GLASS, RAIL, STARS } from './claw';

const { x: gx, y: gy, w: gw, h: gh } = GLASS;
const round = (x: number, y: number, w: number, h: number, r: number) => `M${x + r} ${y}H${x + w - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h - r}a${r} ${r} 0 0 1-${r} ${r}H${x + r}a${r} ${r} 0 0 1-${r}-${r}V${y + r}a${r} ${r} 0 0 1 ${r}-${r}Z`;
const PRONG = 'M-9 8Q-40 26-31 58L-17 71';

/** 機台的圖。會動的部分標上 data-part，由 claw.ts 去推。 */
export const Machine = () => (
  <svg viewBox="0 0 360 620" className="ne-cabinet" aria-hidden>
    <defs>
      <linearGradient id="ne-cab"><stop stopColor="#6d0d4c" /><stop offset=".12" stopColor="#c92a80" /><stop offset=".5" stopColor="#ff4fa8" /><stop offset=".88" stopColor="#c92a80" /><stop offset="1" stopColor="#6d0d4c" /></linearGradient>
      <linearGradient id="ne-air" x2="0" y2="1"><stop stopColor="#2536c4" /><stop offset=".55" stopColor="#7d36e4" /><stop offset="1" stopColor="#ff62b6" /></linearGradient>
      <linearGradient id="ne-steel"><stop stopColor="#6f7a9a" /><stop offset=".45" stopColor="#fff" /><stop offset="1" stopColor="#7f8aa8" /></linearGradient>
      <linearGradient id="ne-deck" x2="0" y2="1"><stop stopColor="#fff0a0" /><stop offset=".14" stopColor="#ffd94f" /><stop offset="1" stopColor="#ffc21f" /></linearGradient>
      <radialGradient id="ne-lamp"><stop stopColor="#fff6c0" stopOpacity=".5" /><stop offset="1" stopColor="#fff6c0" stopOpacity="0" /></radialGradient>
      <clipPath id="ne-glass"><rect x={gx} y={gy} width={gw} height={gh} rx="10" /></clipPath>
    </defs>
    <path d="M12 42Q12 8 46 8H314Q348 8 348 42V612H12Z" fill="url(#ne-cab)" /><path d="M18 44Q18 14 48 14H312Q342 14 342 44" fill="none" stroke="#ffb0d8" strokeWidth="2.5" opacity=".8" />
    <rect x="24" y="20" width="312" height="64" rx="14" fill="#1f0733" stroke="#8a1560" strokeWidth="2" />{Array.from({ length: 16 }, (_, i) => <g key={i}><circle cx={39 + i * 18.8} cy="28" r="3.6" className={i % 2 ? 'ne-dot' : 'ne-dot ne-dot-2'} /><circle cx={39 + i * 18.8} cy="76" r="3.6" className={i % 2 ? 'ne-dot ne-dot-2' : 'ne-dot'} /></g>)}
    <rect x={gx} y={gy} width={gw} height={gh} rx="10" fill="url(#ne-air)" />
    <g clipPath="url(#ne-glass)">
      {[[70, 150, 11], [306, 172, 9], [120, 236, 7], [286, 246, 8], [168, 142, 6], [250, 134, 8]].map(([x, y, r]) => <path key={x} d={starLine(x, y, r)} fill="#fff" opacity=".22" />)}
      <circle cx="180" cy="104" r="150" fill="url(#ne-lamp)" />
      <rect x={gx} y={RAIL - 6} width={gw} height="8" fill="url(#ne-steel)" /><rect x={gx} y={RAIL + 2} width={gw} height="3" fill="#2a1a5c" opacity=".5" />
      {STARS.slice(4).map((star, i) => <g key={i} data-part="star" data-index={i + 4} transform={`translate(${star.x} ${star.y}) rotate(${star.tilt}) scale(.82)`}><Plush color={star.color} wink={star.wink} /></g>)}
      {STARS.slice(0, 4).map((star, i) => <g key={i} data-part="star" data-index={i} transform={`translate(${star.x} ${star.y}) rotate(${star.tilt}) scale(.82)`}><Plush color={star.color} wink={star.wink} /></g>)}
      <path d={`M${gx} 372H104V392H${gx}Z`} fill="#1a0733" /><rect x="101" y="262" width="5" height="130" fill="#bff4ff" opacity=".55" /><path d={`M${gx} 262H104V392H${gx}Z`} fill="#8fe8ff" opacity=".12" /><path d="M58 348h18v10h9l-18 16-18-16h9Z" fill="#ffd23f" className="ne-drop-mark" />
      <g data-part="cart">
        <rect x="-26" y={RAIL - 12} width="52" height="22" rx="6" fill="#2c3560" /><rect x="-26" y={RAIL - 12} width="52" height="7" rx="3.5" fill="#7583bd" /><circle cx="-15" cy={RAIL + 2} r="3" fill="#ff4668" /><circle cx="15" cy={RAIL + 2} r="3" fill="#3dff9e" />
        <g data-part="arm">
          <rect data-part="cable" x="-5" y={RAIL + 8} width="10" height="56" fill="url(#ne-steel)" />
          <g data-part="claw">{['left', 'right'].map(side => <g key={side} data-part={side} transform={side === 'left' ? 'rotate(18)' : 'scale(-1 1) rotate(18)'}><path d={PRONG} fill="none" stroke="#4a557c" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" /><path d={PRONG} fill="none" stroke="#eef2ff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></g>)}<circle r="19" fill="url(#ne-steel)" stroke="#4a557c" strokeWidth="2" /><circle r="8" fill="#ff3b5e" /><circle cx="-2.5" cy="-2.5" r="2.5" fill="#fff" opacity=".8" /></g>
        </g>
      </g>
      <path d="M44 98H122L30 312V130Z" fill="#fff" opacity=".12" /><path d="M146 98H164L46 392H30V388Z" fill="#fff" opacity=".1" /><path d="M330 300V392H290Z" fill="#fff" opacity=".07" />
    </g>
    <Tube d={round(gx - 3, gy - 3, gw + 6, gh + 6, 13)} color={NEON.cyan} w={4} />
    <path d="M18 408H342L356 488H4Z" fill="url(#ne-deck)" /><path d="M4 488H356V500H4Z" fill="#b27a00" /><path d="M4 488H356" stroke="#fff2ad" strokeWidth="1.5" />
    <rect x="40" y="516" width="128" height="82" rx="10" fill="#12062c" stroke="#8a1560" strokeWidth="3" /><path d="M43 526a7 7 0 0 1 7-7H158a7 7 0 0 1 7 7v14H43Z" fill="#40246e" className="ne-flap" /><path d={starLine(104, 572, 12)} fill="none" stroke="#5b3b8c" strokeWidth="2.5" strokeLinejoin="round" />
    <rect x="26" y="608" width="46" height="12" rx="3" fill="#2a1038" /><rect x="288" y="608" width="46" height="12" rx="3" fill="#2a1038" />
  </svg>
);
