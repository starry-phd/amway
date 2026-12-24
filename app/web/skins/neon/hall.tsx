import { createHall } from '../kit/hall';
import { NEON, Tube } from './art';
import { Crown } from './parts';
import { hallSounds } from './sounds';

export const { Hall, Badge, crownPage } = createHall({
  look: 'ne-hall', title: '榮耀大燈箱', sounds: hallSounds, pieces: { kind: 'star5', colors: Object.values(NEON) },
  Back: () => (
    <span className="ne-hall-back" aria-hidden>
      <svg viewBox="0 0 300 400" className="ne-arch"><path d="M40 392V150a110 110 0 0 1 220 0V392Z" fill="#12062c" opacity=".7" /><Tube d="M28 392V150a122 122 0 0 1 244 0V392" color={NEON.cyan} w={4} className="ne-buzz" /><Tube d="M44 392V150a106 106 0 0 1 212 0V392" color={NEON.pink} w={4} /></svg>
    </span>
  ),
  Front: () => <span className="ne-hall-front" aria-hidden><i className="ne-awning" /><i className="ne-hall-shelf" /></span>
});
export const CrownArt = crownPage(Crown, '看全部 24 枚獎章');
