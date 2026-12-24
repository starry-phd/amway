import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { LuckyDraw } from '../../../../shared/catalog';
import { Names } from '../../../features/lucky/Title';
import { RankBadge } from '../../../features/speakers/RankBadge';
import { Cover, cx } from '../../../ui';
import { burst } from '../../kit/burst';
import { gemOf, gemStyle } from '../../kit/gems';
import { ShowRoom, useShow } from '../../kit/show';
import { Buddy, Clay } from '../art';
import { bounce, moving, tumble, type Ball } from '../balls';
import { knead } from '../clay';
import { piece, SIX } from '../shapes';
import { knock, showSounds } from '../sounds';
import './summon.css';

type Phase = 'turn' | 'drop' | 'egg' | 'open';
const HINTS = { turn: { text: '轉一轉，掉出一顆星', small: '按住旋鈕轉一圈，輕輕點一下也可以' }, drop: { text: '喀啦喀啦…' }, egg: { text: '扭蛋掉出來了！', small: '點一下，打開看看是誰' } } as const;

/** 黏土扭蛋機：轉旋鈕 → 扭蛋滾出來 → 打開，星星夥伴舉著卡片蹦出來。 */
export default function Show({ onClose }: { onClose: () => void }) {
  const show = useShow<Phase>(onClose, 'turn'), { phase, setPhase, draw, wait } = show;
  const stir = useRef<(power: number) => void>(() => undefined), tap = useRef<() => void>(() => undefined);
  useEffect(() => { showSounds.enter(); }, []);

  async function start() {
    setPhase('drop'); showSounds.rumble(); stir.current(1);
    const more = setInterval(() => stir.current(.8), 420);
    const result = await show.call(wait(1.5)).finally(() => clearInterval(more));
    if (!result) return;
    setPhase('egg'); showSounds.drop();
    await wait(.75); showSounds.roll();
    await wait(.65);
    await new Promise<void>(resolve => { const late = setTimeout(resolve, 8000); tap.current = () => { clearTimeout(late); resolve(); }; });
    if (!show.alive()) return;
    setPhase('open'); showSounds.squeeze();
    await wait(.3); showSounds.open();
    const { glow, main, pair } = gemOf(result.track.speakerRank), x = innerWidth / 2, y = innerHeight * .4;
    burst({ x, y, kind: 'ball', count: 26 + glow * 6, colors: [main, pair, ...SIX], power: 1.1, up: .5 });
    await wait(.75); showSounds.reveal(glow);
    burst({ x, y, kind: 'star5', count: 22 + glow * 10, colors: ['#ffc533', '#ffe08a', main, pair], power: 1.3 + glow * .1, up: .6 });
    if (glow > 2) burst({ x, y, kind: 'heart', count: 14, colors: ['#ff6f8d', '#ff9db4'], power: 1.2, up: .8 });
    show.reveal();
  }
  return (
    <ShowRoom show={show} look="cl-summon" hint={phase in HINTS ? HINTS[phase as keyof typeof HINTS] : null}>
      <div className="cl-gacha" key={show.round} data-phase={phase}>
        <Clay shape="cloud" /><Clay shape="cloud" /><Clay shape="cloud" /><span className="cl-gacha-hill" />
        <div className="cl-machine">
          <span className="cl-dome"><Dome stir={stir} /></span>
          <span className="cl-cap"><Clay shape="lid" /><Clay shape="ball2" /></span>
          <Clay shape="machine" className="cl-body" />
          <span className="cl-mouthbox"><i /><Clay shape="hatch" /></span>
          <svg viewBox="0 0 160 160" className="cl-arrow" aria-hidden><path d="M22 98A62 62 0 0 1 62 21" /><path d="M51 14 63 21 57 33" /></svg>
          <Knob ready={phase === 'turn'} onTurned={() => void start()} onTick={() => stir.current(.35)} />
        </div>
        {(phase === 'egg' || phase === 'open' || phase === 'answer') && draw && <Egg draw={draw} open={phase !== 'egg'} onTap={() => tap.current()} />}
      </div>
    </ShowRoom>
  );
}

/** 玻璃罩裡的球，轉旋鈕時會跟著翻動。 */
const R = 142;
function Dome({ stir }: { stir: React.RefObject<(power: number) => void> }) {
  const box = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = box.current!, pen = canvas.getContext('2d')!, scale = Math.min(2, devicePixelRatio), size = R * 2;
    canvas.width = canvas.height = size * scale; pen.scale(scale, scale);
    const balls: Ball[] = Array.from({ length: 21 }, (_, i) => ({ x: 60 + i * 47 % 165, y: 60 + Math.floor(i / 5) * 34, vx: 0, vy: 0, r: 24 + i * 5 % 4, shape: `ball${i * 5 % 6}`, turn: i }));
    const wall = (ball: Ball) => {
      const dx = ball.x - R, dy = ball.y - R, far = Math.hypot(dx, dy) || 1, deep = far + ball.r - R + 5;
      if (deep > 0) bounce(ball, -dx / far, -dy / far, deep);
      if (ball.y + ball.r > 262) bounce(ball, 0, -1, ball.y + ball.r - 262);
    };
    for (let i = 0; i < 160; i += 1) tumble(balls, .02, wall);
    const paint = () => { pen.clearRect(0, 0, size, size); for (const ball of balls) { const r = ball.r * 1.07; pen.save(); pen.translate(ball.x, ball.y); pen.rotate(Math.sin(ball.turn) * .6); pen.drawImage(piece(ball.shape), -r, -r, r * 2, r * 2); pen.restore(); } };
    let frame = 0, last = 0, until = 0;
    const loop = (now: number) => { const step = Math.min(.033, (now - last) / 1000); last = now; knock(tumble(balls, step, wall)); paint(); frame = now < until || moving(balls) && now < until + 3000 ? requestAnimationFrame(loop) : 0; };
    stir.current = power => { for (const ball of balls) { const a = Math.random() * 7, v = (240 + Math.random() * 520) * power; ball.vx += Math.cos(a) * v; ball.vy += Math.sin(a) * v - 260 * power; } until = performance.now() + 500; if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop); } };
    paint();
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={box} />;
}

/** 旋鈕：按住繞圈轉，或輕輕點一下讓它自己轉完。 */
function Knob({ ready, onTurned, onTick }: { ready: boolean; onTurned: () => void; onTick: () => void }) {
  const button = useRef<HTMLButtonElement>(null), my = useRef({ from: 0, total: 0, step: 0, on: false, done: false });
  const set = (turn: number) => { my.current.total = turn; button.current!.style.setProperty('--turn', `${turn.toFixed(1)}deg`); };
  const tick = () => { my.current.step += 1; showSounds.crank(my.current.step); onTick(); };
  const angle = (event: PointerEvent) => { const { left, top, width, height } = button.current!.getBoundingClientRect(); return Math.atan2(event.clientY - top - height / 2, event.clientX - left - width / 2) * 180 / Math.PI; };
  const finish = () => {
    const state = my.current;
    if (state.done || !ready) return;
    state.done = true; state.on = false;
    const left = Math.max(60, 360 - Math.abs(state.total)), way = state.total < 0 ? -1 : 1, long = 180 + left * 1.5;
    button.current!.style.setProperty('--long', `${long}ms`); button.current!.classList.add('cl-knob-go');
    set(state.total + way * left);
    for (let i = 0; i < Math.round(left / 45); i += 1) setTimeout(tick, i * long * 45 / left);
    setTimeout(onTurned, long + 120);
  };
  const down = (event: PointerEvent) => { if (my.current.done || !ready) return; event.currentTarget.setPointerCapture(event.pointerId); my.current.on = true; my.current.from = angle(event); };
  const move = (event: PointerEvent) => {
    const state = my.current;
    if (!state.on) return;
    const now = angle(event), by = (now - state.from + 540) % 360 - 180;
    state.from = now;
    if (Math.abs(by) > 100) return; // 手指剛好經過正中央，方向不算
    set(state.total + by);
    if (Math.floor(Math.abs(state.total) / 30) > state.step) tick();
    if (Math.abs(state.total) > 330) finish();
  };
  const up = () => { if (my.current.on) finish(); }; // 轉得不夠也沒關係，放開會自己轉完
  useEffect(() => { if (ready) button.current?.focus({ preventScroll: true }); }, [ready]);
  return <button ref={button} type="button" data-silent aria-label="轉動旋鈕，召喚繁星" disabled={!ready} className="cl-knob" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={event => { if (!event.detail) finish(); }} onContextMenu={event => event.preventDefault()}><Clay shape="knob" /></button>;
}

/** 半顆蛋殼。 */
function Half({ color, low }: { color: string; low?: boolean }) {
  const box = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = box.current!, from = knead(180, 100, pen => { pen.fillStyle = color; pen.beginPath(); if (low) pen.arc(90, 8, 84, 0, Math.PI); else pen.arc(90, 92, 84, Math.PI, 0); pen.fill(); pen.beginPath(); pen.roundRect(2, low ? 2 : 84, 176, 14, 7); pen.fill(); }, { round: 20, rough: .9, seed: low ? 3 : 1 });
    canvas.width = from.width; canvas.height = from.height; canvas.getContext('2d')!.drawImage(from, 0, 0);
  }, [color, low]);
  return <canvas ref={box} className={low ? 'cl-half cl-half-low' : 'cl-half'} />;
}
function Egg({ draw: { track }, open, onTap }: { draw: LuckyDraw; open: boolean; onTap: () => void }) {
  const button = useRef<HTMLButtonElement>(null), { main } = gemOf(track.speakerRank);
  useEffect(() => { const timer = setTimeout(() => button.current?.focus({ preventScroll: true }), 1300); return () => clearTimeout(timer); }, []);
  return (
    <div className={cx('cl-egg', open && 'cl-egg-open')} style={gemStyle(track.speakerRank)}>
      <button ref={button} type="button" data-silent aria-label="打開扭蛋" disabled={open} onClick={onTap} className="cl-shell"><Half color="#fffdf9" low /><Half color={main} /><i /></button>
      <div data-prize className="cl-prize">
        <span className="cl-rays" />
        <Buddy happy data-prize-part className="cl-prize-buddy" />
        <span data-prize-part className="cl-prize-card">
          <span className="cl-prize-photo"><Cover track={track} full eager /></span>
          <b><Names>{track.speakers}</Names></b>
          <span className="cl-prize-rank"><RankBadge rank={track.speakerRank} size={40} />{track.speakerRank}</span>
        </span>
      </div>
    </div>
  );
}
