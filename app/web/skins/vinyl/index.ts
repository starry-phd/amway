import '../kit/fonts/song/song.css';
import '../kit/card.css';
import './vinyl.css';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger } from '../kit/feel';
import { mountSkin } from '../kit/mount';
import { createVeil } from '../kit/veil';
import type { SkinModule } from '../types';
import { wood } from './art';
import { Frame } from './Frame';
import { Badge, CrownArt } from './hall';
import { Charts, HiFi, Picture, Sleeve, Tube } from './parts';
import { mount as room, paintFor } from './scene';
import { react } from './sounds';
import { prepareSummon, Summon } from './Summon';

const RETRO = ['#e0692a', '#e3a72f', '#1f8a80', '#7c2f4b'], GOLD = ['#ffd98a', '#e3a72f', '#fff1cc'];
function celebrate(name: string, level = 0) {
  const { x, y } = finger;
  if (name === 'like') { burst({ x, y, kind: 'heart', count: 12, colors: ['#e0492a', '#f08a4a'], up: .8 }); burst({ x, y, kind: 'note', count: 9, colors: RETRO, up: .9 }); }
  if (name === 'favorite') burst({ x, y, kind: 'note', count: 16, colors: RETRO, up: .7 });
  if (name === 'rate') burst({ x, y, kind: 'star5', count: 5 + level * 5, colors: GOLD });
  if (name === 'reward') { burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'coin', count: 26, colors: GOLD, power: 1.3, up: 1.1 }); burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'note', count: 30, colors: RETRO, power: 1.5, up: 1 }); }
}
/** 木紋用程式畫，掛成變數給樣式檔用。 */
function planks() {
  const { style } = document.documentElement;
  style.setProperty('--wood', wood());
  return () => { style.removeProperty('--wood'); };
}

export default {
  parts: { Frame, HomeLead: HiFi, TrackCard: Sleeve, Artwork: Picture, Lucky: Summon, RankBadge: Badge, Podium: Charts, CrownArt, BatteryArt: Tube },
  poster: () => import('./poster'),
  dark: false,
  paint: { dark: '#150d08', light: '#f0e2c4' },
  mount: mountSkin({ react(name, detail) { react(name, detail); celebrate(name, detail.level); }, stage: room, prepare: prepareSummon, extra: [planks] }),
  welcome() { cue('reward'); paintFor(location.pathname); },
  aroundNav: createVeil({ look: 'vi-veil', inside: '<i><b class="vi-grooves"></b><b class="vi-veil-label"></b><b class="vi-sheen"></b></i>', cover: 430, clear: 560, before(path) { cue('travel'); paintFor(path); } })
} satisfies SkinModule;
