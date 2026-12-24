import { Lantern, LanternInk, NEON, Plush, starLine, Tube } from './art';
import './preview.css';

const WINDOWS = [[18, 128], [30, 150], [62, 112], [74, 134], [62, 160], [218, 108], [232, 128], [218, 150], [262, 132], [276, 156], [262, 178]];
/** 霓虹夜市的小預覽：燈籠、星星招牌、一台攤車。 */
export default function Preview() {
  return (
    <span className="nep">
      <svg viewBox="0 0 300 420" preserveAspectRatio="xMidYMid slice">
        <defs><LanternInk id="nep-l" /><linearGradient id="nep-w" x2="0" y2="1"><stop stopColor="#ffc05a" /><stop offset=".6" stopColor="#a3522f" /><stop offset="1" stopColor="#5c2850" /></linearGradient><radialGradient id="nep-g"><stop stopColor="#ff4fae" stopOpacity=".5" /><stop offset="1" stopColor="#ff4fae" stopOpacity="0" /></radialGradient></defs>
        <circle cx="150" cy="150" r="150" fill="url(#nep-g)" />
        <path d="M0 300V112H46V88H52V112H56V94H98V140H128V120H176V146H206V84H248V118H300V300Z" fill="#190b37" />{WINDOWS.map(([x, y], i) => <rect key={i} x={x} y={y} width="6" height="8" fill={['#ffd76a', '#ff7ac8', '#67e8ff'][i % 3]} opacity=".65" />)}
        <path d="M-6 30Q150 66 306 30" fill="none" stroke="#5d3c94" strokeWidth="2" />
        {[[40, 40], [108, 47], [192, 47], [260, 40]].map(([x, y], i) => <g key={x} transform={`translate(${x} ${y}) scale(.72)`}><g className="nep-swing" style={{ animationDelay: `${i * -.7}s` }}><Lantern id="nep-l" /></g></g>)}
        <rect x="100" y="112" width="100" height="80" rx="16" fill="#12062c" opacity=".85" /><Tube d="M116 112H184a16 16 0 0 1 16 16V176a16 16 0 0 1-16 16H116a16 16 0 0 1-16-16V128a16 16 0 0 1 16-16Z" color={NEON.cyan} w={4} /><g className="nep-sign"><Tube d={starLine(150, 154, 27)} color={NEON.pink} w={5} /></g>
        <path d="M118 192V214M182 192V214" stroke="#7a5aa8" strokeWidth="5" />
        <rect x="26" y="232" width="248" height="112" fill="url(#nep-w)" /><path d="M26 232h10v112H26ZM264 232h10v112h-10Z" fill="#4b2a86" />{Array.from({ length: 9 }, (_, i) => <g key={i}><circle cx={48 + i * 25.5} cy="260" r="8" fill="#ffc94a" opacity=".4" /><circle cx={48 + i * 25.5} cy="260" r="3.6" fill="#fff8d6" /></g>)}
        {Array.from({ length: 10 }, (_, i) => <path key={i} d={`M${14 + i * 27.2} 210h27.200v28a13.6 13 0 0 1-27.2 0Z`} fill={i % 2 ? '#fff3e2' : '#e0246f'} />)}<rect x="14" y="210" width="272" height="14" fill="#fff" opacity=".2" />
        <g transform="translate(92 306) scale(.8)"><Plush color="#ffcf3a" wink={1} /></g><Tube d="M204 278a24 24 0 1 1-.1 0ZM197 291v22l19-11Z" color={NEON.green} w={4} />
        <rect x="16" y="340" width="268" height="16" rx="5" fill="#8a5cc4" /><rect x="16" y="340" width="268" height="5" rx="2.5" fill="#d9b8ff" />
        <rect y="356" width="300" height="64" fill="#0d0624" /><rect x="40" y="368" width="220" height="38" rx="9" fill="#ffd84f" stroke="#2f1b55" strokeWidth="5" /><rect x="60" y="381" width="104" height="11" rx="5.5" fill="#860d1b" /><circle cx="238" cy="387" r="12" fill="#1a0b30" /><path d="M234 381v12l10-6Z" fill="#fff" />
      </svg>
    </span>
  );
}
