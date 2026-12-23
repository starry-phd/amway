import { BatteryCharging, Play, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { navigate } from 'wouter/use-browser-location';
import type { LuckyDraw } from '../../../shared/catalog';
import { formatBatteries } from '../../../shared/battery';
import { minutesLabel, taiwanDay } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { api, RequestError } from '../../core/api';
import { to } from '../../core/links';
import { refreshSession, useSession, useTracks } from '../../core/query';
import { saved } from '../../core/store';
import { play } from '../../player/engine';
import { Button, Cover } from '../../ui';
import { afterSheet } from '../shared/urlState';
import { RankBadge } from '../speakers/RankBadge';
import './lucky.css';

const SKIP_KEY = 'echo_lucky_agreed';
const SPIN_MS = 2600;
const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const shuffle = <T,>(list: T[]) => list.map(item => [Math.random(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);

/** 還沒看到結果的那一次。中途斷線或關掉視窗，下次沿用同一個代碼，伺服器會給同一場，不會重複扣電池。 */
const pending = { id: '', who: '' };

/** 召喚繁星：讓宇宙替你挑一場演講。 */
export function Lucky({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <Stage onClose={onClose} /> : null;
}

/** 全螢幕視窗；手機的返回鍵和 Esc 都會關閉。 */
function useFullscreen(onClose: () => void) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    dialog.current!.showModal();
    // 桌機替捲軸預留的那一條也要蓋掉，才是真的全螢幕
    const { style } = document.documentElement;
    const before = { overflow: style.overflow, scrollbarGutter: style.scrollbarGutter };
    Object.assign(style, { overflow: 'hidden', scrollbarGutter: 'auto' });
    const marker = { ...history.state, sheet: `lucky-${Date.now()}` };
    history.pushState(marker, '');
    const mine = () => history.state?.sheet === marker.sheet;
    const onPop = () => { if (!mine()) close.current(); };
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      Object.assign(style, before);
      if (mine()) history.back();
    };
  }, []);
  return dialog;
}

function Stage({ onClose }: { onClose: () => void }) {
  const session = useSession().data;
  const { data: tracks = [] } = useTracks();
  const dialog = useFullscreen(onClose);
  const who = session?.me?.id || '';
  const cost = who ? session!.settings.luckyCost : 0;
  if (pending.who !== who) Object.assign(pending, { id: '', who });
  const mustAsk = () => cost > 0 && !pending.id && saved.get(SKIP_KEY, '') !== taiwanDay();
  const [phase, setPhase] = useState<'ask' | 'spin' | 'gather' | 'answer'>(() => mustAsk() ? 'ask' : 'spin');
  const [faces, setFaces] = useState<Track[]>([]);
  const [draw, setDraw] = useState<LuckyDraw | null>(null);
  const [problem, setProblem] = useState('');
  const skip = useRef<() => void>(() => undefined);
  const alive = useRef(true);

  async function summon() {
    pending.id ||= crypto.randomUUID();
    const pool = tracks.filter(track => track.thumb && track.access === 'play');
    setFaces(shuffle(pool.length > 5 ? pool : tracks.filter(track => track.thumb)).slice(0, 9));
    setProblem('');
    setPhase('spin');
    const shown = calm() ? Promise.resolve() : Promise.race([wait(SPIN_MS), new Promise<void>(resolve => { skip.current = resolve; })]);
    try {
      const result = await api.post<LuckyDraw>('/api/lucky', { operationId: pending.id });
      if (result.track.cover) new Image().src = result.track.cover;
      if (cost) void refreshSession();
      await shown;
      if (!alive.current) return;
      if (!calm()) { setPhase('gather'); await wait(400); }
      pending.id = '';
      setDraw(result);
      setPhase('answer');
    } catch (error) {
      // 伺服器明確拒絕（例如電池不夠）才算結束；其他情況可能已經扣款，要用同一個代碼重試
      if (error instanceof RequestError && error.status >= 400 && error.status < 500) pending.id = '';
      setProblem((error as Error).message);
      setPhase('ask');
    }
  }
  const again = () => mustAsk() ? setPhase('ask') : void summon();
  const leave = (then: () => void) => { onClose(); afterSheet(then); };

  useEffect(() => { alive.current = true; if (phase === 'spin') void summon(); return () => { alive.current = false; }; }, []);

  return (
    <dialog ref={dialog} aria-label="召喚繁星" className={`lucky ${phase === 'gather' ? 'lucky-gather' : ''}`} onCancel={event => { event.preventDefault(); onClose(); }}>
      <span className="lucky-sky" aria-hidden>{[['80%', '-6%', '0s'], ['105%', '18%', '.9s'], ['60%', '-10%', '1.7s']].map(([x, y, delay]) => <i key={x} className="lucky-meteor" style={{ '--x': x, '--y': y, '--wait': delay } as CSSProperties} />)}</span>
      {(phase === 'spin' || phase === 'gather') && <div role="status" className="lucky-space" onClick={() => skip.current()}>
        <span className="lucky-core" aria-hidden />
        <div className="lucky-orbit" aria-hidden>{faces.map((track, i) => <span key={track.id} className="lucky-face" style={{ '--a': `${i * 360 / faces.length}deg` } as CSSProperties}><Cover track={track} eager /></span>)}</div>
        <p className="absolute inset-x-0 bottom-[14%] text-center text-xl font-bold tracking-widest">繁星正在為你挑選…<span className="mt-2 block text-base font-medium tracking-normal text-white/70">點一下畫面可以略過</span></p>
      </div>}
      {phase === 'ask' && <Ask cost={cost} balance={session?.me?.batteries ?? 0} reward={session?.settings.luckyReward ?? 0} problem={problem} onSummon={() => void summon()} onEarn={() => leave(() => navigate(to.battery))} />}
      {phase === 'answer' && draw && <Answer draw={draw} again={cost > 0 ? `再召喚（${formatBatteries(cost)} 顆）` : '再召喚一次'} onAgain={again}
        onPlay={() => { onClose(); void play(draw.track); }} onDetail={() => leave(() => navigate(to.track(draw.track.id)))} />}
      <button type="button" aria-label="關閉" onClick={onClose} className="fixed right-3 top-[calc(env(safe-area-inset-top)+.75rem)] grid size-12 place-items-center rounded-full bg-white/15 backdrop-blur transition active:scale-90"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}

const Center = ({ children }: { children: ReactNode }) => <div className="relative mx-auto grid min-h-full max-w-md content-center justify-items-center gap-5 px-6 py-10 text-center">{children}</div>;

function Ask({ cost, balance, reward, problem, onSummon, onEarn }: { cost: number; balance: number; reward: number; problem: string; onSummon: () => void; onEarn: () => void }) {
  const [remember, setRemember] = useState(false);
  const enough = balance >= cost;
  return (
    <Center>
      <span className="relative grid size-32 place-items-center"><span className="lucky-core left-0! top-0! m-0! size-full!" aria-hidden /><Sparkles className="relative size-14 text-[#3a1230]" aria-hidden /></span>
      <h1 className="text-3xl font-extrabold tracking-wide">召喚繁星</h1>
      <p className="text-lg text-white/90">心裡想著一件事，<br />讓宇宙繁星用一場演講回應你。</p>
      {cost > 0 && <div className="w-full rounded-3xl border border-white/15 bg-white/10 p-4 text-lg">
        <p>這次會用 <b className="text-[#ffe08a]">{formatBatteries(cost)} 顆</b>電池，你有 {formatBatteries(balance)} 顆</p>
        {reward > 0 && <p className="mt-1 text-white/85">今天聽完那一場，再送你 {formatBatteries(reward)} 顆</p>}
      </div>}
      {problem && <p role="alert" className="rounded-2xl bg-[#ffd9d6] px-4 py-3 font-semibold text-[#7a1410]">{problem}</p>}
      {enough
        ? <Button size="lg" block icon={Sparkles} onClick={() => { if (remember) saved.set(SKIP_KEY, taiwanDay()); onSummon(); }}>{problem ? '再試一次' : '開始召喚'}</Button>
        : <Button size="lg" block icon={BatteryCharging} onClick={onEarn}>電池不夠，看看怎麼拿電池</Button>}
      {cost > 0 && enough && <label className="flex min-h-11 items-center gap-3 text-lg"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} className="size-6 accent-brand" />今天不用再問我</label>}
    </Center>
  );
}

function Answer({ draw: { track, bonus }, again, onAgain, onPlay, onDetail }: { draw: LuckyDraw; again: string; onAgain: () => void; onPlay: () => void; onDetail: () => void }) {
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
        <h1 ref={title} tabIndex={-1} className="text-2xl font-extrabold outline-none">{track.title}</h1>
        <p className="flex items-center justify-center gap-2 text-lg"><RankBadge rank={track.speakerRank} size={40} />{track.speakers.join('、')}{track.speakerRank && <span className="text-white/75">{track.speakerRank}</span>}</p>
        <p className="text-white/75">{minutesLabel(track.duration)}</p>
        {bonus > 0 && <p className="mt-1 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 font-semibold"><BatteryCharging className="size-5 text-[#ffe08a]" aria-hidden />今天聽完，再送你 {formatBatteries(bonus)} 顆電池</p>}
        <Button size="lg" block icon={Play} className="mt-3" onClick={onPlay}>現在就聽</Button>
        <div className="grid w-full grid-cols-2 gap-3">
          <Button variant="ghost" className="bg-white/15! px-3! text-white!" onClick={onDetail}>看詳細內容</Button>
          <Button variant="ghost" className="bg-white/15! px-3! text-white!" onClick={onAgain}>{again}</Button>
        </div>
      </div>
    </Center>
  );
}
