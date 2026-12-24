import { starText } from '../kit/art';
import './preview.css';

const FOLD = 'url(#thp-f)', GOLD = 'url(#thp-g)';
const SWAG = (x: number) => <g key={x} transform={`translate(${x} 0)`}><path d="M-6 0H106Q92 74 50 74T-6 0Z" fill="#a8122a" />{[62, 46, 30, 15].map((d, i) => <path key={d} d={`M-6 0H106Q92 ${d} 50 ${d}T-6 0Z`} fill={i % 2 ? '#a8122a' : '#d62a45'} />)}<path d="M-3 0Q8 74 50 74T103 0" fill="none" stroke={GOLD} strokeWidth="5" /><path d="M-1 6Q8 82 50 82T101 6" fill="none" stroke="#e2b04a" strokeWidth="10" strokeDasharray="1.800 2" /></g>;
/** 金色劇院的小預覽：布幕拉開，聚光燈下的一座金星。 */
export default function Preview() {
  return (
    <span className="thp">
      <span className="thp-rays" />
      <svg viewBox="0 0 300 420" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="thp-g" x2="0" y2="1"><stop stopColor="#fff3bf" /><stop offset=".45" stopColor="#e2b04a" /><stop offset=".56" stopColor="#a87420" /><stop offset="1" stopColor="#f7dc8c" /></linearGradient>
          <linearGradient id="thp-f" gradientUnits="userSpaceOnUse" x2="26" spreadMethod="repeat"><stop stopColor="#5c0613" /><stop offset=".32" stopColor="#c3182f" /><stop offset=".5" stopColor="#e8405a" /><stop offset=".7" stopColor="#9c0f24" /><stop offset="1" stopColor="#5c0613" /></linearGradient>
          <linearGradient id="thp-b" x2="0" y2="1"><stop stopColor="#fff4cf" stopOpacity=".7" /><stop offset="1" stopColor="#fff4cf" stopOpacity=".04" /></linearGradient>
        </defs>
        <path d="M0 318H300V420H0Z" fill="#6b3512" />{[-4, -3, -2, -1, 0, 1, 2, 3, 4].map(i => <path key={i} d={`M${150 + i * 34} 318L${150 + i * 62} 420`} stroke="#2a1206" strokeWidth="1.500" />)}
        <g className="thp-beam"><path d="M58 0H80L214 340H92Z" fill="url(#thp-b)" /></g><g className="thp-beam thp-beam-2"><path d="M242 0H220L86 340H208Z" fill="url(#thp-b)" /></g>
        <ellipse cx="150" cy="342" rx="92" ry="20" fill="#ffe9b0" opacity=".5" />
        <path d="M141 254H159L168 312H132Z" fill={GOLD} /><path d="M112 312H188L196 326H104Z" fill={GOLD} /><rect x="98" y="326" width="104" height="22" fill="#1c0a08" stroke={GOLD} strokeWidth="2.500" />
        <polygon points={starText(150, 208, 66)} fill={GOLD} stroke="#fff3bf" strokeWidth="3" strokeLinejoin="round" />{[0, 1, 2, 3, 4].map(i => { const a = -Math.PI / 2 + i * Math.PI * .4, b = a + Math.PI / 5; return <path key={i} d={`M150 208L${150 + 66 * Math.cos(a)} ${208 + 66 * Math.sin(a)}L${150 + 30.400 * Math.cos(b)} ${208 + 30.400 * Math.sin(b)}Z`} fill="#6d440a" opacity=".34" />; })}
        {[0, 1].map(side => <g key={side} transform={side ? 'translate(300 0) scale(-1 1)' : undefined}><path d="M-4 0H92C88 150 62 196 26 226 40 292 48 350 50 420H-4Z" fill={FOLD} /><path d="M-4 214Q14 236 33 220" fill="none" stroke={GOLD} strokeWidth="9" strokeLinecap="round" /></g>)}
        {[0, 100, 200].map(SWAG)}<path d="M0 3H300" stroke={GOLD} strokeWidth="6" />
        <rect x="66" y="362" width="168" height="38" rx="19" fill={GOLD} stroke="#7a4e10" /><path d="M140 371v20l18-10z" fill="#4a0b14" />
      </svg>
    </span>
  );
}
