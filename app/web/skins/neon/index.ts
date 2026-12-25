import '../kit/fonts/round/round.css';
import '../kit/card.css';
import './neon.css';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger } from '../kit/feel';
import { mountSkin } from '../kit/mount';
import { createVeil } from '../kit/veil';
import type { SkinModule } from '../types';
import { NEON } from './art';
import { Frame } from './Frame';
import { Badge, CrownArt } from './hall';
import { Carts, Columns, MilkTea, NeonRing, SignCard } from './parts';
import { mount as street, paintFor } from './scene';
import { react } from './sounds';
import { prepareSummon, Summon } from './Summon';

const LIGHTS = Object.values(NEON);
function celebrate(name: string, level = 0) {
  const { x, y } = finger;
  if (name === 'like') burst({ x, y, kind: 'heart', count: 20, colors: [NEON.pink, '#ff8fcb', NEON.gold], up: .7 });
  if (name === 'favorite') burst({ x, y, kind: 'star5', count: 18, colors: LIGHTS });
  if (name === 'rate') burst({ x, y, kind: 'star5', count: 5 + level * 5, colors: [NEON.gold, '#fff2bd', NEON.pink] });
  if (name === 'reward') burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'coin', count: 50, colors: [NEON.gold, '#ffe58a', '#f2a61e'], power: 1.5, up: 1.1 });
}

export default {
  parts: { Frame, HomeLead: Carts, TrackCard: SignCard, Artwork: NeonRing, Lucky: Summon, RankBadge: Badge, Podium: Columns, CrownArt, BatteryArt: MilkTea },
  poster: () => import('./poster'),
  dark: true,
  paint: { dark: '#0d0624', light: '#fdeee6' },
  mount: mountSkin({ react(name, detail) { react(name, detail); celebrate(name, detail.level); }, stage: street, prepare: prepareSummon }),
  welcome() { cue('reward'); paintFor(location.pathname); },
  aroundNav: createVeil({ look: 'ne-veil', inside: '<i></i>', cover: 360, clear: 480, before(path) { cue('travel'); paintFor(path); } })
} satisfies SkinModule;
