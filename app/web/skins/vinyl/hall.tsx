import { createHall } from '../kit/hall';
import { Crown } from './parts';
import { hallSounds } from './sounds';

const TUBES = [['#ff5a2a', 176], ['#ffc53d', 160], ['#2fd0b4', 144]] as const;
export const { Hall, Badge, crownPage } = createHall({
  look: 'vi-hall', title: '榮耀點唱機', sounds: hallSounds, pieces: { kind: 'note', colors: ['#ffc53d', '#ff7a3a', '#2fd0b4', '#fff1cc'] },
  Back: () => <span className="vi-hall-back" aria-hidden><svg viewBox="0 0 390 500" preserveAspectRatio="xMidYMin meet">{TUBES.map(([color, r]) => <g key={r} fill="none"><path d={`M${195 - r} 900V210A${r} ${r} 0 0 1 ${195 + r} 210V900`} stroke={color} strokeWidth="11" /><path d={`M${195 - r} 900V210A${r} ${r} 0 0 1 ${195 + r} 210V900`} stroke="#fff" strokeOpacity=".7" strokeWidth="3" /></g>)}</svg><i><b className="vi-grooves" /></i></span>
});
export const CrownArt = crownPage(Crown, '看全部 24 枚獎章');
