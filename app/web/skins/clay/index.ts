import '../kit/fonts/round/round.css';
import './clay.css';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger } from '../kit/feel';
import { mountSkin } from '../kit/mount';
import { createVeil } from '../kit/veil';
import type { SkinModule } from '../types';
import { Frame } from './Frame';
import { Badge, CrownArt } from './hall';
import { hangClay } from './masks';
import { Artwork, Jar, Playground, Podium, Slab } from './parts';
import { mount as world, paintFor } from './scene';
import { SIX } from './shapes';
import { react } from './sounds';
import { prepareSummon, Summon } from './Summon';

const PINK = ['#ff6f8d', '#ff9db4', '#ffd0db'], GOLD = ['#ffc533', '#ffe08a', '#ff9f43'];
function celebrate(name: string, level = 0) {
  const { x, y } = finger;
  if (name === 'like') { burst({ x, y, kind: 'heart', count: 16, colors: PINK, up: .7 }); burst({ x, y, kind: 'ball', count: 8, colors: SIX, up: .5 }); }
  if (name === 'favorite') burst({ x, y, kind: 'star5', count: 18, colors: GOLD });
  if (name === 'rate') burst({ x, y, kind: 'star5', count: 5 + level * 5, colors: GOLD });
  if (name === 'reward') burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'ball', count: 54, colors: SIX, power: 1.5, up: 1.1 });
}

export default {
  parts: { Frame, HomeLead: Playground, TrackCard: Slab, Artwork, Lucky: Summon, RankBadge: Badge, Podium, CrownArt, BatteryArt: Jar },
  poster: () => import('./poster'),
  dark: false,
  paint: { dark: '#231d4d', light: '#c9ecff' },
  mount: mountSkin({ react(name, detail) { react(name, detail); celebrate(name, detail.level); }, stage: world, prepare: prepareSummon, extra: [hangClay] }),
  welcome() { cue('reward'); paintFor(location.pathname); },
  aroundNav: createVeil({ look: 'cl-veil', inside: '<i></i>'.repeat(6), cover: 440, clear: 560, before(path) { cue('travel'); paintFor(path); } })
} satisfies SkinModule;
