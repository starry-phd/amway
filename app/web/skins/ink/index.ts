import './fonts/fonts.css';
import './ink.css';
import { theme } from '../../core/theme';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger, later, mountFeel } from '../kit/feel';
import { lively } from '../kit/prefs';
import type { SkinModule } from '../types';
import { BatteryArt } from './BatteryArt';
import { CrownArt } from './CrownArt';
import { Enso } from './Enso';
import { Frame } from './Frame';
import { HangingScroll } from './HangingScroll';
import { Handscroll } from './Handscroll';
import { hangMasks } from './masks';
import { Podium } from './Podium';
import { Seal } from './Seal';
import { react } from './sounds';
import { prepareSummon, Summon } from './Summon';
import { inkDrop, mountStage, paintFor, sealColor } from './stage';
import { veil } from './veil';

/** 手指按到按鈕，紙上暈開一點墨。視窗開著也看得到。 */
function tapped(x: number, y: number) {
  if (!lively()) return;
  const dot = document.createElement('span');
  dot.className = 'ink-tapped'; dot.popover = 'manual'; dot.ariaHidden = 'true';
  dot.style.left = `${x}px`; dot.style.top = `${y}px`;
  document.body.append(dot);
  dot.showPopover?.();
  setTimeout(() => dot.remove(), 640);
}

const GOLD = ['#c9a14a', '#e6c97e', '#a8802f'];
function celebrate(name: string, level = 0) {
  const { x, y } = finger, seal = sealColor();
  if (name === 'like') { burst({ x, y, kind: 'petal', count: 24, colors: [seal, '#d8707c', '#e9a3a9', '#b8384a'], up: .7 }); inkDrop(x, y, 0, .5, 26, 1.5); }
  if (name === 'favorite') { burst({ x, y, kind: 'blot', count: 16, colors: GOLD }); inkDrop(x, y, .4, 0, 24, 1.4); }
  if (name === 'rate') burst({ x, y, kind: 'blot', count: 5 + level * 5, colors: [...GOLD, seal] });
  if (name === 'reward') burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'coin', count: 40, colors: GOLD, power: 1.5, up: 1.1 });
}

function mount() {
  const root = document.documentElement;
  const palette = () => { root.dataset.palette = theme.get().palette; };
  palette();
  const stops = [theme.subscribe(palette), hangMasks(), mountFeel({ react(name, detail) { react(name, detail); celebrate(name, detail.level); }, touched: tapped }), mountStage(), later(prepareSummon)];
  return () => { stops.forEach(stop => stop()); delete root.dataset.palette; };
}

/** 正要去的頁面。墨還沒蓋滿又點了別頁，就改去後來點的那頁。 */
let heading: (() => void) | undefined;
export default {
  parts: { Frame, HomeLead: Handscroll, TrackCard: HangingScroll, Artwork: Enso, Lucky: Summon, RankBadge: Seal, Podium, CrownArt, BatteryArt },
  poster: () => import('./poster'),
  dark: false,
  paint: { dark: '#111828', light: '#f4ecdb' },
  mount,
  welcome() { cue('travel'); paintFor(location.pathname); },
  /** 換頁：墨從手指按的地方潑開蓋滿，退開後就是新的一頁。 */
  aroundNav(navigate, path, options) {
    cue('travel');
    paintFor(new URL(path, location.href).pathname);
    if (!lively()) return navigate(path, options);
    const flying = Boolean(heading);
    heading = () => navigate(path, options);
    if (flying) return;
    const fresh = performance.now() - finger.at < 1500;
    veil(fresh ? finger.x : innerWidth / 2, fresh ? finger.y : innerHeight / 2, theme.get().dark, () => { const go = heading; heading = undefined; go?.(); });
  }
} satisfies SkinModule;
