import '../kit/card.css';
import './simple.css';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger } from '../kit/feel';
import { dropMark, mountSkin } from '../kit/mount';
import { lively } from '../kit/prefs';
import { createVeil } from '../kit/veil';
import type { SkinModule } from '../types';
import { Frame } from './Frame';
import { Badge, CrownArt } from './hall';
import { Awards, Framed, Lead, Level, Plain } from './parts';
import { react } from './sounds';
import { prepareSummon, Summon } from './Summon';

/** 只用重點色一個顏色，數量也少：看得到回應，但不花俏。 */
function celebrate(name: string, level = 0) {
  const { x, y } = finger, colors = [getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#b52a18'];
  if (name === 'like') burst({ x, y, kind: 'heart', count: 7, colors, up: .9, power: .8 });
  if (name === 'favorite') burst({ x, y, kind: 'star5', count: 7, colors, power: .8 });
  if (name === 'rate') burst({ x, y, kind: 'star5', count: 2 + level * 2, colors, power: .8 });
  if (name === 'reward') burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'star5', count: 18, colors, power: 1.1, up: 1 });
}

export default {
  parts: { Frame, HomeLead: Lead, TrackCard: Plain, Artwork: Framed, Lucky: Summon, RankBadge: Badge, Podium: Awards, CrownArt, BatteryArt: Level },
  poster: () => import('./poster'),
  dark: false,
  paint: { dark: '#101113', light: '#ffffff' },
  mount: mountSkin({ react(name, detail) { react(name, detail); celebrate(name, detail.level); }, touched(x, y) { if (lively()) dropMark('si-mark', x, y, 520); }, stage: () => () => {}, prepare: prepareSummon }),
  welcome() { cue('reward'); },
  aroundNav: createVeil({ look: 'si-veil', inside: '<i></i><i></i><b></b>', cover: 190, clear: 340, before() { cue('travel'); } })
} satisfies SkinModule;
