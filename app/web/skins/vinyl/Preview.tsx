import { starText } from '../kit/art';
import './preview.css';

const SLEEVES = [['#d2512a', 14, -4], ['#1f6f6a', 84, 2], ['#e3a72f', 154, -2], ['#7c2f4b', 222, 3]] as const;
const arch = (r: number) => `M${150 - r} 330V150A${r} ${r} 0 0 1 ${150 + r} 150V330`;
/** 黑膠時光的小預覽：七彩的燈管底下，一張正在轉的唱片，前面一排封套。 */
export default function Preview() {
  return (
    <span className="vip">
      <svg viewBox="0 0 300 420" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="vip-c"><stop stopColor="#8d857b" /><stop offset=".3" stopColor="#fbf5e8" /><stop offset=".6" stopColor="#8d857b" /><stop offset="1" stopColor="#f3ece0" /></linearGradient>
          <linearGradient id="vip-w" x2="0" y2="1"><stop stopColor="#8a4d22" /><stop offset="1" stopColor="#4a240e" /></linearGradient>
          <filter id="vip-n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".008 .19" numOctaves="3" seed="4" /><feColorMatrix values="0 0 0 0 .14 0 0 0 0 .05 0 0 0 0 .01 .9 .5 0 0 -.4" /></filter>
        </defs>
        <rect width="300" height="420" fill="url(#vip-w)" /><rect width="300" height="420" filter="url(#vip-n)" />
        {([['#e0692a', 142], ['#e3a72f', 126], ['#2fb5a2', 110]] as const).map(([color, r]) => <path key={r} d={arch(r)} fill="none" stroke={color} strokeWidth="11" />)}
        <circle cx="146" cy="168" r="106" fill="#1c0a04" opacity=".4" transform="translate(3 9)" /><circle cx="146" cy="168" r="104" fill="url(#vip-c)" /><circle cx="146" cy="168" r="97" fill="#17110d" />
        <g className="vip-turn">{Array.from({ length: 13 }, (_, i) => <circle key={i} cx="146" cy="168" r={42 + i * 4.2} fill="none" stroke={i % 4 ? '#3f362f' : '#000'} strokeWidth={i % 4 ? .8 : 1.8} />)}<circle cx="146" cy="168" r="37" fill="#e0692a" /><circle cx="146" cy="168" r="33" fill="none" stroke="#fff1cc" strokeWidth="1.5" strokeDasharray="2 4" /><polygon points={starText(146, 169, 24)} fill="#fff1cc" /><circle cx="146" cy="168" r="3.5" fill="#17110d" /></g>
        <path d="M146 168L51 148A97 97 0 0 1 76 101ZM146 168L241 188A97 97 0 0 1 216 235Z" fill="#fff" opacity=".17" />
        <g className="vip-arm"><path d="M258 62V178L222 226" fill="none" stroke="#6e675d" strokeWidth="9" strokeLinejoin="round" /><path d="M258 62V178L222 226" fill="none" stroke="#fffaf0" strokeWidth="5" strokeLinejoin="round" /><rect x="207" y="218" width="19" height="29" rx="3" fill="#1f1812" transform="rotate(38 217 232)" /></g><circle cx="258" cy="72" r="20" fill="#d8cfbf" /><circle cx="258" cy="72" r="12" fill="#4a4039" />
        {SLEEVES.map(([color, x, turn], i) => <g key={color} transform={`rotate(${turn} ${x + 50} 400)`}><rect x={x - 10} y={310 + i % 2 * 7} width="98" height="98" rx="4" fill={color} stroke="#fff" strokeOpacity=".3" />{i === 0 && [10, 19, 28, 37].map(r => <circle key={r} cx={x + 38} cy="374" r={r} fill="none" stroke="#ffe3b0" strokeWidth="4" />)}{i === 1 && [0, 1, 2, 3, 4].map(n => <path key={n} d={`M${x - 10} ${338 + n * 12}q12-13 24.5 0t24.5 0 24.5 0 24.5 0`} fill="none" stroke="#f3e6cc" strokeWidth="4" />)}{i === 2 && Array.from({ length: 12 }, (_, n) => <circle key={n} cx={x + 8 + n % 4 * 21} cy={336 + Math.floor(n / 4) * 20} r={3 + n % 4 * 1.7} fill="#3a2113" />)}{i === 3 && [24, 46, 34, 58, 40, 52].map((h, n) => <rect key={n} x={x + n * 13} y={400 - h} width="8" height={h} fill="#f4b45f" />)}</g>)}
        <rect y="386" width="300" height="34" fill="#5d2f13" /><path d="M0 388H300" stroke="#d9a04a" strokeWidth="2" />
      </svg>
    </span>
  );
}
