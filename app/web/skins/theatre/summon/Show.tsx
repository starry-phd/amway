import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { LuckyDraw } from '../../../../shared/catalog';
import { Names } from '../../../features/lucky/Title';
import { RankBadge } from '../../../features/speakers/RankBadge';
import { Cover, cx } from '../../../ui';
import { burst } from '../../kit/burst';
import { gemOf, gemStyle } from '../../kit/gems';
import { ShowRoom, useShow } from '../../kit/show';
import { showSounds } from '../sounds';
import './summon.css';

type Phase = 'rope' | 'roll' | 'seal' | 'open';
const HINTS = { rope: { text: '拉下金繩，揭開今晚的主角', small: '心裡想著一件事，按住繩子往下拉' }, roll: { text: '鼓聲響起…' }, seal: { text: '得獎的是…', small: '點一下，拆開信封' } } as const;

/** 頒獎典禮：拉繩子 → 鼓聲倒數 → 布幕拉開 → 拆信封 → 揭曉。 */
export default function Show({ onClose }: { onClose: () => void }) {
  const show = useShow<Phase>(onClose, 'rope'), { phase, setPhase, draw, wait } = show;
  const [count, setCount] = useState(0), tear = useRef<() => void>(() => undefined);
  useEffect(() => { showSounds.enter(); }, []);

  async function start() {
    setPhase('roll'); setCount(0); showSounds.roll();
    const opening = (async () => { await wait(.5); for (const n of [3, 2, 1]) { setCount(n); showSounds.count(n); await wait(.72); } })();
    const result = await show.call(opening);
    if (!result) return;
    setCount(0); setPhase('seal'); showSounds.open();
    await wait(1);
    await new Promise<void>(resolve => { const late = setTimeout(resolve, 8000); tear.current = () => { clearTimeout(late); resolve(); }; });
    if (!show.alive()) return;
    setPhase('open'); showSounds.crack();
    await wait(.75); showSounds.card();
    await wait(.85);
    const { glow, main, pair } = gemOf(result.track.speakerRank), x = innerWidth / 2, y = innerHeight * .34;
    showSounds.reveal(glow);
    burst({ x, y, kind: 'confetti', count: 60 + glow * 20, colors: ['#ffe39a', '#e2b04a', '#fff3bf', main, pair, '#d62a45'], power: 1.4 + glow * .1, up: .6 });
    burst({ x, y, kind: 'star5', count: 16 + glow * 8, colors: ['#ffe39a', '#e2b04a', main], power: 1.1 });
    show.reveal();
  }
  return (
    <ShowRoom show={show} look="th-summon" hint={phase in HINTS ? HINTS[phase as keyof typeof HINTS] : null}>
      <div className="th-gala" key={show.round} data-phase={phase}>
        <span className="th-gala-rays" /><span className="th-gala-floor" /><span className="th-gala-spot" />
        {(phase === 'seal' || phase === 'open' || phase === 'answer') && draw && <Envelope draw={draw} open={phase !== 'seal'} onTear={() => tear.current()} />}
        <span className="th-big th-gala-side" /><span className="th-big th-gala-side th-gala-right" /><span className="th-gala-swags" />
        <span className="th-gala-lamp" /><span className="th-gala-lamp th-gala-lamp-2" />
        {count > 0 && <b key={count} className="th-gala-count" aria-hidden>{count}</b>}
        {phase === 'rope' && <Rope onPull={() => void start()} />}
      </div>
    </ShowRoom>
  );
}

/** 金繩：往下拉到底，或輕輕點一下，都會開演。 */
function Rope({ onPull }: { onPull: () => void }) {
  const button = useRef<HTMLButtonElement>(null), my = useRef({ y: 0, by: 0, on: false, step: 0, done: false });
  const set = (by: number) => { my.current.by = by; button.current!.style.setProperty('--pull', `${by}px`); };
  const finish = () => { if (my.current.done) return; my.current.done = true; button.current!.classList.add('th-rope-go'); setTimeout(onPull, 420); };
  const down = (event: PointerEvent) => { if (my.current.done) return; event.currentTarget.setPointerCapture(event.pointerId); Object.assign(my.current, { y: event.clientY, on: true, step: 0 }); };
  const move = (event: PointerEvent) => {
    const state = my.current;
    if (!state.on || state.done) return;
    const by = Math.max(0, event.clientY - state.y), eased = 150 * (1 - Math.exp(-by / 150));
    set(eased);
    const step = Math.floor(eased / 14);
    if (step > state.step) { state.step = step; showSounds.rope(step); }
    if (by > 170) { state.on = false; finish(); }
  };
  const up = () => { if (!my.current.on) return; my.current.on = false; finish(); }; // 拉得不夠也沒關係，放開就開演
  useEffect(() => button.current?.focus({ preventScroll: true }), []);
  return <button ref={button} type="button" data-silent aria-label="拉下金繩，召喚繁星" className="th-rope" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={event => { if (!event.detail) finish(); }} onContextMenu={event => event.preventDefault()}><i /><span /></button>;
}

function Envelope({ draw: { track }, open, onTear }: { draw: LuckyDraw; open: boolean; onTear: () => void }) {
  return (
    <div className={cx('th-letter', open && 'th-letter-open')} style={gemStyle(track.speakerRank)}>
      <div className="th-letter-body">
        <span className="th-letter-back" /><span className="th-letter-flap" />
        <span className="th-letter-front" />
        <button type="button" data-silent aria-label="拆開信封" disabled={open} onClick={onTear} className="th-seal"><i /><i /></button>
      </div>
      <div data-prize className="th-winner">
        <span className="th-winner-photo"><Cover track={track} full eager /></span>
        <b><Names>{track.speakers}</Names></b>
        <span className="th-winner-rank"><RankBadge rank={track.speakerRank} size={40} />{track.speakerRank}</span>
      </div>
    </div>
  );
}
