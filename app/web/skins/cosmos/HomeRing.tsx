import { ChevronLeft, ChevronRight, LoaderCircle, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Link } from 'wouter';
import { minutesLabel } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { useUnfinished } from '../../features/home/Continue';
import { play, player, toggle } from '../../player/engine';
import { Cover, IconButton, PlayingBars } from '../../ui';
import { cue } from '../cue';
import { calm, lively } from '../kit/prefs';
import type { SkinParts } from '../types';
import { gemStyle } from './gems';

const SIZE = 9;
/** 太少張圍不成一圈，就當成有六格，左右到底會停。 */
const LEAST = 6;

/** 首頁最上面的星環：先放聽到一半的，再放最新的。手指一撥就轉，會慢慢停在一張上面。 */
export function HomeRing({ tracks }: SkinParts['HomeLead']) {
  const unfinished = useUnfinished(tracks);
  // 名單在這次停留期間固定：開始播一場時，整圈才不會重排。錄音變多或變少（例如登入後）才重選
  const kept = useRef<{ ids: string[]; total: number }>({ ids: [], total: -1 });
  const byId = useMemo(() => new Map(tracks.map(track => [track.id, track])), [tracks]);
  if (kept.current.total !== tracks.length) {
    const first = unfinished.slice(0, 5).map(({ id }) => id);
    const fresh = tracks.filter(track => track.access === 'play' && track.thumb && !first.includes(track.id) && !track.listen?.completed).map(({ id }) => id);
    kept.current = { ids: [...first, ...fresh.slice(0, SIZE - first.length)], total: tracks.length };
  }
  const list = kept.current.ids.flatMap(id => byId.get(id) || []);
  return list.length > 2 ? <Ring key={list.map(({ id }) => id).join()} list={list} resume={new Set(unfinished.map(({ id }) => id))} /> : null;
}

function Ring({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const slots = Math.max(LEAST, list.length), gap = 360 / slots, endless = list.length >= LEAST;
  const stage = useRef<HTMLDivElement>(null), ring = useRef<HTMLDivElement>(null);
  const [front, setFront] = useState(0);
  const motion = useRef({ angle: 0, goal: 0, speed: 0, frame: 0, last: 0, front: 0, drag: null as null | { x: number; y: number; from: number; at: number; moved: boolean; id: number } });
  const wrap = (index: number) => ((index % slots) + slots) % slots;
  const limit = (goal: number) => endless ? goal : Math.max(-(list.length - 1) * gap, Math.min(0, goal));

  const paint = () => {
    const state = motion.current;
    if (!ring.current) return;
    ring.current.style.setProperty('--turn', `${state.angle.toFixed(2)}deg`);
    const cards = ring.current.children;
    for (let i = 0; i < cards.length; i += 1) {
      const away = Math.abs(((i * gap + state.angle) % 360 + 540) % 360 - 180);
      (cards[i] as HTMLElement).style.setProperty('--away', (away / 180).toFixed(3));
    }
    const now = wrap(Math.round(-state.angle / gap));
    if (now !== state.front && now < list.length) { state.front = now; setFront(now); if (state.drag || Math.abs(state.speed) > .02) cue('tick', { level: .3 }); }
  };
  const run = () => { const state = motion.current; if (!state.frame) { state.last = performance.now(); state.frame = requestAnimationFrame(step); } };
  const step = (now: number) => {
    const state = motion.current, time = Math.min(40, now - state.last);
    state.last = now; state.frame = 0;
    if (state.drag?.moved) { paint(); return; }
    // 先滑行，慢下來之後被最近的一張吸住
    if (Math.abs(state.speed) > .06) { state.angle = limit(state.angle + state.speed * time); state.speed *= .955 ** (time / 16.7); state.goal = limit(Math.round(state.angle / gap) * gap); if (!endless && state.angle === state.goal) state.speed = 0; }
    else { state.speed = 0; state.angle += (state.goal - state.angle) * (1 - .86 ** (time / 16.7)); }
    if (!state.speed && Math.abs(state.goal - state.angle) < .05) { state.angle = state.goal; paint(); return; }
    paint(); run();
  };
  const go = (index: number) => {
    const state = motion.current;
    let goal = -index * gap;
    if (endless) goal += Math.round((state.angle - goal) / 360) * 360; // 走比較近的那一邊
    Object.assign(state, { goal: limit(goal), speed: 0 });
    if (calm()) { state.angle = state.goal; paint(); } else run();
  };
  const turn = (by: 1 | -1) => { cue('tick', { level: .5 }); const state = motion.current; state.goal = limit(Math.round(state.goal / gap) * gap - by * gap); state.speed = 0; run(); };

  useEffect(() => {
    const state = motion.current;
    if (lively()) { state.angle = 200; go(0); } else paint(); // 進場時整圈轉進來
    return () => { cancelAnimationFrame(state.frame); state.frame = 0; };
  }, []);

  const down = (event: PointerEvent) => { if (event.button) return; const state = motion.current; state.drag = { x: event.clientX, y: event.clientY, from: state.angle, at: performance.now(), moved: false, id: event.pointerId }; state.speed = 0; };
  const move = (event: PointerEvent) => {
    const state = motion.current, drag = state.drag;
    if (!drag) return;
    const x = event.clientX - drag.x;
    if (!drag.moved) { if (Math.abs(x) < 7) return; drag.moved = true; stage.current!.setPointerCapture(drag.id); }
    const scale = 150 / stage.current!.clientWidth, next = limit(drag.from + x * scale), now = performance.now();
    state.speed = state.speed * .6 + (next - state.angle) / Math.max(1, now - drag.at) * .4;
    drag.at = now; state.angle = next; run();
  };
  const up = () => {
    const state = motion.current, drag = state.drag;
    if (drag?.moved) { if (performance.now() - drag.at > 90) state.speed = 0; state.speed = Math.max(-.9, Math.min(.9, state.speed)); state.goal = limit(Math.round(state.angle / gap) * gap); }
    setTimeout(() => { state.drag = null; if (drag) run(); });
  };
  const key = (event: KeyboardEvent) => { if (event.key === 'ArrowLeft') turn(-1); if (event.key === 'ArrowRight') turn(1); };

  return (
    <section aria-label="繼續收聽與最新錄音" className="star-ring mb-5" onKeyDown={key}>
      <div ref={stage} className="ring-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDragStart={event => event.preventDefault()}
        onClickCapture={event => { if (motion.current.drag?.moved) { event.preventDefault(); event.stopPropagation(); } }}>
        <span className="ring-floor" aria-hidden />
        <div ref={ring} className="ring" style={{ '--slots': slots } as React.CSSProperties}>
          {list.map((track, i) => <RingCard key={track.id} track={track} index={i} gap={gap} front={i === front} label={resume.has(track.id) ? '繼續聽' : '新上架'} onTurn={() => go(i)} />)}
        </div>
        <IconButton label="上一張" icon={ChevronLeft} className="ring-arrow left-1" onClick={() => turn(-1)} />
        <IconButton label="下一張" icon={ChevronRight} className="ring-arrow right-1" onClick={() => turn(1)} />
      </div>
      <Caption track={list[front]} resume={resume.has(list[front].id)} />
    </section>
  );
}

function RingCard({ track, index, gap, front, label, onTurn }: { track: Track; index: number; gap: number; front: boolean; label: string; onTurn: () => void }) {
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  const on = player.use(state => state.track?.id === track.id && ['playing', 'loading'].includes(state.status));
  return (
    <button type="button" tabIndex={front ? 0 : -1} aria-label={front ? `${on ? '暫停' : '播放'}：${track.title}` : `轉到：${track.title}`} onClick={() => !front ? onTurn() : on ? toggle() : void play(track)}
      className="ring-card" style={{ '--at': `${index * gap}deg`, ...gemStyle(track.speakerRank) } as React.CSSProperties}>
      <Cover track={track} full={front} eager />
      <span className="ring-label">{label}</span>
      {playing && <span className="ring-bars"><PlayingBars className="h-12" /></span>}
    </button>
  );
}

function Caption({ track, resume }: { track: Track; resume: boolean }) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const position = player.use(state => state.track?.id === track.id ? Math.floor(state.position) : track.listen?.position || 0);
  const on = status === 'playing' || status === 'loading', left = Math.max(1, Math.round((track.duration - position) / 60));
  return (
    <div className="ring-caption">
      <Link href={to.track(track.id)} key={track.id} className="min-w-0 flex-1 animate-rise">
        <b className="line-clamp-2 text-lg leading-snug">{track.title}</b>
        <span className="block truncate text-[.95rem] text-muted"><span className="font-semibold text-brand-ink">{track.speakers.join('、')}</span>　{resume || on ? `還剩 ${left} 分鐘` : minutesLabel(track.duration)}</span>
      </Link>
      <button type="button" aria-label={on ? '暫停' : resume ? '從上次的地方繼續聽' : '播放'} onClick={() => on ? toggle() : void play(track)} className="orb-play" style={{ '--done': `${track.duration ? position / track.duration * 100 : 0}%` } as React.CSSProperties}>
        {status === 'loading' ? <LoaderCircle className="size-7 animate-spin" aria-hidden /> : on ? <Pause className="size-7" fill="currentColor" aria-hidden /> : <Play className="size-7 translate-x-0.5" fill="currentColor" aria-hidden />}
      </button>
    </div>
  );
}
