import { Sparkles, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { navigate } from 'wouter/use-browser-location';
import type { LuckyDraw } from '../../../../shared/catalog';
import { minutesLabel } from '../../../../shared/time';
import type { Track } from '../../../../shared/types';
import { to } from '../../../core/links';
import { Again } from '../../../features/lucky/Again';
import { Ask } from '../../../features/lucky/Ask';
import { Bonus } from '../../../features/lucky/Bonus';
import { Listen } from '../../../features/lucky/Listen';
import { Title } from '../../../features/lucky/Title';
import { useFullscreen, useSummon } from '../../../features/lucky/summon';
import { afterSheet } from '../../../features/shared/urlState';
import { play } from '../../../player/engine';
import { Button, cx } from '../../../ui';
import { onLean, prefs } from '../../kit/prefs';
import { gemOf, gemStyle } from '../../kit/gems';
import { summonSounds } from '../sounds';
import { paintFront } from './cards';
import { createSummonScene, type SummonScene } from './summonScene';
import './summon.css';

type Phase = 'ask' | 'charge' | 'cyclone' | 'pick' | 'reveal' | 'answer';
const FULL_MS = 1500, PICK_MS = 9000;

/** 3D 抽卡：按住蓄力、放開召喚、選一張、翻開。扣電池與結果都由 useSummon 決定，和簡單版一模一樣。 */
export default function SummonShow({ onClose }: { onClose: () => void }) {
  const summon = useSummon();
  const { cost, mustAsk } = summon;
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<SummonScene>(null), card = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>(() => mustAsk() ? 'ask' : 'charge');
  const [draw, setDraw] = useState<LuckyDraw | null>(null);
  const [problem, setProblem] = useState('');
  const alive = useRef(true), whoosh = useRef(0), picked = useRef<(index: number) => void>(() => undefined);
  const now = useRef(phase), arranging = useRef(() => {});
  now.current = phase;

  useEffect(() => {
    alive.current = true;
    const stage = scene.current = createSummonScene(canvas.current!); // 做不出來會丟出錯誤，由外面的 Safe 換成簡單版
    const arrange = () => {
      const area = card.current!.getBoundingClientRect(), ask = canvas.current!.parentElement!.querySelector('.ask-art')?.getBoundingClientRect();
      stage.arrange((area.top + area.height / 2) / innerHeight, area.height / innerHeight);
      if (ask?.height) stage.askRoom(ask.top / innerHeight, ask.bottom / innerHeight);
    };
    arranging.current = arrange;

    stage.onFit(arrange); arrange();
    const place = new ResizeObserver(arrange); // 答案的字比較多時，留給卡片的位置會變矮
    place.observe(card.current!);
    stage.idle(now.current === 'ask');
    summonSounds.enter();
    void stage.faces(summon.faces(8));
    const still = onLean(stage.lean);
    return () => { alive.current = false; clearInterval(whoosh.current); still(); place.disconnect(); stage.destroy(); };
  }, []);
  const dialog = useFullscreen(onClose); // 要排在場景後面：場景做不出來時還沒動到返回鍵，才能乾淨地換成簡單版

  useLayoutEffect(() => arranging.current(), [phase, problem]); // 詢問畫面的字有多高，牌就讓到上面

  async function launch() {
    const stage = scene.current!;
    setPhase('cyclone'); setProblem('');
    stage.charge(1); stage.cyclone(); summonSounds.launch();
    whoosh.current = window.setInterval(() => summonSounds.shuffle(Math.floor(Math.random() * 9)), 130);
    try {
      const [result] = await Promise.all([summon.call(), stage.wait(2)]);
      const art = await paintFront(result.track, true);
      if (!alive.current) return;
      clearInterval(whoosh.current);
      setPhase('pick');
      await stage.deal();
      const index = await new Promise<number>(resolve => { picked.current = resolve; setTimeout(() => resolve(2), PICK_MS); });
      if (!alive.current) return;
      setPhase('reveal');
      await stage.reveal(index, result.track, art);
      if (!alive.current) return;
      summon.seen();
      setDraw(result);
      setPhase('answer');
    } catch (error) {
      if (!alive.current) return;
      setProblem((error as Error).message);
      stage.idle(true);
      setPhase('ask');
    } finally { clearInterval(whoosh.current); }
  }
  const again = () => { const ask = mustAsk(); scene.current!.idle(ask); setPhase(ask ? 'ask' : 'charge'); };
  const leave = (then: () => void) => { onClose(); afterSheet(then); };

  // 手指：選牌、點一下加快、展示時轉動卡片
  const drag = useRef<{ x: number; at: number; speed: number } | null>(null);
  const down = (event: PointerEvent) => {
    if (phase === 'cyclone' || phase === 'reveal') scene.current!.hurry();
    if (phase === 'answer') { drag.current = { x: event.clientX, at: performance.now(), speed: 0 }; scene.current!.grab(); event.currentTarget.setPointerCapture(event.pointerId); }
  };
  const move = (event: PointerEvent) => {
    scene.current?.lean(event.clientX / innerWidth * 2 - 1, 1 - event.clientY / innerHeight * 2);
    if (phase === 'pick') scene.current!.hover(event.clientX, event.clientY);
    if (drag.current) { const time = performance.now(), by = (event.clientX - drag.current.x) * .012; drag.current.speed = by / Math.max(8, time - drag.current.at) * 1000; Object.assign(drag.current, { x: event.clientX, at: time }); scene.current!.drag(by); }
  };
  const up = (event: PointerEvent) => {
    if (drag.current) { scene.current!.release(performance.now() - drag.current.at > 80 ? 0 : drag.current.speed); drag.current = null; return; }
    if (phase === 'pick' && event.type === 'pointerup') { const index = scene.current!.pick(event.clientX, event.clientY); if (index >= 0) picked.current(index); }
  };

  return (
    <dialog ref={dialog} aria-label="召喚繁星" className="summon dark" onCancel={event => { event.preventDefault(); onClose(); }}>
      <canvas ref={canvas} className="summon-stage" data-phase={phase} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-hidden />
      <div className="summon-room"><div ref={card} className="summon-card" /><div className="summon-gap" /></div>
      {phase === 'ask' && <div className="summon-ask"><Ask summon={summon} problem={problem} art={null} onSummon={() => { scene.current!.idle(); setPhase('charge'); }} onEarn={() => leave(() => navigate(to.battery))} /></div>}
      {phase === 'charge' && <Charge scene={scene} onFull={() => void launch()} />}
      {phase === 'cyclone' && <p role="status" className="summon-hint">繁星正在為你挑選…<small>點一下畫面可以加快</small></p>}
      {phase === 'pick' && <div className="summon-hint"><p role="status">有一張在呼喚你<small>點你有感覺的那一張</small></p>
        <span className="sr-only">{[0, 1, 2, 3, 4].map(i => <button key={i} type="button" onClick={() => picked.current(i)}>選第 {i + 1} 張</button>)}</span></div>}
      {phase === 'answer' && draw && <>
        <span className="summon-flash" aria-hidden style={gemStyle(draw.track.speakerRank)} />
        <Answer draw={draw} again={<Again cost={cost} />} onAgain={again}
          onPlay={track => { onClose(); void play(track); }} onEarn={() => leave(() => navigate(to.battery))} onDetail={() => leave(() => navigate(to.track(draw.track.id)))} />
      </>}
      <button type="button" aria-label="關閉" onClick={onClose} className="summon-close"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}

/** 能量球：按住蓄力，滿了自動發射；只點一下也可以，會自己充滿。 */
function Charge({ scene, onFull }: { scene: React.RefObject<SummonScene | null>; onFull: () => void }) {
  const ring = useRef<HTMLButtonElement>(null);
  const state = useRef({ level: 0, held: false, auto: false, frame: 0, last: 0, sound: null as ReturnType<typeof summonSounds.charge> | null, notch: 0, over: false });
  const step = (time: number) => {
    const my = state.current, delta = Math.min(50, time - my.last);
    my.last = time;
    my.level = my.held || my.auto ? my.level + delta / (my.auto && !my.held ? FULL_MS * .55 : FULL_MS) : my.level - delta / 700;
    my.level = Math.max(0, Math.min(1, my.level));
    scene.current?.charge(my.level);
    my.sound?.level(my.level);
    ring.current?.style.setProperty('--charge', String(my.level));
    const notch = Math.floor(my.level * 8);
    if (notch > my.notch && prefs.get().haptics) navigator.vibrate?.(8 + notch * 3);
    my.notch = notch;
    if (my.level >= 1 && !my.over) { my.over = true; my.sound?.stop(); onFull(); return; }
    if (my.level > 0 || my.held || my.auto) my.frame = requestAnimationFrame(step); else { my.frame = 0; my.sound?.stop(); my.sound = null; }
  };
  const run = () => { const my = state.current; my.sound ||= summonSounds.charge(); if (!my.frame) { my.last = performance.now(); my.frame = requestAnimationFrame(step); } };
  const press = (event: PointerEvent) => { event.currentTarget.setPointerCapture(event.pointerId); state.current.held = true; run(); };
  // 放開時不管充了多少，都會自己充滿；使用者不會因為按太短而卡住
  const release = () => { const my = state.current; if (!my.held) return; my.held = false; my.auto = true; };
  const key = (event: KeyboardEvent) => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); state.current.auto = true; run(); } };
  useEffect(() => { ring.current?.focus({ preventScroll: true }); return () => { cancelAnimationFrame(state.current.frame); state.current.sound?.stop(); }; }, []);
  return (
    <div className="summon-charge">
      <p>心裡想著一件事</p>
      <button ref={ring} type="button" aria-label="召喚繁星" onPointerDown={press} onPointerUp={release} onPointerCancel={release} onKeyDown={key} onContextMenu={event => event.preventDefault()} className="summon-orb"><i /><i /><Sparkles className="size-12" aria-hidden /></button>
      <p className="text-white/80">按住蓄力，放開召喚</p>
    </div>
  );
}

function Answer({ draw: { track, bonus }, again, onAgain, onPlay, onEarn, onDetail }: { draw: LuckyDraw; again: ReactNode; onAgain: () => void; onPlay: (track: Track) => void; onEarn: () => void; onDetail: () => void }) {
  const title = useRef<HTMLHeadingElement>(null), panel = useRef<HTMLDivElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    const box = panel.current!, room = box.parentElement!.querySelector<HTMLElement>('.summon-room')!;
    const size = new ResizeObserver(() => room.style.setProperty('--need', `${box.offsetHeight + 12}px`));
    size.observe(box);
    return () => { size.disconnect(); room.style.removeProperty('--need'); };
  }, []);
  const gem = gemOf(track.speakerRank);
  return (
    <div ref={panel} className="summon-answer" style={gemStyle(track.speakerRank)}>
      <p className="summon-light"><span>{gem.name}之光</span></p>
      <h1 ref={title} tabIndex={-1} className="line-clamp-2 text-[1.35rem] font-extrabold leading-snug outline-none"><Title>{track.title}</Title></h1>
      <p className="text-white/85">{[track.speakers.join('、'), minutesLabel(track.duration)].join('・')}</p>
      <Bonus bonus={bonus} className="rounded-full bg-white/15 px-3.5 py-1.5" icon="text-[#ffe08a]" />
      <Listen track={track} className="mt-1" onPlay={onPlay} onEarn={onEarn}>
        <div className="grid w-full grid-cols-2 gap-3">
          <Button variant="outline" className="px-2! text-[min(1em,4.9vw)]" onClick={onDetail}>看詳細內容</Button>
          <Button variant="outline" className="px-2! text-[min(1em,4.9vw)]" onClick={onAgain}>{again}</Button>
        </div>
      </Listen>
    </div>
  );
}
