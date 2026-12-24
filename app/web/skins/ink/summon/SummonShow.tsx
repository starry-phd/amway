import { BatteryCharging, Play, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { navigate } from 'wouter/use-browser-location';
import { formatBatteries } from '../../../../shared/battery';
import type { LuckyDraw } from '../../../../shared/catalog';
import { minutesLabel } from '../../../../shared/time';
import { to } from '../../../core/links';
import { Again } from '../../../features/lucky/Again';
import { Ask } from '../../../features/lucky/Ask';
import { Title } from '../../../features/lucky/Title';
import { useFullscreen, useSummon } from '../../../features/lucky/summon';
import { afterSheet } from '../../../features/shared/urlState';
import { RankBadge } from '../../../features/speakers/RankBadge';
import { play } from '../../../player/engine';
import { Button, Cover, cx } from '../../../ui';
import { burst } from '../../kit/burst';
import { gemOf, gemStyle } from '../../kit/gems';
import { dragonSounds } from '../sounds';
import { createDragonScene, type DragonScene } from './scene';
import './summon.css';

type Phase = 'ask' | 'eye' | 'fly' | 'pick' | 'open' | 'answer';
const FULL_MS = 1500, PICK_MS = 9000, WORDS = ['緣', '志', '悟', '行', '光'];

/** 畫龍點睛：龍畫好了只差眼睛，點上去就活過來飛，垂下五卷畫，選一卷打開。扣電池與結果都由 useSummon 決定，和別款一模一樣。 */
export default function SummonShow({ onClose }: { onClose: () => void }) {
  const summon = useSummon();
  const { cost, mustAsk } = summon;
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), scene = useRef<DragonScene>(null), alive = useRef(true), hush = useRef(() => {});
  const [phase, setPhase] = useState<Phase>(() => mustAsk() ? 'ask' : 'eye');
  const [draw, setDraw] = useState<LuckyDraw | null>(null), [chosen, setChosen] = useState(-1), [problem, setProblem] = useState('');
  const picked = useRef<(index: number) => void>(() => undefined);

  useEffect(() => {
    alive.current = true;
    const stage = scene.current = createDragonScene(canvas.current!, (x, y, size) => { const { style } = box.current!; style.setProperty('--x', `${x}px`); style.setProperty('--y', `${y}px`); style.setProperty('--eye', `${size}px`); }); // 做不出來會丟出錯誤，由外面的 Safe 換成平面版
    dragonSounds.enter();
    return () => { alive.current = false; hush.current(); stage.destroy(); };
  }, []);
  const dialog = useFullscreen(onClose); // 要排在場景後面：場景做不出來時還沒動到返回鍵，才能乾淨地換成平面版

  async function launch() {
    const stage = scene.current!;
    setPhase('fly'); setProblem(''); setChosen(-1); setDraw(null);
    try {
      const [result] = await Promise.all([summon.call(), stage.awaken().then(() => stage.wait(3.4))]);
      const photo = new Image(); photo.src = result.track.cover || result.track.thumb; // 打開時照片已經在了
      if (!alive.current) return;
      stage.guard(); setPhase('pick');
      const timers = WORDS.map((_, i) => setTimeout(() => dragonSounds.drop(i), 160 + i * 130));
      hush.current = () => timers.forEach(clearTimeout);
      const index = await new Promise<number>(resolve => { const timer = setTimeout(() => resolve(2), PICK_MS); picked.current = value => { clearTimeout(timer); resolve(value); }; });
      if (!alive.current) return;
      const { glow, main, pair } = gemOf(result.track.speakerRank);
      dragonSounds.pick(); setChosen(index); setDraw(result); setPhase('open');
      hush.current = dragonSounds.suspense(glow);
      await stage.wait(1.25);
      if (!alive.current) return;
      dragonSounds.unroll(); box.current!.dataset.open = '';
      await stage.wait(1.3);
      if (!alive.current) return;
      dragonSounds.reveal(glow);
      const x = innerWidth / 2, y = innerHeight * .33;
      stage.splash(x, y, 24 + glow * 12, .9, .7);
      burst({ x, y, kind: 'blot', count: 18 + glow * 10, colors: ['#c9a14a', '#f0d68e', main, pair], power: 1 + glow * .14 });
      if (glow > 2) burst({ x, y, kind: 'petal', count: 26, colors: ['#b5342a', '#d8707c', '#e9a3a9'], power: 1.3, up: .8 });
      summon.seen(); setPhase('answer');
    } catch (error) {
      if (!alive.current) return;
      setProblem((error as Error).message); stage.repaint(); setPhase('ask');
    }
  }
  const again = () => { delete box.current!.dataset.open; scene.current!.repaint(); setDraw(null); setChosen(-1); setPhase(mustAsk() ? 'ask' : 'eye'); dragonSounds.enter(); };
  const leave = (then: () => void) => { onClose(); afterSheet(then); };
  const pick = (index: number) => { if (phase === 'pick') picked.current(index); };

  return (
    <dialog ref={dialog} aria-label="召喚繁星" className="ink-summon" onCancel={event => { event.preventDefault(); onClose(); }}>
      <canvas ref={canvas} className="ink-summon-stage" onPointerDown={() => { if (phase === 'fly') scene.current!.hurry(); }} aria-hidden />
      <div ref={box} className="ink-summon-room" data-phase={phase}>
        {phase === 'ask' && <div className="ink-summon-ask"><Ask summon={summon} problem={problem} art={<span style={{ height: 'calc(var(--sky) - 2.5rem)' }} />} onSummon={() => setPhase('eye')} onEarn={() => leave(() => navigate(to.battery))} /></div>}
        {phase === 'eye' && <Dot scene={scene} onFull={() => void launch()} />}
        {phase === 'fly' && <p role="status" className="ink-summon-hint">龍醒了，正在為你尋找…<small>點一下畫面，牠會飛快一點</small></p>}
        {(phase === 'pick' || phase === 'open') && <div className="ink-rolls">
          {WORDS.map((word, i) => <button key={word} type="button" aria-label={`選第 ${i + 1} 卷`} disabled={phase === 'open'} onClick={() => pick(i)} className={cx('ink-roll', phase === 'open' && (chosen === i ? 'ink-roll-chosen' : 'ink-roll-gone'))} style={{ '--i': i } as React.CSSProperties}><span className="ink-roll-body"><b>{word}</b></span></button>)}
        </div>}
        {phase === 'pick' && <p role="status" className="ink-summon-hint">龍帶來了五卷畫<small>點你有感覺的那一卷</small></p>}
        {(phase === 'open' || phase === 'answer') && draw && <Oracle draw={draw} />}
        {phase === 'answer' && draw && <Answer draw={draw} again={<Again cost={cost} />} onAgain={again}
          onPlay={() => { onClose(); void play(draw.track); }} onDetail={() => leave(() => navigate(to.track(draw.track.id)))} />}
      </div>
      <button type="button" aria-label="關閉" onClick={onClose} className="ink-summon-close"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}

/** 龍的眼睛：按住，筆會慢慢落下；只點一下也可以，會自己點完。 */
function Dot({ scene, onFull }: { scene: React.RefObject<DragonScene | null>; onFull: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const state = useRef({ level: 0, held: false, auto: false, frame: 0, last: 0, notch: 0, over: false });
  const step = (time: number) => {
    const my = state.current, delta = Math.min(50, time - my.last);
    my.last = time;
    my.level = Math.max(0, Math.min(1, my.held || my.auto ? my.level + delta / (my.auto && !my.held ? FULL_MS * .6 : FULL_MS) : my.level - delta / 700));
    scene.current?.gather(my.level);
    const notch = Math.floor(my.level * 8);
    if (notch > my.notch) dragonSounds.gather(notch);
    my.notch = notch;
    if (my.level >= 1 && !my.over) { my.over = true; onFull(); return; }
    my.frame = my.level > 0 || my.held || my.auto ? requestAnimationFrame(step) : 0;
  };
  const run = () => { const my = state.current; if (!my.frame) { my.last = performance.now(); my.frame = requestAnimationFrame(step); } };
  const press = (event: PointerEvent) => { event.currentTarget.setPointerCapture(event.pointerId); state.current.held = true; run(); };
  // 放開時不管按了多久，都會自己點完；使用者不會因為按太短而卡住
  const release = () => { const my = state.current; if (!my.held) return; my.held = false; my.auto = true; };
  const key = (event: KeyboardEvent) => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); state.current.auto = true; run(); } };
  useEffect(() => { button.current?.focus({ preventScroll: true }); return () => cancelAnimationFrame(state.current.frame); }, []);
  return (
    <>
      <button ref={button} type="button" data-silent aria-label="為龍點上眼睛，召喚繁星" onPointerDown={press} onPointerUp={release} onPointerCancel={release} onKeyDown={key} onContextMenu={event => event.preventDefault()} className="ink-eye-target"><i /><i /></button>
      <p className="ink-summon-hint ink-summon-hint-big">畫龍點睛<small>心裡想著一件事，按住龍的眼睛</small></p>
    </>
  );
}

/** 打開的那幅掛軸：先是墨色的人像，再慢慢染上顏色，最後蓋章。 */
function Oracle({ draw: { track } }: { draw: LuckyDraw }) {
  return (
    <div className="ink-oracle" style={gemStyle(track.speakerRank)}>
      <span className="ink-oracle-rod" aria-hidden />
      <div className="ink-oracle-paper">
        <span className="ink-oracle-photo"><Cover track={track} full eager className="ink-oracle-ink" /><Cover track={track} full eager className="ink-oracle-color" /></span>
        <span className="ink-oracle-name"><b>{track.speakers.map((name, i) => <span key={name} className="inline-block">{i > 0 && '・'}{name}</span>)}</b>{track.speakerRank && <small>{track.speakerRank}</small>}</span>
        <span className="ink-oracle-seal" aria-hidden>{'繁星\n回聲'}</span>
        <RankBadge rank={track.speakerRank} size={44} className="ink-oracle-medal" />
      </div>
      <span className="ink-oracle-rod ink-oracle-weight" aria-hidden />
    </div>
  );
}

function Answer({ draw: { track, bonus }, again, onAgain, onPlay, onDetail }: { draw: LuckyDraw; again: ReactNode; onAgain: () => void; onPlay: () => void; onDetail: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return (
    <div className="ink-answer">
      <h1 ref={title} tabIndex={-1} className="line-clamp-2 outline-none"><Title>{track.title}</Title></h1>
      <p>{[track.speakers.join('、'), minutesLabel(track.duration)].join('・')}</p>
      {bonus > 0 && <p className="inline-flex items-center gap-2 font-semibold text-brand-ink"><BatteryCharging className="size-5" aria-hidden /><span>今天聽完，<span className="inline-block">再送你 {formatBatteries(bonus)} 顆電池</span></span></p>}
      <Button size="lg" block icon={Play} className="mt-1" onClick={onPlay}>現在就聽</Button>
      <div className="mt-1 grid w-full grid-cols-2 gap-3">
        <Button variant="outline" className="px-2! text-[min(1em,4.9vw)]" onClick={onDetail}>看詳細內容</Button>
        <Button variant="outline" className="px-2! text-[min(1em,4.9vw)]" onClick={onAgain}>{again}</Button>
      </div>
    </div>
  );
}
