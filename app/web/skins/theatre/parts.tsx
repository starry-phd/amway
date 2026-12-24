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
import { Gilt, GoldStar } from './art';

/** 首頁的舞台：左右撥一下，布幕拉上、換人、再拉開。先放聽到一半的，再放最新的。 */
export function Stage({ tracks }: SkinParts['HomeLead']) {
  const { list, resume } = useFeatured(tracks);
  return list.length > 2 ? <Acts key={list.map(({ id }) => id).join()} list={list} resume={resume} /> : null;
}
function Acts({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const [at, setAt] = useState(0), [shut, setShut] = useState(lively);
  const timer = useRef(0), goal = useRef(0);
  useEffect(() => { timer.current = window.setTimeout(() => setShut(false), 260); return () => clearTimeout(timer.current); }, []);
  const go = (index: number) => {
    const next = (index + list.length) % list.length;
    if (next === goal.current) return;
    goal.current = next;
    cue('select');
    if (!lively()) { setAt(next); return; }
    setShut(true); clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setAt(goal.current); timer.current = window.setTimeout(() => setShut(false), 90); }, 380);
  };
  const { swipe } = useSwipe({ onStep: step => go(goal.current + step) });
  const track = list[at], { on, loading, left, done, press } = usePlaying(track);
  return (
    <section aria-label="繼續收聽與最新錄音" className="th-show" data-shut={shut || undefined}>
      <div className="th-set" {...swipe}>
        <span className="th-rays" aria-hidden /><span className="th-boards" aria-hidden />
        <span className="th-beam" aria-hidden /><span className="th-beam th-beam-right" aria-hidden />
        <button type="button" onClick={press} aria-label={`${on ? '暫停' : '播放'}：${track.title}`} className={cx('th-star', on && 'th-star-on')} key={track.id}>
          <span className="th-star-burst" aria-hidden /><span className="th-star-face"><Cover track={track} full eager /></span>
          <span className="th-star-play" aria-hidden><PlayIcon on={on} loading={loading} size={30} /></span>
        </button>
        <span className="th-half" aria-hidden /><span className="th-half th-half-right" aria-hidden /><span className="th-swags" aria-hidden />
      </div>
      <div className="th-lamps">{list.map((item, i) => <button key={item.id} type="button" aria-label={`第 ${i + 1} 位：${item.title}`} aria-pressed={i === at} onClick={() => go(i)}><i /></button>)}</div>
      <Link href={to.track(track.id)} key={track.id} className="th-bill">
        <b className="line-clamp-2">{track.title}</b>
        <span><span className="th-bill-who">{track.speakers.join('、')}</span>　{resume.has(track.id) || on ? `還剩 ${left} 分鐘` : minutesLabel(track.duration)}</span>
        {done > 0 && <i className="th-bill-done" aria-hidden style={{ width: `${done * 100}%` }} />}
      </Link>
    </section>
  );
}

/** 一場錄音是一張入場券。按下播放，票根就撕開。 */
export function Ticket({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const card = useCard(track), show = useMemo(() => appear(`track-${track.id}`, 'th-in'), [track.id]);
  return (
    <article {...lazyPaint(track.id, 176)} className="kc-slot th-slot">
      <div ref={show} className={cx('kc-card th-ticket', card.on && 'th-torn')}>
        <div className="th-stub">
          <Cover track={track} eager={eager} />
          {card.playing && <span className="th-stub-bars"><PlayingBars className="h-5" /></span>}
          {card.lock ? <CardLock lock={card.lock} /> : <CardPlay track={track} card={card} className="th-punch" />}
        </div>
        <div className="th-admit">
          <CardTitle track={track} /><CardBy track={track} />
          <CardFacts track={track} /><CardActs track={track} />
          {card.progress > 0 && <span className="th-heard" aria-hidden><i style={{ width: `${card.progress}%` }} /></span>}
          {menu && <div className="kc-menu">{menu}</div>}
        </div>
      </div>
    </article>
  );
}

/** 後台化妝鏡：四周一圈燈泡，聽了多少就亮幾顆，播放時燈會跑。 */
const BULBS = Array.from({ length: 40 }, (_, i) => { const side = Math.floor(i / 10), k = (i % 10 + .5) * 18.4 + 8; return [[k, 8], [192, k], [200 - k, 192], [8, 200 - k]][side]; });
export function Mirror({ track, place }: SkinParts['Artwork']) {
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  const lit = player.use(state => { const at = state.track?.id === track.id ? state.position : track.listen?.position || 0; return track.duration ? Math.ceil(at / track.duration * 40) : 0; });
  return (
    <div className={cx('th-mirror', `th-mirror-${place}`, playing && 'th-singing')}>
      <svg viewBox="0 0 200 200" aria-hidden><defs><Gilt id="th-mirror" /></defs><rect x="1" y="1" width="198" height="198" rx="12" fill="url(#th-mirror-v)" /><rect x="3" y="3" width="194" height="194" rx="10" fill="#4a0b14" /><rect x="14.500" y="14.500" width="171" height="171" rx="5" fill="none" stroke="url(#th-mirror-h)" strokeWidth="3" />{BULBS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="3.300" className={i < lit ? 'th-bulb th-lit' : 'th-bulb'} style={{ animationDelay: `${(i % 5) * -.18}s` }} />)}</svg>
      <Cover track={track} full eager />
    </div>
  );
}

const METAL = ['', '#fff3bf,#e2b04a,#8f6118', '#ffffff,#c3cad6,#6f7888', '#ffe0c2,#cf8a52,#7a4420'].map(text => text.split(','));
/** 頒獎台：裝飾藝術的階梯，金、銀、銅。 */
export const Awards = createStand({
  look: 'th-awards',
  Over: ({ place }) => <span className="th-cone" data-place={place} />,
  Block({ place }) {
    const [hi, main, low] = METAL[place] || METAL[3], id = `th-step-${place}`;
    return <svg viewBox="0 0 120 120" preserveAspectRatio="none" className="th-step"><defs><linearGradient id={id}><stop stopColor={low} /><stop offset=".22" stopColor={main} /><stop offset=".5" stopColor={hi} /><stop offset=".78" stopColor={main} /><stop offset="1" stopColor={low} /></linearGradient></defs><path d="M20 0H100V14H108V28H116V120H4V28H12V14H20Z" fill={`url(#${id})`} /><path d="M34 14V120M47 14V120M60 14V120M73 14V120M86 14V120" stroke={low} strokeWidth="1.600" opacity=".55" /><path d="M20 1.500H100M12 15.500H108M4 29.500H116" stroke={hi} strokeWidth="2.400" /></svg>;
  }
});

/** 皇冠放在絨布墊上，後面是慢慢轉的光芒。 */
export const Crown = () => (
  <svg viewBox="0 0 300 200" className="th-crown" aria-hidden>
    <defs><Gilt id="th-crown" /><radialGradient id="th-crown-glow"><stop stopColor="#ffe9b0" stopOpacity=".75" /><stop offset="1" stopColor="#ffcf6a" stopOpacity="0" /></radialGradient></defs>
    <g className="th-crown-rays">{Array.from({ length: 28 }, (_, i) => <path key={i} d={`M150 100L${150 + 170 * Math.cos(i * Math.PI / 14 - .035)} ${100 + 170 * Math.sin(i * Math.PI / 14 - .035)}L${150 + 170 * Math.cos(i * Math.PI / 14 + .035)} ${100 + 170 * Math.sin(i * Math.PI / 14 + .035)}Z`} fill="#e2b04a" opacity={i % 2 ? .16 : .3} />)}</g>
    <circle cx="150" cy="100" r="95" fill="url(#th-crown-glow)" />
    <path d="M64 160C64 146 100 142 150 142S236 146 236 160C246 178 222 190 150 190S54 178 64 160Z" className="th-cushion" /><path d="M66 164C100 176 200 176 234 164" fill="none" stroke="url(#th-crown-h)" strokeWidth="4" /><circle cx="60" cy="166" r="6" fill="url(#th-crown-v)" /><circle cx="240" cy="166" r="6" fill="url(#th-crown-v)" />
    <path d="M92 132L78 62L116 96L150 34L184 96L222 62L208 132Z" fill="url(#th-crown-v)" stroke="#fff3bf" strokeWidth="2.500" strokeLinejoin="round" /><path d="M150 34L184 96L222 62L208 132H150Z" fill="#6d440a" opacity=".2" />
    <path d="M90 130Q150 146 210 130L208 150Q150 166 92 150Z" fill="url(#th-crown-h)" stroke="#fff3bf" strokeWidth="1.500" />
    {([[78, 58, 8, '#ff5a78'], [150, 30, 11, '#fff6d6'], [222, 58, 8, '#5fd6ff']] as const).map(([x, y, r, color], i) => <g key={x}><circle cx={x} cy={y} r={r} fill={color} stroke="url(#th-crown-v)" strokeWidth="3" /><path d={`M${x} ${y - r * 2.200}l2 ${r * 1.700} ${r * 1.700} 2-${r * 1.700} 2-2 ${r * 1.700}-2-${r * 1.700}-${r * 1.700}-2 ${r * 1.700}-2Z`} fill="#fff" className="th-glint" style={{ animationDelay: `${i * -.9}s` }} /></g>)}
    {[106, 128, 150, 172, 194].map((x, i) => <ellipse key={x} cx={x} cy={144 + (i % 4 ? 2.500 : 0) + (i === 2 ? 1 : 0)} rx="6" ry="5" fill={i % 2 ? '#5fd6ff' : '#ff4668'} stroke="#8f6118" />)}
    <GoldStar x={150} y={102} r={22} id="th-crown" />
  </svg>
);

/** 獎盃：電池愈多，裡面的金光愈滿。用對數，十顆和一千顆都看得出差別。 */
const BOWL = 'M24 18H96C96 62 84 88 60 92C36 88 24 62 24 18Z';
export function Goblet({ amount }: SkinParts['BatteryArt']) {
  const level = Math.min(.92, .14 + Math.log10(Math.max(1, amount)) * .24);
  return (
    <svg viewBox="0 0 120 160" className="th-goblet" aria-hidden>
      <defs><Gilt id="th-cup" /><clipPath id="th-cup-in"><path d={BOWL} /></clipPath></defs>
      <path d={BOWL} fill="rgb(255 240 200 / .13)" />
      <g clipPath="url(#th-cup-in)"><g transform={`translate(0 ${92 - level * 74})`}><path className="th-wine th-wine-back" d="M-120 3Q-105-4-90 3T-60 3T-30 3T0 3T30 3T60 3T90 3T120 3T150 3T180 3T210 3T240 3V100H-120Z" /><path className="th-wine" d="M-120 5Q-105 12-90 5T-60 5T-30 5T0 5T30 5T60 5T90 5T120 5T150 5T180 5T210 5T240 5V100H-120Z" /></g></g>
      <path d={BOWL} fill="none" stroke="url(#th-cup-h)" strokeWidth="4" /><path d="M18 18H102" stroke="url(#th-cup-h)" strokeWidth="7" strokeLinecap="round" />
      <path d="M25 28C6 26 8 60 34 64M95 28C114 26 112 60 86 64" fill="none" stroke="url(#th-cup-v)" strokeWidth="5" />
      <path d="M54 92H66L68 122H52Z" fill="url(#th-cup-h)" /><path d="M38 122H82L88 136H32Z" fill="url(#th-cup-h)" /><rect x="26" y="136" width="68" height="16" rx="2" fill="#1c0a08" stroke="url(#th-cup-v)" strokeWidth="2.500" />
    </svg>
  );
}
