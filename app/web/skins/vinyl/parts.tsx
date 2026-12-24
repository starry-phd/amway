import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { minutesLabel } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { lazyPaint } from '../../features/shared/lazyPaint';
import { TrackMenu } from '../../features/shared/TrackMenu';
import { player } from '../../player/engine';
import { Cover, cx } from '../../ui';
import { cue } from '../cue';
import { starText } from '../kit/art';
import { appear } from '../kit/appear';
import { CardActs, CardBy, CardFacts, CardLock, CardPlay, CardTitle, PlayIcon, useCard, usePlaying } from '../kit/card';
import { useFeatured } from '../kit/featured';
import { lively } from '../kit/prefs';
import { createStand } from '../kit/stand';
import { useSwipe } from '../kit/swipe';
import type { SkinParts } from '../types';
import { Arm, Meter, Pattern, printOf, printStyle } from './art';
import { useSpin } from './spin';

/** 首頁的音響：唱盤、擴大機、一箱唱片。先放聽到一半的，再放最新的。 */
export function HiFi({ tracks }: SkinParts['HomeLead']) {
  const { list, resume } = useFeatured(tracks);
  return list.length > 2 ? <Deck key={list.map(({ id }) => id).join()} list={list} resume={resume} /> : null;
}
function Deck({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const [at, setAt] = useState(0), [swap, setSwap] = useState(false);
  const goal = useRef(0), timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = (index: number) => {
    const next = (index + list.length) % list.length;
    if (next === goal.current) return;
    goal.current = next; setAt(next); cue('select');
    if (!lively()) return;
    setSwap(true); clearTimeout(timer.current); // 換片的時候唱臂先讓開
    timer.current = window.setTimeout(() => setSwap(false), 560);
  };
  const track = list[at], { on, loading, left, done, press } = usePlaying(track);
  const { swipe } = useSwipe({ onStep: step => go(goal.current + step) });
  const { plate, hold } = useSpin(on && !swap, { onStep: step => go(goal.current + step), onTap: press });
  return (
    <section aria-label="繼續收聽與最新錄音" className="vi-lead" {...swipe}>
      <div className="vi-hifi">
        <div className="vi-deck">
          <span className="vi-platter" aria-hidden><i /></span>
          <div className="vi-record" aria-hidden {...hold}>
            <span ref={plate} className="vi-spin"><span key={track.id} className="vi-disc"><span className="vi-grooves" /><span className="vi-label"><Cover track={track} full eager /></span></span></span>
            <span className="vi-sheen" />
          </div>
          <span className="vi-arm-box" style={{ '--arm': `${on && !swap ? (7 + 18 * done).toFixed(1) : -8}deg` } as React.CSSProperties} data-up={!on || swap || undefined}><Arm id="vi-deck-arm" /></span>
        </div>
        <div className="vi-amp"><Meter side="L" /><button type="button" onClick={press} aria-label={`${on ? '暫停' : '播放'}：${track.title}`} className="vi-power"><PlayIcon on={on} loading={loading} size={30} /></button><Meter side="R" /></div>
      </div>
      <div className="vi-crate">
        <div className="vi-row">{list.map((item, i) => { const kind = printOf(item.id), half = Math.floor(list.length / 2), d = (i - at + half + list.length) % list.length - half, far = Math.abs(d); return <button key={item.id} type="button" aria-label={`第 ${i + 1} 張：${item.title}`} aria-pressed={i === at} onClick={() => go(i)} className="vi-lp" style={{ '--d': d, '--far': far, zIndex: 20 - far, opacity: far > 3 ? 0 : 1, ...printStyle(kind) } as React.CSSProperties}><Pattern kind={kind} /><b className="line-clamp-2">{item.title}</b></button>; })}</div>
        <Link href={to.track(track.id)} className="vi-board"><span key={track.id} className="vi-tag">
          <b className="line-clamp-2">{track.title}</b>
          <span><span className="vi-tag-who">{track.speakers.join('、')}</span>　{resume.has(track.id) || on ? `還剩 ${left} 分鐘` : minutesLabel(track.duration)}</span>
          {done > 0 && <i aria-hidden style={{ width: `${done * 100}%` }} />}
        </span></Link>
      </div>
    </section>
  );
}

/** 一場錄音是一張唱片。按下播放，唱片就從封套滑出來轉。 */
export function Sleeve({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const card = useCard(track), show = useMemo(() => appear(`track-${track.id}`, 'vi-in'), [track.id]);
  return (
    <article {...lazyPaint(track.id, 160)} className="kc-slot vi-slot">
      <div ref={show} className={cx('kc-card vi-item', card.on && 'vi-item-on', card.playing && 'vi-item-turn')} style={printStyle(printOf(track.id))}>
        <div className="vi-item-art">
          <span className="vi-item-disc" aria-hidden><span className="vi-grooves" /><i /></span>
          <div className="vi-item-cover"><Cover track={track} eager={eager} />{card.lock && <CardLock lock={card.lock} />}</div>
          {!card.lock && <CardPlay track={track} card={card} className="vi-item-play" />}
        </div>
        <div className="vi-item-text">
          <CardTitle track={track} /><CardBy track={track} />
          <CardFacts track={track} /><CardActs track={track} />
          {menu && <div className="kc-menu">{menu}</div>}
        </div>
        {card.progress > 0 && <span className="vi-heard" aria-hidden><i style={{ width: `${card.progress}%` }} /></span>}
      </div>
    </article>
  );
}

/** 錄音頁：一整張照片做成的唱片。外圈亮到哪裡，就是聽到哪裡；唱臂也會跟著往裡走。 */
export function Picture({ track, place }: SkinParts['Artwork']) {
  const on = player.use(state => state.track?.id === track.id && (state.status === 'playing' || state.status === 'loading'));
  const done = player.use(state => { const at = state.track?.id === track.id ? state.position : track.listen?.position || 0; return track.duration ? Math.round(at / track.duration * 200) / 200 : 0; });
  const { plate, hold } = useSpin(on);
  return (
    <div className={cx('vi-pic', `vi-pic-${place}`)}>
      <span className="vi-platter" aria-hidden><i /></span>
      <svg viewBox="0 0 100 100" className="vi-pic-ring" aria-hidden><circle cx="50" cy="50" r="48.2" pathLength="100" strokeDasharray={`${done * 100} 100`} /></svg>
      <div className="vi-record" {...hold}><span ref={plate} className="vi-spin"><span className="vi-disc"><span className="vi-grooves" /><span className="vi-label"><Cover track={track} full eager /></span></span></span><span className="vi-sheen" aria-hidden /></div>
      <span className="vi-arm-box" aria-hidden style={{ '--arm': `${on ? (7 + 10 * done).toFixed(1) : -8}deg` } as React.CSSProperties} data-up={!on || undefined}><Arm id={`vi-pic-${place}`} /></span>
    </div>
  );
}

/** 前三名：照片是金、銀、銅唱片的中心，站在喇叭箱上。 */
export const Charts = createStand({
  look: 'vi-charts',
  Over: () => <span className="vi-metal" />,
  Block: ({ place }) => (
    <span className="vi-speaker" data-place={place}>
      {place === 1 && <span className="vi-tweeter" />}
      <svg viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="49" fill="#0f0a07" /><circle cx="50" cy="50" r="46" fill="none" stroke="#6b5c4e" strokeWidth="2" /><circle cx="50" cy="50" r="42" fill="#2a211b" className="vi-woofer" />{[37, 32, 27].map(r => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#000" strokeOpacity=".55" strokeWidth="1.5" className="vi-woofer" />)}<circle cx="50" cy="50" r="21" className="vi-medal" /></svg>
      <b>{place}</b>
    </span>
  )
});

/** 皇冠掛在一張慢慢轉的金唱片前面，後面是七〇年代的彩虹。 */
const GEMS = ['#e0692a', '#1f8a80', '#7c2f4b', '#1f8a80', '#e0692a'];
export const Crown = () => (
  <svg viewBox="0 0 300 200" className="vi-crown" aria-hidden>
    <defs><linearGradient id="vi-cg" x2="0" y2="1"><stop stopColor="#fff3c4" /><stop offset=".45" stopColor="#e9b34c" /><stop offset=".6" stopColor="#b5751c" /><stop offset="1" stopColor="#f3cf7d" /></linearGradient><radialGradient id="vi-cd"><stop offset=".3" stopColor="#f6d58a" /><stop offset=".7" stopColor="#d79a34" /><stop offset="1" stopColor="#a8690f" /></radialGradient></defs>
    {['#7c2f4b', '#1f8a80', '#e3a72f', '#e0692a'].map((color, i) => <path key={color} d={`M${150 - 142 + i * 13} 200V${152}A${142 - i * 13} ${142 - i * 13} 0 0 1 ${150 + 142 - i * 13} 152V200`} fill="none" stroke={color} strokeWidth="10.5" className="vi-arch" style={{ animationDelay: `${i * .09}s` }} />)}
    <circle cx="150" cy="112" r="84" fill="url(#vi-cd)" stroke="#8a530c" strokeWidth="2" />{Array.from({ length: 11 }, (_, i) => <circle key={i} cx="150" cy="112" r={40 + i * 4} fill="none" stroke="#7d4d0b" strokeOpacity={i % 3 ? .3 : .6} />)}
    <g className="vi-crown-turn">{[0, 180].map(turn => <path key={turn} d="M150 112L68 96A84 84 0 0 1 88 55ZM150 112L104 42A84 84 0 0 1 122 33Z" fill="#fff" opacity=".42" transform={`rotate(${turn} 150 112)`} />)}</g>
    <path d="M84 158L70 82L112 112L150 46L188 112L230 82L216 158Z" fill="url(#vi-cg)" stroke="#5d3608" strokeWidth="4" strokeLinejoin="round" /><path d="M150 46L188 112L230 82L216 158H150Z" fill="#7a4708" opacity=".18" />
    <path d="M82 154H218L214 180Q150 190 86 180Z" fill="#3a2113" stroke="#5d3608" strokeWidth="3" strokeLinejoin="round" /><path d="M86 161Q150 170 214 161M88 175Q150 184 212 175" fill="none" stroke="#f3cf7d" strokeWidth="2.5" />
    {GEMS.map((color, i) => <circle key={i} cx={106 + i * 22} cy={169.5 + (i % 4 ? 1.8 : 0)} r="5" fill={color} stroke="#fff3c4" strokeWidth="1.2" />)}
    {([[70, 78, 8], [150, 41, 11], [230, 78, 8]] as const).map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="url(#vi-cg)" stroke="#5d3608" strokeWidth="3" />)}
    <polygon points={starText(150, 124, 20)} fill="#fff6dc" stroke="#5d3608" strokeWidth="3" strokeLinejoin="round" />
  </svg>
);

/** 真空管：電池愈多，玻璃裡的燈火愈旺。用對數，十顆和一千顆都看得出差別。 */
const GLASS = 'M28 122V56C28 28 44 17 55 14V6H65V14C76 17 92 28 92 56V122Z';
export function Tube({ amount }: SkinParts['BatteryArt']) {
  const level = Math.min(1, .16 + Math.log10(Math.max(1, amount)) * .26);
  return (
    <svg viewBox="0 0 120 160" className="vi-tube" aria-hidden>
      <defs><clipPath id="vi-tube-in"><path d={GLASS} /></clipPath><radialGradient id="vi-tube-glow"><stop stopColor="#fff0b8" /><stop offset=".35" stopColor="#ff9d3a" stopOpacity=".85" /><stop offset="1" stopColor="#e0491a" stopOpacity="0" /></radialGradient><linearGradient id="vi-tube-base"><stop stopColor="#1b120c" /><stop offset=".4" stopColor="#6b5647" /><stop offset="1" stopColor="#1b120c" /></linearGradient></defs>
      <path d={GLASS} fill="rgb(255 236 200 / .1)" />
      <g clipPath="url(#vi-tube-in)">
        <ellipse cx="60" cy="118" rx={34 + level * 26} ry={24 + level * 92} fill="url(#vi-tube-glow)" className="vi-tube-fire" style={{ opacity: .45 + level * .55 }} />
        <path d="M42 122V62H48V122M72 122V62H78V122M40 62H80M40 90H80" stroke="#4a4039" strokeWidth="4" fill="none" /><path d="M52 118V60Q60 44 68 60V118" stroke="#fff3cf" strokeWidth="2.6" fill="none" className="vi-tube-wire" /><path d="M50 72h20M50 80h20M50 100h20M50 108h20" stroke="#b9ab99" strokeWidth="1.4" />
      </g>
      <path d={GLASS} fill="none" stroke="rgb(255 246 226 / .8)" strokeWidth="2.6" /><path d="M37 104V58C37 42 43 33 50 28" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="4" strokeLinecap="round" />
      <path d="M22 120H98V142Q98 148 92 148H28Q22 148 22 142Z" fill="url(#vi-tube-base)" /><path d="M22 125H98" stroke="#f1c96f" strokeWidth="3" />{[34, 47, 60, 73, 86].map(x => <path key={x} d={`M${x} 148V158`} stroke="#d8cfbf" strokeWidth="4" />)}
    </svg>
  );
}
