import { createHall } from '../kit/hall';
import { Clay } from './art';
import { Crown } from './parts';
import { SIX } from './shapes';
import { hallSounds } from './sounds';

/** 獎章館：獎章站在黏土蛋糕台上，兩邊有樹和蘑菇。 */
export const { Hall, Badge, crownPage } = createHall({
  look: 'cl-hall', title: '獎章樂園', sounds: hallSounds, pieces: { kind: 'ball', colors: SIX },
  Back: () => <span className="cl-hall-back" aria-hidden><Clay shape="rainbow" /><Clay shape="cloud" /><Clay shape="cloud" /><i className="cl-hall-hill" /><i className="cl-cake cl-cake-low" /><i className="cl-cake" /></span>,
  Front: () => <span className="cl-hall-front" aria-hidden><Clay shape="mushroom" /><Clay shape="flower" /><Clay shape="tree" /></span>
});
export const CrownArt = crownPage(Crown, '看全部 24 枚獎章');
