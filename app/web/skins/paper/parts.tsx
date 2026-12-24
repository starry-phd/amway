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
import { starText } from '../kit/art';
import { CardActs, CardBy, CardFacts, CardLock, CardPlay, CardTitle, PlayIcon, useCard, usePlaying } from '../kit/card';
import { useFeatured } from '../kit/featured';
import { lively } from '../kit/prefs';
import { createStand } from '../kit/stand';
import { useSwipe } from '../kit/swipe';
import type { SkinParts } from '../types';
import { CLOUD, FLAME, Fire, LAMP, Lantern, Lift, RIBS, ridge, scallop, Train, Village } from './art';

/** 一盞裡面有照片的天燈。lit 是點亮，照片下緣會融進火光裡。 */
export function Lamp({ track, lit, full, eager }: { track: Track; lit?: boolean; full?: boolean; eager?: boolean }) {
  return <span className={cx('pa-lamp', lit && 'pa-lamp-on')}><i className="pa-lamp-halo" aria-hidden /><i className="pa-lamp-paper" aria-hidden /><span className="pa-lamp-photo"><Cover track={track} full={full} eager={eager} /></span><i className="pa-lamp-ribs" aria-hidden /><i className="pa-lamp-fire" aria-hidden /></span>;
}

/** 首頁的紙雕山谷：每一場是一盞天燈，左右撥一下，這盞飛走、下一盞升起來。先放聽到一半的，再放最新的。 */
export function Valley({ tracks }: SkinParts['HomeLead']) {
  const { list, resume } = useFeatured(tracks);
  return list.length > 2 ? <Lanterns key={list.map(({ id }) => id).join()} list={list} resume={resume} /> : null;
}
function Lanterns({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const [{ at, way, gone }, setAt] = useState<{ at: number; way: 1 | -1; gone?: Track }>({ at: 0, way: 1 }), timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = (index: number, way: 1 | -1 = index >= at ? 1 : -1) => {
    const next = (index + list.length) % list.length;
    if (next === at) return;
    cue('select');
    setAt({ at: next, way, gone: lively() ? list[at] : undefined });
    clearTimeout(timer.current); timer.current = window.setTimeout(() => setAt(state => ({ ...state, gone: undefined })), 900);
  };
  const { swipe } = useSwipe({ onStep: step => go(at + step, step) });
  const track = list[at], { on, loading, left, done, press } = usePlaying(track), beside = [list[(at - 1 + list.length) % list.length], list[(at + 1) % list.length]];
  return (
    <section aria-label="繼續收聽與最新錄音" className="pa-lead" style={{ '--way': way } as React.CSSProperties}>
      <div className="pa-box" {...swipe}>
        <span className="pa-box-moon" aria-hidden /><span className="pa-puff pa-puff-1" aria-hidden /><span className="pa-puff pa-puff-2" aria-hidden />
        {[1, 2, 3, 4, 5].map(i => <i key={i} className={`pa-far pa-far-${i}`} aria-hidden />)}
        <span className="pa-hill pa-hill-1" aria-hidden><i /></span>
        {beside.map((other, i) => <button key={`${i}${other.id}`} type="button" tabIndex={-1} aria-hidden onClick={() => go(at + (i ? 1 : -1), i ? 1 : -1)} className={cx('pa-beside', i > 0 && 'pa-beside-next')}><Lamp track={other} eager /></button>)}
        <span className="pa-hill pa-hill-2" aria-hidden><i /></span>
        <span className="pa-rail" aria-hidden><Train /></span>
        <span className="pa-hill pa-hill-3" aria-hidden><Village /><i /></span>
        {gone && <span key={`${gone.id}-gone`} className="pa-main pa-main-gone" aria-hidden><Lamp track={gone} lit full eager /></span>}
        <button key={track.id} type="button" onClick={press} aria-label={`${on ? '暫停' : '播放'}：${track.title}`} className={cx('pa-main', on && 'pa-main-on')}>
          <span className="pa-bob"><Lamp track={track} lit full eager /><span className="pa-seal" aria-hidden><PlayIcon on={on} loading={loading} size={30} /></span></span>
        </button>
        <span className="pa-hill pa-hill-4" aria-hidden><i /></span>
      </div>
      <div className="pa-note">
        <div className="pa-dots">{list.map((item, i) => <button key={item.id} type="button" aria-label={`第 ${i + 1} 盞：${item.title}`} aria-pressed={i === at} onClick={() => go(i)}><i /></button>)}</div>
        <Link href={to.track(track.id)} key={track.id} className="pa-note-text">
          <b className="line-clamp-2">{track.title}</b>
          <span><span className="pa-note-who">{track.speakers.join('、')}</span>　{resume.has(track.id) || on ? `還剩 ${left} 分鐘` : minutesLabel(track.duration)}</span>
          {done > 0 && <i className="pa-heard" aria-hidden><i style={{ width: `${done * 100}%` }} /></i>}
        </Link>
      </div>
    </section>
  );
}

/** 一場錄音是一張剪角的紙籤，照片貼在小天燈上。按下播放，天燈點亮、紙籤裡站起一排小山。 */
export function PaperTag({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const card = useCard(track), show = useMemo(() => appear(`track-${track.id}`, 'pa-in'), [track.id]);
  return (
    <article {...lazyPaint(track.id, 178)} className="kc-slot pa-slot">
      <div ref={show} className={cx('kc-card pa-tag', card.on && 'pa-tag-on')}>
        <div className="pa-tag-left"><Lamp track={track} lit={card.on} eager={eager} />{card.playing && <span className="pa-tag-bars"><PlayingBars className="h-4" /></span>}{card.lock && <CardLock lock={card.lock} />}</div>
        <div className="pa-tag-text">
          <span className="pa-pop" aria-hidden><i /><i /><i /></span>
          <CardTitle track={track} /><CardBy track={track} />
          <CardFacts track={track} /><CardActs track={track} />
          {card.progress > 0 && <span className="pa-heard" aria-hidden><i style={{ width: `${card.progress}%` }} /></span>}
          {menu && <div className="kc-menu">{menu}</div>}
          {!card.lock && <CardPlay track={track} card={card} />}
        </div>
      </div>
    </article>
  );
}

/** 錄音頁和播放中的大天燈：聽了多少，火光就從下往上亮到哪裡。 */
export function LampArt({ track, place }: SkinParts['Artwork']) {
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  const level = player.use(state => { const at = state.track?.id === track.id ? state.position : track.listen?.position || 0; return track.duration ? Math.round(at / track.duration * 50) * 2 : 0; });
  return (
    <div className={cx('pa-art', `pa-art-${place}`, playing && 'pa-art-on')} style={{ '--level': `${level}%` } as React.CSSProperties}>
      <span className="pa-bob"><Lamp track={track} lit full eager /></span>
      <span className="pa-sparks" aria-hidden>{[0, 1, 2, 3, 4, 5, 6].map(i => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</span>
    </div>
  );
}

const METAL = ['', '#fff0b8,#ffcf5a,#e0982c,#a8641a', '#ffffff,#d5dce8,#a3aec2,#717d95', '#ffe0c4,#e5a26c,#bb7142,#844527'].map(text => text.split(','));
/** 頒獎台：摺出來的紙盒子，照片後面是一朵紙花圈。 */
export const Awards = createStand({
  look: 'pa-awards',
  Over({ place }) {
    const [hi, main, low] = METAL[place] || METAL[3];
    return <svg viewBox="-70 -70 140 150" className="pa-rosette"><defs><Lift id={`pa-ros-${place}`} dy={2} blur={2} /></defs><g filter={`url(#pa-ros-${place})`}><path d="M-34 30L-42 70-27 63-15 72-6 40ZM34 30L42 70 27 63 15 72 6 40Z" fill={low} /></g><path d={scallop(60, 20, .07)} fill={main} filter={`url(#pa-ros-${place})`} /><path d={scallop(53, 20, .06)} fill={hi} filter={`url(#pa-ros-${place})`} /></svg>;
  },
  Block({ place }) {
    const [hi, main, low, deep] = METAL[place] || METAL[3], id = `pa-step-${place}`;
    return (
      <svg viewBox="0 0 120 120" preserveAspectRatio="none" className="pa-step">
        <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor={main} /><stop offset="1" stopColor={low} /></linearGradient><Lift id={`${id}-l`} dy={2} blur={2.5} /></defs>
        <path d="M14 0H106L118 16H2Z" fill={hi} /><path d="M2 16H118V120H2Z" fill={`url(#${id})`} /><path d="M60 16H118V120H60Z" fill={deep} opacity=".2" />
        <path d={ridge(place * 9 + 4, 116, 92, 22, 26, 121).replace('M-20', 'M2')} fill={low} filter={`url(#${id}-l)`} clipPath={`url(#${id}-c)`} /><path d={ridge(place * 9 + 5, 116, 108, 16, 22, 121).replace('M-20', 'M2')} fill={deep} filter={`url(#${id}-l)`} clipPath={`url(#${id}-c)`} />
        <clipPath id={`${id}-c`}><path d="M2 16H118V120H2Z" /></clipPath>
      </svg>
    );
  }
});

/** 一層一層疊起來的紙皇冠，飄在雲上面。 */
export const Crown = () => (
  <svg viewBox="0 0 300 200" className="pa-crown" aria-hidden>
    <defs><Lift id="pa-crown-lift" dy={3} blur={3} /><Fire id="pa-crown-fire" /><radialGradient id="pa-crown-sun"><stop stopColor="#fff4cf" /><stop offset=".7" stopColor="#ffd486" /><stop offset="1" stopColor="#f7a86a" /></radialGradient></defs>
    <g className="pa-crown-rays">{Array.from({ length: 20 }, (_, i) => <path key={i} d={`M150 98L${(150 + 136 * Math.cos(i * Math.PI / 10 - .07)).toFixed(1)} ${(98 + 136 * Math.sin(i * Math.PI / 10 - .07)).toFixed(1)}L${(150 + 136 * Math.cos(i * Math.PI / 10 + .07)).toFixed(1)} ${(98 + 136 * Math.sin(i * Math.PI / 10 + .07)).toFixed(1)}Z`} fill="#ffc97a" opacity={i % 2 ? .22 : .42} />)}</g>
    <g transform="translate(150 98)"><path d={scallop(88, 26, .04)} fill="#e5678a" filter="url(#pa-crown-lift)" /><circle r="80" fill="url(#pa-crown-sun)" filter="url(#pa-crown-lift)" /></g>
    {([[42, 60, .32, 0], [262, 74, .38, -1.2], [272, 24, .2, -2.1]] as const).map(([x, y, s, wait]) => <g key={x} transform={`translate(${x} ${y}) scale(${s})`}><g className="pa-crown-lamp" style={{ animationDelay: `${wait}s` }}><Lantern id="pa-crown-fire" /></g></g>)}
    <path d="M88 142L70 66 112 98 150 34 188 98 230 66 212 142Z" fill="#c97a1e" filter="url(#pa-crown-lift)" /><path d="M94 140L80 76 116 106 150 48 184 106 220 76 206 140Z" fill="#f2a62b" filter="url(#pa-crown-lift)" /><path d="M101 138L92 90 120 114 150 64 180 114 208 90 199 138Z" fill="#ffd05a" filter="url(#pa-crown-lift)" />
    <path d="M150 64L180 114 208 90 199 138H150Z" fill="#fff" opacity=".2" />
    <path d="M90 134Q150 150 210 134V152Q150 168 90 152Z" fill="#e8542f" filter="url(#pa-crown-lift)" />{[108, 129, 150, 171, 192].map((x, i) => <path key={x} transform={`translate(${x} ${148 + (i % 4 ? 3 : 0) + (i === 2 ? 1 : 0)})`} d="M0-7L7 0 0 7-7 0Z" fill={i % 2 ? '#8fdcd0' : '#fff3c9'} filter="url(#pa-crown-lift)" />)}
    {([[70, 62, 10], [150, 32, 13], [230, 62, 10]] as const).map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="#d13b5c" filter="url(#pa-crown-lift)" />)}<polygon points={starText(150, 108, 21)} fill="#fff8e6" filter="url(#pa-crown-lift)" />
    <g className="pa-crown-cloud"><path transform="translate(62 184) scale(.86)" d={CLOUD} fill="#ffe3d6" filter="url(#pa-crown-lift)" /></g><g className="pa-crown-cloud pa-crown-cloud-2"><path transform="translate(246 186) scale(.98)" d={CLOUD} fill="#fff8ee" filter="url(#pa-crown-lift)" /></g>
  </svg>
);

/** 電池愈多，天燈裡的火愈旺、飛得愈高。用對數，十顆和一千顆都看得出差別。 */
export function Glow({ amount }: SkinParts['BatteryArt']) {
  const level = Math.min(1, .18 + Math.log10(Math.max(1, amount)) * .26);
  return (
    <span className="pa-glow" aria-hidden style={{ '--level': level } as React.CSSProperties}>
      <span className="pa-hill pa-hill-2"><i /></span><span className="pa-hill pa-hill-3"><i /></span>
      <span className="pa-glow-lamp"><svg viewBox="-92 -92 184 190"><defs><Fire id="pa-glow-fire" /><radialGradient id="pa-glow-halo"><stop stopColor="#ffd074" stopOpacity=".9" /><stop offset="1" stopColor="#ff9a3d" stopOpacity="0" /></radialGradient><clipPath id="pa-glow-in"><path d={LAMP} /></clipPath></defs>
        <ellipse cy="12" rx="92" ry="92" fill="url(#pa-glow-halo)" opacity={level} /><path d={LAMP} fill="#8f3540" /><g clipPath="url(#pa-glow-in)"><rect x="-60" y={72 - 150 * level} width="120" height="160" fill="url(#pa-glow-fire)" className="pa-glow-fire" /></g><path d={RIBS[0]} fill="#6d1a14" opacity=".28" /><path d={RIBS[1]} fill="#fff" opacity=".18" /><path d="M-38 72H38" stroke="#7c2a18" strokeWidth="4" /><g transform={`translate(0 74) scale(${.8 + level}) translate(0 -74)`}><path d={FLAME} fill="#fffbe2" className="pa-glow-flame" /></g></svg></span>
    </span>
  );
}
