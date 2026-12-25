import '../kit/fonts/cactus/cactus.css';
import '../kit/card.css';
import './paper.css';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger } from '../kit/feel';
import { mountSkin } from '../kit/mount';
import { createVeil } from '../kit/veil';
import type { SkinModule } from '../types';
import { cutPaper } from './art';
import { Frame } from './Frame';
import { Badge, CrownArt } from './hall';
import { Awards, Glow, LampArt, PaperTag, Valley } from './parts';
import { mount as valley, paintFor } from './scene';
import { react } from './sounds';
import { prepareSummon, Summon } from './Summon';

const FIRE = ['#ff9a3d', '#e8542f', '#ffd05a'], PAPER = ['#ffd05a', '#fff8e6', '#e8542f', '#d13b5c', '#2f9a7f', '#7fb3c9'];
function celebrate(name: string, level = 0) {
  const { x, y } = finger;
  if (name === 'like') { burst({ x, y, kind: 'heart', count: 9, colors: ['#e8542f', '#ff7a8f'], up: .9 }); burst({ x, y, kind: 'lantern', count: 9, colors: FIRE, up: 1.1 }); }
  if (name === 'favorite') burst({ x, y, kind: 'star5', count: 16, colors: ['#ffd05a', '#fff8e6'] });
  if (name === 'rate') burst({ x, y, kind: 'star5', count: 5 + level * 5, colors: ['#ffd05a', '#ffb52e', '#fff8e6'] });
  if (name === 'reward') { burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'confetti', count: 46, colors: PAPER, power: 1.4, up: 1.1 }); burst({ x: innerWidth / 2, y: innerHeight * .75, kind: 'lantern', count: 14, colors: FIRE, power: 1.1, up: 1.4 }); }
}

export default {
  parts: { Frame, HomeLead: Valley, TrackCard: PaperTag, Artwork: LampArt, Lucky: Summon, RankBadge: Badge, Podium: Awards, CrownArt, BatteryArt: Glow },
  poster: () => import('./poster'),
  dark: true,
  paint: { dark: '#2a1a4a', light: '#fdeedb' },
  mount: mountSkin({ react(name, detail) { react(name, detail); celebrate(name, detail.level); }, stage: valley, prepare: prepareSummon, extra: [cutPaper] }),
  welcome() { cue('reward'); paintFor(location.pathname); },
  aroundNav: createVeil({ look: 'pa-veil', inside: '<i></i><i></i><i></i><i></i><i></i><i></i>', cover: 430, clear: 640, before(path) { cue('travel'); paintFor(path); } })
} satisfies SkinModule;
