import './cosmos.css';
import { cue } from '../cue';
import { burst } from '../kit/burst';
import { finger, later, mountFeel } from '../kit/feel';
import { lively } from '../kit/prefs';
import { mountTilt } from '../kit/tilt';
import type { SkinModule } from '../types';
import { BatteryArt } from './BatteryArt';
import { CrownArt } from './CrownArt';
import { Frame } from './Frame';
import { HomeRing } from './HomeRing';
import { Medal } from './Medal';
import { Orbit } from './Orbit';
import { Podium } from './Podium';
import { react } from './sounds';
import { mountStage, warpTo } from './stage';
import { StarCard } from './StarCard';
import { prepareSummon, Summon } from './Summon';

const brand = () => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();

function celebrate(name: string, level = 0) {
  const { x, y } = finger;
  if (name === 'like') burst({ x, y, kind: 'heart', count: 22, colors: ['#ff5f8f', '#ff9ec0', '#ffd0e0', brand()] });
  if (name === 'favorite') burst({ x, y, kind: 'gem', count: 18, colors: ['#ffd76a', '#8fd4ff', '#d6a8ff', '#fff'] });
  if (name === 'rate') burst({ x, y, kind: 'star', count: 6 + level * 5, colors: ['#ffcf4a', '#ffe9a6', '#ffb02e'] });
  if (name === 'reward') burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'coin', count: 44, colors: ['#ffd34d', '#ffe9a6', '#ffb52e', '#fff3cf'], power: 1.5, up: 1.1 });
}

function mount() {
  const stops = [mountFeel({ react(name, detail) { react(name, detail); celebrate(name, detail.level); } }), mountStage(), mountTilt('.tilt'), later(prepareSummon)];
  return () => stops.forEach(stop => stop());
}

/** 正要飛去的頁面。飛到一半又點了別頁，就改去後來點的那頁。 */
let heading: (() => void) | undefined;
export default {
  parts: { Frame, HomeLead: HomeRing, TrackCard: StarCard, Artwork: Orbit, Lucky: Summon, RankBadge: Medal, Podium, CrownArt, BatteryArt },
  poster: () => import('./poster'),
  dark: true,
  paint: { dark: '#070a1c', light: '#eef0fb' },
  mount,
  welcome() {
    cue('travel');
    warpTo(location.pathname);
    burst({ x: innerWidth / 2, y: innerHeight / 2, kind: 'star', count: 60, colors: ['#fff', '#ffe08a', '#a9c8ff', brand()], power: 1.8 });
  },
  /** 換頁：這一頁往鏡頭飛走、星空進入曲速，新的一頁從遠方飛進來（飛進來的部分在 cosmos.css）。 */
  aroundNav(navigate, path, options) {
    cue('travel');
    warpTo(new URL(path, location.href).pathname);
    const page = document.getElementById('main');
    const flying = Boolean(heading);
    if (!page || !lively()) return navigate(path, options);
    heading = () => navigate(path, options);
    if (flying) return;
    page.style.transformOrigin = `50% ${Math.round(scrollY + innerHeight * .45 - page.offsetTop)}px`;
    const away = page.animate([{ opacity: 1, transform: 'perspective(1000px)' }, { opacity: 0, transform: 'perspective(1000px) translateZ(380px)' }], { duration: 170, easing: 'cubic-bezier(.5, 0, .9, .5)', fill: 'forwards' });
    const go = () => { if (!heading) return; const land = heading; heading = undefined; clearTimeout(late); land(); requestAnimationFrame(() => { away.cancel(); page.style.transformOrigin = ''; }); };
    away.onfinish = go;
    const late = setTimeout(go, 320); // 動畫被瀏覽器暫停也一定會換頁
  }
} satisfies SkinModule;
