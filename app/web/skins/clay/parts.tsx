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
import { Buddy, Clay } from './art';
import { bounce, moving, tumble, type Ball } from './balls';
import { piece, SIX } from './shapes';
import { knock } from './sounds';
import '../kit/card.css';

/** 首頁的遊樂場：星星夥伴拿著相框，左右撥一下就捏出下一張。先放聽到一半的，再放最新的。 */
export function Playground({ tracks }: SkinParts['HomeLead']) {
  const { list, resume } = useFeatured(tracks);
  return list.length > 2 ? <Yard key={list.map(({ id }) => id).join()} list={list} resume={resume} /> : null;
}
function Yard({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const [{ at, side }, setAt] = useState({ at: 0, side: 1 });
  const go = (index: number, way = index >= at ? 1 : -1) => { const next = (index + list.length) % list.length; if (next === at) return; cue('select'); setAt({ at: next, side: way }); };
  const { swipe } = useSwipe({ onStep: step => go(at + step, step) });
  const track = list[at], { on, playing, loading, left, done, press } = usePlaying(track), color = SIX[at % 6];
  return (
    <section aria-label="繼續收聽與最新錄音" className="cl-lead" style={{ '--side': side, '--c': color } as React.CSSProperties}>
      <div className="cl-yard" {...swipe}>
        <Clay shape="mound" className="cl-mound" />
        <div className="cl-photo" key={`p${track.id}`}><i className="cl-tape" /><span><Cover track={track} full eager /></span></div>
        <Buddy key={`b${at}`} className="cl-host" singing={playing} />
        <div className="cl-now" key={track.id}>
          <Link href={to.track(track.id)} className="cl-now-text">
            <small>{resume.has(track.id) || on ? `繼續收聽・還剩 ${left} 分鐘` : `最新錄音・${minutesLabel(track.duration)}`}</small>
            <b className="line-clamp-2">{track.title}</b><span>{track.speakers.join('、')}</span>
            {done > 0 && <i className="cl-tube" aria-hidden><i style={{ width: `${Math.max(6, done * 100)}%` }} /></i>}
          </Link>
          <button type="button" onClick={press} aria-label={`${on ? '暫停' : '播放'}：${track.title}`} className={cx('cl-ball cl-now-play', playing && 'cl-thump')}><PlayIcon on={on} loading={loading} size={34} /></button>
        </div>
      </div>
      <div className="cl-beads">{list.map((item, i) => <button key={item.id} type="button" aria-label={`第 ${i + 1} 張：${item.title}`} aria-pressed={i === at} onClick={() => go(i)} style={{ '--c': SIX[i % 6] } as React.CSSProperties}><i /></button>)}</div>
    </section>
  );
}

/** 一場錄音是一塊白色黏土板，照片壓在凹槽裡，旁邊黏著一顆會按得下去的球。 */
const tint = (id: string) => { let sum = 0; for (const letter of id) sum = sum * 31 + letter.charCodeAt(0) >>> 0; return SIX[sum % 6]; };
export function Slab({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const card = useCard(track), show = useMemo(() => appear(`track-${track.id}`, 'cl-in'), [track.id]);
  return (
    <article {...lazyPaint(track.id, 178)} className="kc-slot cl-slot" style={{ '--c': tint(track.id) } as React.CSSProperties}>
      <div ref={show} className={cx('kc-card cl-slab', card.on && 'cl-dance')}>
        <div className="cl-dent">
          <span className="cl-dent-photo"><Cover track={track} eager={eager} />{card.playing && <span className="cl-bars"><PlayingBars className="h-5" /></span>}</span>
          {card.lock ? <CardLock lock={card.lock} /> : <CardPlay track={track} card={card} className="cl-ball" />}
        </div>
        <div className="cl-words">
          <CardTitle track={track} /><CardBy track={track} />
          <CardFacts track={track} /><CardActs track={track} />
          {card.progress > 0 && <span className="cl-tube" aria-hidden><i style={{ width: `${Math.max(6, card.progress)}%` }} /></span>}
        </div>
        {menu && <div className="kc-menu">{menu}</div>}
      </div>
    </article>
  );
}

/** 照片戴著耳機。播放時耳機跟著打拍子，音符一個個冒出來。 */
export function Artwork({ track, place }: SkinParts['Artwork']) {
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  return (
    <div className={cx('cl-art', `cl-art-${place}`, playing && 'cl-singing')}>
      <span className="cl-art-frame"><Cover track={track} full eager /></span>
      <Clay shape="phones" className="cl-art-phones" />
      <span className="cl-notes" aria-hidden><i>♪</i><i>♫</i><i>♪</i></span>
    </div>
  );
}

/** 頒獎台：三塊黏土蛋糕，第一名戴著小皇冠。 */
export const Podium = createStand({
  look: 'cl-podium',
  Over: ({ place }) => <>{place === 1 && <Clay shape="tinyCrown" className="cl-top" />}{place > 1 && <Clay shape="star" className="cl-top cl-top-star" />}</>,
  Block: ({ place }) => <span className={`cl-cakeblock cl-cakeblock-${place}`}><i /><b>{place}</b></span>
});

/** 有表情的皇冠，坐在軟墊上。 */
export const Crown = () => (
  <span className="cl-crown" aria-hidden>
    <Clay shape="crown" />
    <svg viewBox="0 0 300 200"><g className="cl-eyes">{[134, 166].map(x => <g key={x}><ellipse cx={x} cy="90" rx="6.5" ry="8.5" fill="#4a2a45" /><circle cx={x - 2.2} cy="86.5" r="2.5" fill="#fff" /></g>)}</g><path d="M143 101Q150 109 157 101" fill="none" stroke="#4a2a45" strokeWidth="4" strokeLinecap="round" /><ellipse cx="122" cy="102" rx="7" ry="4.5" fill="#ff9f8c" /><ellipse cx="178" cy="102" rx="7" ry="4.5" fill="#ff9f8c" /></svg>
    <Clay shape="star" className="cl-orbit" /><Clay shape="star" className="cl-orbit cl-orbit-2" /><Clay shape="star" className="cl-orbit cl-orbit-3" />
  </span>
);

/** 電池罐：一罐黏土球，電池愈多球愈多。用對數，十顆和一千顆都看得出差別。點罐子，球會跳起來。 */
const W = 120, H = 150;
export function Jar({ amount }: SkinParts['BatteryArt']) {
  const box = useRef<HTMLCanvasElement>(null), shake = useRef<() => void>(() => undefined);
  const count = Math.round(Math.min(30, 3 + Math.log10(Math.max(1, amount) + 1) * 11));
  useEffect(() => {
    const canvas = box.current!, pen = canvas.getContext('2d')!, scale = Math.min(2, devicePixelRatio);
    canvas.width = W * scale; canvas.height = H * scale; pen.scale(scale, scale);
    const balls: Ball[] = Array.from({ length: count }, (_, i) => ({ x: 30 + (i * 37) % 60, y: 12, vx: (i % 3 - 1) * 60, vy: 40, r: 10 + i * 7 % 4, shape: `ball${i % 6}`, turn: i, wait: .25 + i * .07 }));
    const wall = (ball: Ball) => { const { r } = ball; if (ball.x < 13 + r) bounce(ball, 1, 0, 13 + r - ball.x); if (ball.x > 107 - r) bounce(ball, -1, 0, ball.x - 107 + r); if (ball.y > 137 - r) bounce(ball, 0, -1, ball.y - 137 + r); if (ball.vy < 0 && ball.y < 20 + r) ball.vy *= -.3; };
    const draw = () => { pen.clearRect(0, 0, W, H); for (const ball of balls) if (!(ball.wait! > 0)) { pen.save(); pen.translate(ball.x, ball.y); pen.rotate(Math.sin(ball.turn) * .5); pen.drawImage(piece(ball.shape, 1.5), -ball.r * 1.07, -ball.r * 1.07, ball.r * 2.14, ball.r * 2.14); pen.restore(); } };
    let frame = 0, last = 0, until = 0, mine = false; // 自己搖的才有聲音
    const loop = (now: number) => { const step = Math.min(.033, (now - last) / 1000), hit = tumble(balls, step, wall, 1100); last = now; if (mine) knock(hit); draw(); frame = now < until && moving(balls) ? requestAnimationFrame(loop) : 0; };
    const run = (long: number) => { until = performance.now() + long; if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop); } };
    shake.current = () => { if (!lively()) return; mine = true; for (const ball of balls) if (!(ball.wait! > 0)) { ball.vy -= 260 + Math.random() * 260; ball.vx += (Math.random() - .5) * 420; } run(5000); };
    if (lively()) run(9000);
    else { for (const ball of balls) ball.wait = 0; balls.forEach((ball, i) => { ball.y = 120 - Math.floor(i / 5) * 18; ball.x = 25 + i % 5 * 18; }); for (let i = 0; i < 240; i += 1) tumble(balls, .02, wall, 1100); draw(); }
    return () => cancelAnimationFrame(frame);
  }, [count]);
  return <span className="cl-jar" aria-hidden onPointerDown={() => shake.current()}><canvas ref={box} /><i /><Clay shape="lid" /></span>;
}
