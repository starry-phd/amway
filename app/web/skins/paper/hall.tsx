import { createHall } from '../kit/hall';
import { Hoops } from './art';
import { Crown } from './parts';
import { hallSounds } from './sounds';

export const { Hall, Badge, crownPage } = createHall({
  look: 'pa-hall', title: '紙雕獎章館', sounds: hallSounds, pieces: { kind: 'star5', colors: ['#ffd05a', '#fff8e6', '#ff9a3d'] },
  Back: () => <Hoops className="pa-hall-back" />,
  Front: () => <span className="pa-hall-front" aria-hidden><i /><i /></span>
});
export const CrownArt = crownPage(Crown, '看全部 24 枚獎章');
