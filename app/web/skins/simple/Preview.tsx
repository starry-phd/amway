import './preview.css';

const Bar = ({ x, y, width, strong }: { x: number; y: number; width: number; strong?: boolean }) => <rect className={strong ? 'sip-ink' : 'sip-soft'} x={x} y={y} width={width} height="4" rx="2" />;
/** 人像：一個圓頭加肩膀。 */
const Face = ({ x, y, size }: { x: number; y: number; size: number }) => (
  <svg x={x} y={y} width={size} height={size} viewBox="0 0 24 24"><rect className="sip-photo" width="24" height="24" rx="5" /><circle className="sip-person" cx="12" cy="9.4" r="4" /><path className="sip-person" d="M4.4 24C4.4 18 7.4 15.4 12 15.4S19.6 18 19.6 24Z" /></svg>
);

/** 至尊簡約的小預覽：用版面畫出首頁的樣子，不放文字（擁有者 2026-12-25 指定）。 */
export default function Preview() {
  return (
    <svg className="sip" viewBox="0 0 100 140">
      <rect className="sip-line" x="8" y="9" width="84" height="13" rx="6.5" /><circle className="sip-glass" cx="16.5" cy="15" r="2.7" /><path className="sip-glass" d="M18.6 17.1L20.8 19.3" /><Bar x={26} y={13.5} width={30} />
      <rect className="sip-line" x="8" y="28" width="84" height="50" rx="7" />
      <Face x={13} y={33} size={22} /><Bar x={40} y={35} width={44} strong /><Bar x={40} y={42.5} width={32} strong /><Bar x={40} y={50} width={22} />
      <rect className="sip-red sip-play" x="13" y="61" width="74" height="12" rx="6" /><path className="sip-tri" d="M47.4 63.6V70.4L53.4 67Z" />
      {[84, 103].map((y, i) => <g key={y}><rect className="sip-line" x="8" y={y} width="84" height="16" rx="5" /><Face x={11} y={y + 2.5} size={11} /><Bar x={27} y={y + 4} width={i ? 40 : 48} strong /><Bar x={27} y={y + 9.6} width={i ? 26 : 20} /></g>)}
      <rect className="sip-track" x="8" y="121" width="84" height="2" rx="1" /><rect className="sip-red sip-run" x="8" y="121" width="84" height="2" rx="1" />
      {[16, 33, 50, 67, 84].map(x => <circle key={x} className={x === 50 ? 'sip-red' : 'sip-soft'} cx={x} cy="131" r={x === 50 ? 4 : 2.8} />)}
    </svg>
  );
}
