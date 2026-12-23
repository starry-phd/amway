import './cosmos.css';
import { player } from '../../player/engine';
import { cue, onCue } from '../cue';
import { burst } from '../kit/burst';
import { lively, prefs } from '../kit/prefs';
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

/** 手指最後碰到的地方：愛心、金幣從那裡噴出來。 */
const finger = { x: innerWidth / 2, y: innerHeight / 2, at: 0 };
const brand = () => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();

function celebrate(name: string, level = 0) {
  const { x, y } = finger;
  if (name === 'like') burst({ x, y, kind: 'heart', count: 22, colors: ['#ff5f8f', '#ff9ec0', '#ffd0e0', brand()] });
  if (name === 'favorite') burst({ x, y, kind: 'gem', count: 18, colors: ['#ffd76a', '#8fd4ff', '#d6a8ff', '#fff'] });
  if (name === 'rate') burst({ x, y, kind: 'star', count: 6 + level * 5, colors: ['#ffcf4a', '#ffe9a6', '#ffb02e'] });
  if (name === 'reward') burst({ x: innerWidth / 2, y: innerHeight * .7, kind: 'coin', count: 44, colors: ['#ffd34d', '#ffe9a6', '#ffb52e', '#fff3cf'], power: 1.5, up: 1.1 });
}

const TAPPABLE = 'button, a[href], [role=button], [role=menuitem], summary, label, select';

function mount() {
  const root = document.documentElement, off = new AbortController(), options = { capture: true, passive: true, signal: off.signal };
  let tap = 0;
  addEventListener('pointerdown', event => Object.assign(finger, { x: event.clientX, y: event.clientY, at: performance.now() }), options);
  // 每個按鈕都有輕輕的一聲；如果那個按鈕自己有更特別的聲音，就不重複
  addEventListener('click', event => { const target = event.target as Element | null; if (event.isTrusted && target?.closest?.(TAPPABLE) && !target.closest('[data-silent]') && !tap) tap = window.setTimeout(() => { tap = 0; react('tap', {}); }); }, options);
  const stopCues = onCue((name, detail) => { clearTimeout(tap); tap = 0; react(name, detail); celebrate(name, detail.level); });
  let status = player.get().status;
  const stopPlayer = player.subscribe(() => {
    const now = player.get().status;
    if (now === status) return;
    const mine = performance.now() - finger.at < 4000; // 自己按的才有音效，鎖定畫面或自動下一場不出聲
    if (mine && now === 'playing') cue('play');
    if (mine && now === 'paused' && status === 'playing') cue('pause');
    status = now;
    root.toggleAttribute('data-playing', now === 'playing');
  });
  const effects = () => root.toggleAttribute('data-lite', !lively());
  effects();
  // 抽卡的程式等首頁都好了、使用者也沒開省流量才先下載
  const early = setTimeout(() => { if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) prepareSummon(); }, 6000);
  const stops = [stopCues, stopPlayer, prefs.subscribe(effects), mountStage(), mountTilt('.tilt')];
  return () => { off.abort(); clearTimeout(tap); clearTimeout(early); stops.forEach(stop => stop()); root.removeAttribute('data-lite'); root.removeAttribute('data-playing'); };
}

/** 正要飛去的頁面。飛到一半又點了別頁，就改去後來點的那頁。 */
let heading: (() => void) | undefined;
export default {
  parts: { Frame, HomeLead: HomeRing, TrackCard: StarCard, Artwork: Orbit, Lucky: Summon, RankBadge: Medal, Podium, CrownArt, BatteryArt },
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
