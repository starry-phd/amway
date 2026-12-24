import { createHall } from '../kit/hall';
import { Crown } from './parts';
import { hallSounds } from './sounds';

export const { Hall, Badge, crownPage } = createHall({
  look: 'si-hall', title: '獎章館', sounds: hallSounds,
  Back: () => <span className="si-hall-back" aria-hidden />
});
export const CrownArt = crownPage(Crown, '看全部 24 枚獎章');
