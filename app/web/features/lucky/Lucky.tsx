import { BatteryCharging, Play, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { navigate } from 'wouter/use-browser-location';
import type { LuckyDraw } from '../../../shared/catalog';
import { formatBatteries } from '../../../shared/battery';
import { minutesLabel } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { play } from '../../player/engine';
import { part } from '../../skins/runtime';
import { Button, Cover } from '../../ui';
import { afterSheet } from '../shared/urlState';
import { RankBadge } from '../speakers/RankBadge';
import { Again } from './Again';
import { Ask, Center } from './Ask';
import { Title } from './Title';
import { useFullscreen, useSummon } from './summon';
import './lucky.css';

const SPIN_MS = 2600;
const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 平面版的召喚畫面；3D 版在裝置不支援時也會用它。 */
export const FlatLucky = ({ open, onClose }: { open: boolean; onClose: () => void }) => open ? <Stage onClose={onClose} /> : null;
/** 召喚繁星：讓宇宙替你挑一場演講。 */
export const Lucky = part('Lucky', FlatLucky);

function Stage({ onClose }: { onClose: () => void }) {
  const summon = useSummon();
  const { cost, mustAsk } = summon;
  const dialog = useFullscreen(onClose);
  const [phase, setPhase] = useState<'ask' | 'spin' | 'gather' | 'answer'>(() => mustAsk() ? 'ask' : 'spin');
  const [faces, setFaces] = useState<Track[]>([]);
  const [draw, setDraw] = useState<LuckyDraw | null>(null);
  const [problem, setProblem] = useState('');
  const skip = useRef<() => void>(() => undefined);
  const alive = useRef(true);

  async function start() {
    setFaces(summon.faces(9));
    setProblem('');
    setPhase('spin');
    const shown = calm() ? Promise.resolve() : Promise.race([wait(SPIN_MS), new Promise<void>(resolve => { skip.current = resolve; })]);
    try {
      const result = await summon.call();
      if (result.track.cover) new Image().src = result.track.cover;
      await shown;
      if (!alive.current) return;
      if (!calm()) { setPhase('gather'); await wait(400); }
      summon.seen();
      setDraw(result);
      setPhase('answer');
    } catch (error) {
      setProblem((error as Error).message);
      setPhase('ask');
    }
  }
  const again = () => mustAsk() ? setPhase('ask') : void start();
  const leave = (then: () => void) => { onClose(); afterSheet(then); };

  useEffect(() => { alive.current = true; if (phase === 'spin') void start(); return () => { alive.current = false; }; }, []);

  return (
    <dialog ref={dialog} aria-label="召喚繁星" className={`lucky ${phase === 'gather' ? 'lucky-gather' : ''}`} onCancel={event => { event.preventDefault(); onClose(); }}>
      <span className="lucky-sky" aria-hidden>{[['80%', '-6%', '0s'], ['105%', '18%', '.9s'], ['60%', '-10%', '1.7s']].map(([x, y, delay]) => <i key={x} className="lucky-meteor" style={{ '--x': x, '--y': y, '--wait': delay } as CSSProperties} />)}</span>
      {(phase === 'spin' || phase === 'gather') && <div role="status" className="lucky-space" onClick={() => skip.current()}>
        <span className="lucky-core" aria-hidden />
        <div className="lucky-orbit" aria-hidden>{faces.map((track, i) => <span key={track.id} className="lucky-face" style={{ '--a': `${i * 360 / faces.length}deg` } as CSSProperties}><Cover track={track} eager /></span>)}</div>
        <p className="absolute inset-x-0 bottom-[14%] text-center text-xl font-bold tracking-widest">繁星正在為你挑選…<span className="mt-2 block text-base font-medium tracking-normal text-white/70">點一下畫面可以略過</span></p>
      </div>}
      {phase === 'ask' && <Ask summon={summon} problem={problem} onSummon={() => void start()}
        art={<span className="relative grid size-32 place-items-center"><span className="lucky-core left-0! top-0! m-0! size-full!" aria-hidden /><Sparkles className="relative size-14 text-[#3a1230]" aria-hidden /></span>} onEarn={() => leave(() => navigate(to.battery))} />}
      {phase === 'answer' && draw && <Answer draw={draw} again={<Again cost={cost} />} onAgain={again}
        onPlay={() => { onClose(); void play(draw.track); }} onDetail={() => leave(() => navigate(to.track(draw.track.id)))} />}
      <button type="button" aria-label="關閉" onClick={onClose} className="fixed right-3 top-[calc(env(safe-area-inset-top)+.75rem)] grid size-12 place-items-center rounded-full bg-white/15 backdrop-blur transition active:scale-90"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}

function Answer({ draw: { track, bonus }, again, onAgain, onPlay, onDetail }: { draw: LuckyDraw; again: ReactNode; onAgain: () => void; onPlay: () => void; onDetail: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <Center>
      <span className="lucky-flash" aria-hidden />
      <div className="lucky-answer">
        <span className="lucky-rays" aria-hidden />
        <Cover track={track} full eager className="lucky-photo" />
        {Array.from({ length: 10 }, (_, i) => <svg key={i} aria-hidden viewBox="0 0 10 10" className="lucky-spark" style={{ '--a': `${i * 36}deg` } as CSSProperties}><path fill="currentColor" d="M5 0 6 4 10 5 6 6 5 10 4 6 0 5 4 4Z" /></svg>)}
      </div>
      <div className="lucky-late relative grid w-full justify-items-center gap-2">
        <p className="font-bold tracking-[.2em] text-[#ffe08a]">宇宙繁星回應你</p>
        <h1 ref={title} tabIndex={-1} className="text-2xl font-extrabold outline-none"><Title>{track.title}</Title></h1>
        <p className="flex items-center justify-center gap-2 text-lg"><RankBadge rank={track.speakerRank} size={40} />{track.speakers.join('、')}{track.speakerRank && <span className="text-white/75">{track.speakerRank}</span>}</p>
        <p className="text-white/75">{minutesLabel(track.duration)}</p>
        {bonus > 0 && <p className="mt-1 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 font-semibold"><BatteryCharging className="size-5 text-[#ffe08a]" aria-hidden /><span>今天聽完，<span className="inline-block">再送你 {formatBatteries(bonus)} 顆電池</span></span></p>}
        <Button size="lg" block icon={Play} className="mt-3" onClick={onPlay}>現在就聽</Button>
        <div className="grid w-full grid-cols-2 gap-3">
          <Button variant="ghost" className="bg-white/15! px-2! text-[min(1em,4.9vw)] text-white!" onClick={onDetail}>看詳細內容</Button>
          <Button variant="ghost" className="bg-white/15! px-2! text-[min(1em,4.9vw)] text-white!" onClick={onAgain}>{again}</Button>
        </div>
      </div>
    </Center>
  );
}
