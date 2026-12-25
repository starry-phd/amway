import '../kit/fonts/song/song.css';
import '../kit/card.css';
import './theatre.css';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger } from '../kit/feel';
import { mountSkin } from '../kit/mount';
import { createVeil } from '../kit/veil';
import type { SkinModule } from '../types';
import { swag } from './art';
import { Frame } from './Frame';
import { Badge, CrownArt } from './hall';
import { Awards, Goblet, Mirror, Stage, Ticket } from './parts';
import { mount as house, paintFor } from './scene';
import { react } from './sounds';
import { prepareSummon, Summon } from './Summon';

const GOLD = ['#ffe39a', '#e2b04a', '#fff3bf'], PARTY = [...GOLD, '#d62a45', '#fbeed0'];
function celebrate(name: string, level = 0) {
  const { x, y } = finger;
  if (name === 'like') burst({ x, y, kind: 'star5', count: 22, colors: ['#ff5a78', ...GOLD], up: .7 });
  if (name === 'favorite') burst({ x, y, kind: 'star5', count: 18, colors: GOLD });
  if (name === 'rate') burst({ x, y, kind: 'star5', count: 5 + level * 5, colors: GOLD });
  if (name === 'reward') burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'confetti', count: 60, colors: PARTY, power: 1.5, up: 1.1 });
}
/** 布幔的形狀用程式畫，掛成變數給樣式檔用。 */
function hangSwags() {
  const { style } = document.documentElement, { shape, trim } = swag(130, 40);
  style.setProperty('--swag', shape); style.setProperty('--swag-trim', trim);
  return () => { style.removeProperty('--swag'); style.removeProperty('--swag-trim'); };
}

export default {
  parts: { Frame, HomeLead: Stage, TrackCard: Ticket, Artwork: Mirror, Lucky: Summon, RankBadge: Badge, Podium: Awards, CrownArt, BatteryArt: Goblet },
  poster: () => import('./poster'),
  dark: true,
  paint: { dark: '#17060a', light: '#f6ecd8' },
  mount: mountSkin({ react(name, detail) { react(name, detail); celebrate(name, detail.level); }, stage: house, prepare: prepareSummon, extra: [hangSwags] }),
  welcome() { cue('reward'); paintFor(location.pathname); },
  aroundNav: createVeil({ look: 'th-veil', inside: '<i></i><i></i>', cover: 370, clear: 620, before(path) { cue('travel'); paintFor(path); } })
} satisfies SkinModule;
