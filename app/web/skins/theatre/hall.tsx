import { createHall } from '../kit/hall';
import { Crown } from './parts';
import { hallSounds } from './sounds';

export const { Hall, Badge, crownPage } = createHall({
  look: 'th-hall', title: '榮耀展示台', sounds: hallSounds, pieces: { kind: 'star5', colors: ['#ffe39a', '#e2b04a', '#fff3bf'] },
  Back: () => <span className="th-hall-back" aria-hidden />,
  Front: () => <span className="th-hall-front" aria-hidden><i className="th-big" /><i className="th-big" /></span>
});
export const CrownArt = crownPage(Crown, '看全部 24 枚獎章');
