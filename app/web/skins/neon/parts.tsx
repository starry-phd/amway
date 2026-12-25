import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { minutesLabel } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { lazyPaint } from '../../features/shared/lazyPaint';
import { TrackMenu } from '../../features/shared/TrackMenu';
import { player } from '../../player/engine';
import { Cover, cx, PlayingBars } from '../../ui';
import { cue } from '../cue';
import { appear } from '../kit/appear';
import { CardActs, CardBy, CardFacts, CardLock, CardPlay, CardTitle, PlayIcon, useCard, usePlaying } from '../kit/card';
import { useFeatured } from '../kit/featured';
import { lively } from '../kit/prefs';
import { createStand } from '../kit/stand';
import { useSwipe } from '../kit/swipe';
import type { SkinParts } from '../types';
import { NEON, Plush, starLine, Tube } from './art';

/** 首頁：一台一台推過來的攤車。左右撥一下，這台推走，下一台進來。先放聽到一半的，再放最新的。 */
export function Carts({ tracks }: SkinParts['HomeLead']) {
  const { list, resume } = useFeatured(tracks);
  return list.length > 2 ? <Lane key={list.map(({ id }) => id).join()} list={list} resume={resume} /> : null;
}
function Lane({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const [at, setAt] = useState(0), [away, setAway] = useState(0), [from, setFrom] = useState(1);
  const timer = useRef(0), goal = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = (index: number, way = index >= goal.current ? 1 : -1) => {
    const next = (index + list.length) % list.length;
    if (next === goal.current) return;
    goal.current = next; cue('select'); setFrom(way);
    if (!lively()) { setAt(next); return; }
    setAway(way); clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setAt(goal.current); setAway(0); }, 260);
  };
  const { swipe } = useSwipe({ onStep: step => go(goal.current + step, step) });
  const track = list[at], { on, loading, left, done, press } = usePlaying(track), again = resume.has(track.id) || on;
  return (
    <section aria-label="繼續收聽與最新錄音" className="ne-lane">
      <div className={cx('ne-cart', on && 'ne-cart-on')} key={track.id} data-away={away || undefined} style={{ '--from': from } as React.CSSProperties} {...swipe}>
        <span className="ne-sign"><i className="ne-frameline" aria-hidden />{again ? '繼續收聽' : '今晚必聽'}</span>
        <span className="ne-awning" aria-hidden />
        <div className="ne-shop">
          <span className="ne-string" aria-hidden />
          <button type="button" onClick={press} aria-label={`${on ? '暫停' : '播放'}：${track.title}`} className="ne-dish">
            <Dial done={done} on={on} /><span className="ne-dish-face"><Cover track={track} full eager /></span>
            <span className="ne-dish-play" aria-hidden><PlayIcon on={on} loading={loading} size={26} /></span>
          </button>
          <Link href={to.track(track.id)} className="ne-menu">
            <small>{again ? `還剩 ${left} 分鐘` : minutesLabel(track.duration)}</small>
            <b className="line-clamp-3">{track.title}</b><span className="line-clamp-2">{track.speakers.join('、')}</span>
          </Link>
        </div>
        <span className="ne-counter" aria-hidden /><Goods />
        <span className="ne-wheel" aria-hidden /><span className="ne-wheel ne-wheel-2" aria-hidden />
      </div>
      <div className="ne-lamps">{list.map((item, i) => <button key={item.id} type="button" aria-label={`第 ${i + 1} 攤：${item.title}`} aria-pressed={i === at} onClick={() => go(i)}><i /></button>)}</div>
    </section>
  );
}
/** 檯面上的東西：珍奶、星星娃娃。 */
const Goods = () => (
  <svg viewBox="0 0 120 56" className="ne-goods" aria-hidden>
    <g transform="translate(88 32) scale(.56)"><Plush color="#ffcf3a" wink={1} /></g>
    <path d="M32 20 39 2" stroke="#ff5a86" strokeWidth="4" strokeLinecap="round" /><path d="M20 16H46L42 54H24Z" fill="#fff" opacity=".35" /><path d="M21.5 24H44.500L41.5 53H24.500Z" fill="#c98a52" /><path d="M21.5 24H44.500L44 29H22Z" fill="#f3d9b4" />{[[28, 49], [33, 50], [38, 49], [30, 44], [36, 45]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.4" fill="#3a1a10" />)}<path d="M18 16A15 9 0 0 1 48 16Z" fill="#fff" opacity=".55" />
  </svg>
);
/** 圍在照片外面的霓虹圈：亮起來的那一段就是聽到哪裡。 */
const ROUND = 'M100 6a94 94 0 1 1-.1 0Z', INNER = 'M100 17a83 83 0 1 1-.1 0Z';
const Dial = ({ done, on }: { done: number; on: boolean }) => (
  <svg viewBox="0 0 200 200" className={cx('ne-dial', on && 'ne-dial-on')} aria-hidden>
    <path d={ROUND} fill="none" stroke="currentColor" strokeWidth="6" className="ne-glass" />
    {done > 0 && <g fill="none" strokeLinecap="round" style={{ '--done': done } as React.CSSProperties} className="ne-lit">{[[20, .16], [12, .3], [6, 1]].map(([w, o]) => <path key={w} d={ROUND} pathLength="100" stroke={NEON.pink} strokeWidth={w} opacity={o} />)}<path d={ROUND} pathLength="100" stroke="#fff" strokeWidth="2.2" opacity=".9" /></g>}
    <Tube d={INNER} color={NEON.cyan} w={3.4} className="ne-buzz" />
  </svg>
);

/** 一場錄音是一塊燈箱招牌，第一次捲到時會閃兩下才亮；播放時一圈跑馬燈繞著跑。顏色由樣式輪流換。 */
export function SignCard({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const card = useCard(track), show = useMemo(() => appear(`track-${track.id}`, 'ne-in'), [track.id]);
  return (
    <article {...lazyPaint(track.id, 170)} className="kc-slot ne-slot">
      <div ref={show} className={cx('kc-card ne-box', card.on && 'ne-live')}>
        <div className="ne-photo">
          <Cover track={track} eager={eager} />
          {card.playing && <span className="ne-photo-bars"><PlayingBars className="h-5" /></span>}
          {card.lock && <CardLock lock={card.lock} />}
        </div>
        <div className="ne-words">
          <CardTitle track={track} /><CardBy track={track} /><CardFacts track={track} />
          <div className="ne-foot"><CardActs track={track} />{!card.lock && <CardPlay track={track} card={card} className="ne-knob" />}</div>
        </div>
        {menu && <div className="kc-menu">{menu}</div>}
        {card.progress > 0 && <span className="ne-heard" aria-hidden><i style={{ width: `${card.progress}%` }} /></span>}
      </div>
    </article>
  );
}

/** 錄音頁與播放器的大照片：霓虹圈，粉紅色亮到哪裡就是聽到哪裡，播放時外圈跟著往外跳。 */
export function NeonRing({ track, place }: SkinParts['Artwork']) {
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  const done = player.use(state => { const at = state.track?.id === track.id ? state.position : track.listen?.position || 0; return track.duration ? Math.round(Math.min(1, at / track.duration) * 200) / 200 : 0; });
  return (
    <div className={cx('ne-ring', `ne-ring-${place}`, playing && 'ne-ring-on')}>
      <span className="ne-waves" aria-hidden><i /><i /><i /></span>
      <Dial done={done} on={playing} /><Cover track={track} full eager />
      <svg viewBox="0 0 200 200" className="ne-charms" aria-hidden><Tube d={starLine(180, 28, 15)} color={NEON.gold} w={3.2} className="ne-buzz" /><Tube d="M17 178a6 5 0 1 1-1.5-5V152L34 147v22a6 5 0 1 1-1.5-5" color={NEON.green} w={3} /></svg>
    </div>
  );
}

/** 頒獎台：三根霓虹燈箱柱。 */
const LIT = ['', NEON.gold, NEON.cyan, '#ff9a5c'];
export const Columns = createStand({
  look: 'ne-stand',
  Over: ({ place }) => <svg viewBox="0 0 120 120" className="ne-halo">{place === 1 && <Tube d="M36 0 31-27 47-14 60-34 73-14 89-27 84 0Z" color={NEON.gold} w={3.6} className="ne-buzz" />}<Tube d="M60 5a55 55 0 1 1-.1 0Z" color={LIT[place] || LIT[3]} w={4} /></svg>,
  Block: ({ place }) => <span className="ne-column" style={{ '--lit': LIT[place] || LIT[3] } as React.CSSProperties}><b>{place}</b></span>
});

/** 皇冠：一座霓虹燈招牌，光芒一格一格往外跑。 */
export const Crown = () => (
  <svg viewBox="0 0 300 210" className="ne-crown" aria-hidden>
    <g className="ne-crown-rays">{Array.from({ length: 13 }, (_, i) => { const a = Math.PI + i * Math.PI / 12, c = Math.cos(a), s = Math.sin(a); return <g key={i} style={{ animationDelay: `${(i % 3) * .3}s` }}><Tube d={`M${150 + 118 * c} ${128 + 108 * s}L${150 + 138 * c} ${128 + 124 * s}`} color={[NEON.pink, NEON.cyan, NEON.violet][i % 3]} w={3.6} /></g>; })}</g>
    <path d="M84 150 68 76 112 108 150 46 188 108 232 76 216 150Z" fill="#ffc83a" opacity=".13" />
    <Tube d="M84 150 68 76 112 108 150 46 188 108 232 76 216 150Z" color={NEON.gold} w={5.5} className="ne-buzz" /><Tube d="M80 166H220M86 182H214" color={NEON.gold} w={5} />
    <Tube d="M68 58a8 8 0 1 1-.1 0ZM232 58a8 8 0 1 1-.1 0Z" color={NEON.cyan} w={3.6} /><Tube d="M150 22a10 10 0 1 1-.1 0Z" color={NEON.pink} w={4} /><Tube d={starLine(150, 122, 17)} color={NEON.pink} w={3.6} /><Tube d="M108 128l7 9-7 9-7-9ZM192 128l7 9-7 9-7-9Z" color={NEON.green} w={3} />
    <path d="M100 200V184M200 200V184" stroke="var(--rim)" strokeWidth="4" /><path d="M70 202H230" stroke="var(--rim)" strokeWidth="7" strokeLinecap="round" />
  </svg>
);

/** 珍珠奶茶：電池愈多，杯子愈滿。用對數，十顆和一千顆都看得出差別。 */
const CUP = 'M22 40H98L88 146Q87 152 80 152H40Q33 152 32 146Z', PEARLS = [[44, 143], [56, 145], [68, 144], [78, 141], [50, 134], [62, 135], [73, 132], [42, 131], [57, 124], [79, 123]];
export function MilkTea({ amount }: SkinParts['BatteryArt']) {
  const level = Math.min(.94, .18 + Math.log10(Math.max(1, amount)) * .24);
  return (
    <svg viewBox="0 0 120 160" className="ne-tea" aria-hidden>
      <defs><clipPath id="ne-cup"><path d={CUP} /></clipPath><linearGradient id="ne-milk" x2="0" y2="1"><stop stopColor="#ffe3bd" /><stop offset=".4" stopColor="#e6ae74" /><stop offset="1" stopColor="#b87442" /></linearGradient></defs>
      <path d="M64 44 76 1" stroke="#ff5a96" strokeWidth="9" strokeLinecap="round" /><path d="M62.5 42 74.5 0" stroke="#ffb3d2" strokeWidth="2.5" strokeLinecap="round" />
      <path d={CUP} fill="rgb(255 255 255 / .2)" />
      <g clipPath="url(#ne-cup)"><g transform={`translate(0 ${152 - level * 112})`}><path className="ne-tea-wave" d="M-120 3Q-105-4-90 3T-60 3T-30 3T0 3T30 3T60 3T90 3T120 3T150 3T180 3T210 3T240 3V130H-120Z" fill="url(#ne-milk)" /></g>{PEARLS.map(([x, y], i) => <g key={i} className="ne-pearl" style={{ animationDelay: `${i * -.37}s` }}><circle cx={x} cy={y} r="6" fill="#2c120c" /><circle cx={x - 2} cy={y - 2} r="1.7" fill="#fff" opacity=".6" /></g>)}<path d="M34 50 42 140" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity=".45" /></g>
      <Tube d={CUP} color={NEON.cyan} w={3.2} /><path d="M20 38Q24 12 60 12T100 38Z" fill="rgb(255 255 255 / .28)" /><Tube d="M20 38Q24 12 60 12T100 38" color={NEON.pink} w={3.2} /><Tube d="M15 39H105" color={NEON.pink} w={4.6} />
      <g transform="translate(60 88) scale(.36)"><Plush color="#ffcf3a" wink={1} /></g>
    </svg>
  );
}
