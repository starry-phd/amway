import type { SkinParts } from '../types';

const GOURD = 'M60 22C47 22 39 32 39 45c0 9 5 15 5 21 0 8-24 17-24 48 0 26 18 42 40 42s40-16 40-42c0-31-24-40-24-48 0-6 5-12 5-21 0-13-8-23-21-23Z';
/** 裝仙氣的葫蘆：電池愈多，裡面的金液愈滿，會晃。用對數，十顆和一千顆都看得出差別。 */
export function BatteryArt({ amount }: SkinParts['BatteryArt']) {
  const level = Math.min(.94, .12 + Math.log10(Math.max(1, amount)) * .24);
  return (
    <svg className="ink-flask" viewBox="0 0 120 170" aria-hidden>
      <defs><clipPath id="ink-flask-body"><path d={GOURD} /></clipPath></defs>
      <path d={GOURD} fill="rgb(255 246 222 / .1)" />
      <g clipPath="url(#ink-flask-body)">
        <g style={{ transform: `translateY(${156 - level * 132}px)` }}>
          <path className="ink-flask-wave ink-flask-back" d="M-120 4Q-105-3-90 4T-60 4T-30 4T0 4T30 4T60 4T90 4T120 4T150 4T180 4T210 4T240 4V170H-120Z" />
          <path className="ink-flask-wave" d="M-120 6Q-105 13-90 6T-60 6T-30 6T0 6T30 6T60 6T90 6T120 6T150 6T180 6T210 6T240 6V170H-120Z" />
        </g>
        {[0, 1, 2, 3, 4].map(i => <circle key={i} cx={38 + i * 11} cy={150} r={1.2 + i % 3 * .8} className="ink-flask-bubble" style={{ animationDelay: `${i * -.9}s`, animationDuration: `${3 + i % 3}s` }} />)}
      </g>
      <path d={GOURD} fill="none" stroke="#f4e6c2" strokeWidth="3.2" strokeLinecap="round" strokeDasharray="230 9 120 5" />
      <path d="M60 21C59 13 64 9 71 6" fill="none" stroke="#f4e6c2" strokeWidth="4" strokeLinecap="round" />
      <path d="M44 66C52 72 68 72 76 66M44 66C37 78 30 79 24 90M46 68C44 80 40 84 39 96" fill="none" stroke="#e25a3c" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
