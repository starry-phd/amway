import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { LuckyDraw } from '../../../../shared/catalog';
import { Names } from '../../../features/lucky/Title';
import { RankBadge } from '../../../features/speakers/RankBadge';
import { Cover, cx } from '../../../ui';
import { clamp } from '../../kit/art';
import { burst } from '../../kit/burst';
import { gemOf, gemStyle } from '../../kit/gems';
import { ShowRoom, useShow } from '../../kit/show';
import { NEON, Plush, Tube } from '../art';
import { showSounds } from '../sounds';
import { createClaw, STARS } from './claw';
import { Machine } from './Machine';
import './summon.css';

type Phase = 'play' | 'grab' | 'prize' | 'open';
const HINTS = { play: { text: '挑一顆喜歡的星星', small: '左右移動爪子，再按「夾」' }, grab: { text: '夾住了，別掉下來…' }, prize: { text: '星星是你的了！', small: '點一下，看看裡面是誰' } } as const;
const LIGHTS = Object.values(NEON);

/** 夾娃娃機：自己移動爪子 → 夾 → 帶到出貨口 → 點開星星娃娃 → 揭曉。每次都夾得到，放著不動 12 秒也會自己夾。 */
export default function Show({ onClose }: { onClose: () => void }) {
  const show = useShow<Phase>(onClose, 'play'), { phase, setPhase, draw, wait, round } = show;
  const box = useRef<HTMLDivElement>(null), claw = useRef<ReturnType<typeof createClaw>>(null), late = useRef(0), busy = useRef(false), open = useRef<() => void>(() => undefined);
  const [picked, setPicked] = useState(1), [push, setPush] = useState(0);
  useEffect(() => { showSounds.enter(); }, []);
  useEffect(() => {
    let hush: (() => void) | undefined;
    const one = (name: string) => box.current!.querySelector(`[data-part=${name}]`) as never;
    const stars = STARS.map((_, i) => box.current!.querySelector<SVGGElement>(`[data-index="${i}"]`)!);
    busy.current = false;
    claw.current = createClaw({ cart: one('cart'), arm: one('arm'), cable: one('cable'), claw: one('claw'), left: one('left'), right: one('right'), stars }, on => { hush?.(); hush = on ? showSounds.motor() : undefined; });
    return () => { claw.current!.stop(); hush?.(); };
  }, [round]);
  /** 太久沒有動作就自己夾。 */
  const awake = () => { clearTimeout(late.current); if (!busy.current) late.current = window.setTimeout(() => void grab(), 12_000); };
  useEffect(() => {
    claw.current!.wander(phase === 'ask');
    if (phase === 'play') { awake(); box.current!.querySelector<HTMLElement>('.ne-grab')!.focus({ preventScroll: true }); }
    return () => clearTimeout(late.current);
  }, [phase, round]);

  const steer = (way: number) => { if (busy.current) return; if (way && !push) showSounds.push(); setPush(way); claw.current!.steer(way); awake(); };
  async function grab() {
    if (busy.current) return;
    busy.current = true; clearTimeout(late.current); setPush(0); setPhase('grab'); showSounds.grab();
    const machine = claw.current!, result = await show.call(machine.grab(showSounds).then(setPicked));
    if (!result) return;
    await machine.carry(showSounds.drop);
    await wait(.05);
    setPhase('prize');
    await wait(.7); showSounds.hello();
    await new Promise<void>(resolve => { const timer = setTimeout(resolve, 6000); open.current = () => { clearTimeout(timer); resolve(); }; });
    if (!show.alive()) return;
    const { glow, main, pair } = gemOf(result.track.speakerRank), x = innerWidth / 2, y = innerHeight * .36;
    setPhase('open'); showSounds.pop();
    burst({ x, y, kind: 'star5', count: 26 + glow * 8, colors: [STARS[picked].color, main, pair, ...LIGHTS], power: 1.3 });
    await wait(.55);
    showSounds.reveal(glow);
    burst({ x, y, kind: 'confetti', count: 44 + glow * 18, colors: [...LIGHTS, main, pair], power: 1.4 + glow * .1, up: .6 });
    show.reveal();
  }
  const keys = (event: KeyboardEvent) => { if (phase === 'play' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) { event.preventDefault(); if (event.type === 'keyup') steer(0); else if (!event.repeat) steer(event.key === 'ArrowLeft' ? -1 : 1); } };
  const aim = (event: PointerEvent<HTMLElement>) => { if (phase !== 'play' || (event.type === 'pointermove' && !event.currentTarget.hasPointerCapture(event.pointerId))) return; if (event.type === 'pointerdown') { event.currentTarget.setPointerCapture(event.pointerId); showSounds.push(); } const area = event.currentTarget.getBoundingClientRect(); claw.current!.aim(30 + (event.clientX - area.left) / area.width * 300); awake(); };
  const color = STARS[picked].color, out = phase === 'prize' || phase === 'open' || phase === 'answer';
  return (
    <ShowRoom show={show} look="ne-summon" hint={phase in HINTS ? HINTS[phase as keyof typeof HINTS] : null}>
      <div className="ne-arcade" data-phase={phase} onKeyDown={keys} onKeyUp={keys}>
        <span className="ne-arcade-sky" />
        <div className="ne-machine" ref={box} key={round} inert={phase !== 'play'}>
          <Machine />
          <b className="ne-machine-name" aria-hidden>召喚繁星</b>
          <div className="ne-window" onPointerDown={aim} onPointerMove={aim} />
          <Move way={-1} onPush={steer} onNudge={() => { claw.current!.nudge(-42); showSounds.push(); awake(); }} /><Stick push={push} onPush={steer} /><Move way={1} onPush={steer} onNudge={() => { claw.current!.nudge(42); showSounds.push(); awake(); }} />
          <button type="button" data-silent aria-label="夾，召喚繁星" className="ne-grab" onClick={() => void grab()}><span>夾</span></button>
          <span className="ne-brag" aria-hidden>夾到就是<br />你的星星</span>
        </div>
        {out && draw && <Prize key={`p${round}`} draw={draw} color={color} open={phase !== 'prize'} onOpen={() => open.current()} />}
      </div>
    </ShowRoom>
  );
}

/** 按住一直走，放開就停；用鍵盤按一下走一小步。 */
const Move = ({ way, onPush, onNudge }: { way: 1 | -1; onPush: (way: number) => void; onNudge: () => void }) => (
  <button type="button" data-silent aria-label={way < 0 ? '往左' : '往右'} className={cx('ne-move', way > 0 && 'ne-move-right')} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); onPush(way); }} onPointerUp={() => onPush(0)} onPointerCancel={() => onPush(0)} onClick={event => { if (!event.detail) onNudge(); }} onContextMenu={event => event.preventDefault()}><svg viewBox="0 0 24 24" aria-hidden><path d={way < 0 ? 'M16 4 6 12 16 20Z' : 'M8 4 18 12 8 20Z'} fill="currentColor" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" /></svg></button>
);
/** 搖桿：往哪邊推，爪子就往哪邊走。 */
function Stick({ push, onPush }: { push: number; onPush: (way: number) => void }) {
  const from = useRef<number | null>(null);
  const move = (event: PointerEvent) => { if (from.current === null) return; const way = clamp((event.clientX - from.current) / 26, -1, 1); onPush(Math.abs(way) < .25 ? 0 : way); };
  const up = () => { from.current = null; onPush(0); };
  return <span aria-hidden className="ne-stick" style={{ '--push': push } as React.CSSProperties} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); from.current = event.clientX; }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}><i /><b /></span>;
}

function Prize({ draw: { track }, color, open, onOpen }: { draw: LuckyDraw; color: string; open: boolean; onOpen: () => void }) {
  const button = useRef<HTMLButtonElement>(null), { main, pair } = gemOf(track.speakerRank);
  useEffect(() => button.current?.focus({ preventScroll: true }), []);
  return (
    <div className={cx('ne-prize', open && 'ne-prize-open')} style={gemStyle(track.speakerRank)}>
      <button ref={button} type="button" data-silent aria-label="打開星星娃娃" disabled={open} onClick={onOpen} className="ne-prize-star"><svg viewBox="-46 -46 92 92" aria-hidden><Plush color={color} wink={2} /></svg></button>
      <div data-prize className="ne-win">
        <span className="ne-win-face"><Cover track={track} full eager /><svg viewBox="0 0 200 200" aria-hidden><Tube d="M100 6a94 94 0 1 1-.1 0Z" color={main} w={5} /><Tube d="M100 17a83 83 0 1 1-.1 0Z" color={pair} w={3.4} className="ne-buzz" /></svg></span>
        <b><Names>{track.speakers}</Names></b>
        <span className="ne-win-rank"><RankBadge rank={track.speakerRank} size={40} />{track.speakerRank}</span>
      </div>
    </div>
  );
}
