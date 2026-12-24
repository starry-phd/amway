import { CLOUD, Fire, Lantern, Lift, PINE, ridge, Train } from './art';
import './preview.css';

const HILLS = [[5, 236, 58, '#c9527f'], [9, 276, 46, '#8f3f7d'], [21, 318, 36, '#54407f'], [33, 356, 22, '#2c5f7a'], [41, 390, 13, '#fbe8c9']] as const;
/** 紙雕天燈的小預覽：一層一層的紙山，天燈慢慢升起，小火車開過去。 */
export default function Preview() {
  const hill = ([seed, y, high, color]: typeof HILLS[number]) => <path d={ridge(seed, 300, y, high, 44, 440)} fill={color} filter="url(#pap-hill)" />;
  return (
    <span className="pap">
      <svg viewBox="0 0 300 420" preserveAspectRatio="xMidYMid slice">
        <defs><Fire id="pap-fire" /><linearGradient id="pap-sky" x2="0" y2="1"><stop stopColor="#5b3b8c" /><stop offset=".45" stopColor="#e5678a" /><stop offset=".8" stopColor="#ffc27a" /></linearGradient><radialGradient id="pap-halo"><stop stopColor="#ffd074" stopOpacity=".85" /><stop offset="1" stopColor="#ff9a3d" stopOpacity="0" /></radialGradient><filter id="pap-hill" x="-5%" y="-20%" width="110%" height="130%"><feDropShadow dx="0" dy="-4" stdDeviation="4" floodColor="#3a1230" floodOpacity=".45" /></filter><Lift id="pap-lift" dy={4} blur={3} /></defs>
        <path d="M0 0H300V420H0Z" fill="url(#pap-sky)" /><circle cx="226" cy="98" r="46" fill="#ffe9b8" filter="url(#pap-lift)" />
        <g className="pap-cloud"><path transform="translate(66 92) scale(.72)" d={CLOUD} fill="#ffd9cf" filter="url(#pap-lift)" /></g><g className="pap-cloud pap-cloud-2"><path transform="translate(252 152) scale(.62)" d={CLOUD} fill="#ffeade" filter="url(#pap-lift)" /></g>
        {([[44, 60, .24, 0], [132, 44, .19, -3], [268, 44, .26, -5], [30, 190, .32, -7]] as const).map(([x, y, s, wait]) => <g key={x} transform={`translate(${x} ${y}) scale(${s})`}><g className="pap-lamp" style={{ animationDelay: `${wait}s` }}><Lantern id="pap-fire" /></g></g>)}
        {hill(HILLS[0])}{hill(HILLS[1])}
        <g transform="translate(150 188)"><circle r="112" cy="14" fill="url(#pap-halo)" /><g className="pap-main"><g transform="scale(1.02)" filter="url(#pap-lift)"><Lantern id="pap-fire" /></g><path d="M-13-24v44l37-22z" fill="#fff8e6" filter="url(#pap-lift)" /></g></g>
        {hill(HILLS[2])}
        <g className="pap-train"><svg x="0" y="306" width="118" height="24" viewBox="0 0 196 40"><Train /></svg></g><path d="M-10 328H310V332H-10Z" fill="#33203c" />
        {hill(HILLS[3])}{([[34, 344, .5, '#1f7a6d'], [62, 352, .38, '#2f9a7f'], [266, 344, .56, '#1f7a6d'], [238, 354, .36, '#2f9a7f']] as const).map(([x, y, s, color]) => <path key={x} transform={`translate(${x} ${y}) scale(${s})`} d={PINE} fill={color} filter="url(#pap-lift)" />)}{hill(HILLS[4])}
      </svg>
    </span>
  );
}
