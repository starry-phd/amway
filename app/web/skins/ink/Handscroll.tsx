import { ChevronLeft, ChevronRight, LoaderCircle, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'wouter';
import { minutesLabel } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { play, player, toggle } from '../../player/engine';
import { Cover, cx, IconButton, PlayingBars } from '../../ui';
import { cue } from '../cue';
import { useFeatured } from '../kit/featured';
import type { SkinParts } from '../types';

/** 首頁最上面的手卷：左右拉開，兩邊的木軸會跟著轉。先放聽到一半的，再放最新的。 */
export function Handscroll({ tracks }: SkinParts['HomeLead']) {
  const { list, resume } = useFeatured(tracks);
  return list.length > 2 ? <Scroll key={list.map(({ id }) => id).join()} list={list} resume={resume} /> : null;
}

function Scroll({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const strip = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null);
  const [front, setFront] = useState(0);
  const now = useRef(0), chosen = useRef(0), drag = useRef<{ x: number; from: number; moved: boolean; speed: number; at: number } | null>(null), glide = useRef(0);
  // 捲到哪裡，下面就介紹哪一場。最後幾張到不了左邊，所以照比例算，每一張都輪得到
  const rolled = () => {
    const { scrollLeft, scrollWidth, clientWidth } = strip.current!, room = scrollWidth - clientWidth, part = room > 4 ? Math.max(0, Math.min(1, scrollLeft / room)) : 0;
    box.current!.style.setProperty('--roll', `${scrollLeft.toFixed(0)}px`);
    box.current!.style.setProperty('--part', part.toFixed(3));
    if (performance.now() < chosen.current) return;
    const next = Math.round(part * (list.length - 1));
    if (next !== now.current) { now.current = next; setFront(next); cue('tick', { level: next / list.length }); }
  };
  const pick = (index: number) => { chosen.current = performance.now() + 900; now.current = index; setFront(index); strip.current!.children[index]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); };
  const turn = (step: 1 | -1) => strip.current!.scrollBy({ left: step * strip.current!.clientWidth * .7, behavior: 'smooth' });
  useEffect(() => () => cancelAnimationFrame(glide.current), []);

  // 手機用手指滑就好；滑鼠可以按住拖，放開還會滑一段
  const down = (event: PointerEvent) => { cancelAnimationFrame(glide.current); if (event.pointerType === 'mouse' && !event.button) drag.current = { x: event.clientX, from: strip.current!.scrollLeft, moved: false, speed: 0, at: event.timeStamp }; };
  const move = (event: PointerEvent) => {
    const start = drag.current;
    if (!start || !event.buttons) return;
    const by = event.clientX - start.x;
    if (!start.moved && Math.abs(by) < 6) return;
    if (!start.moved) { start.moved = true; strip.current!.setPointerCapture(event.pointerId); }
    const left = start.from - by;
    start.speed = start.speed * .6 + (left - strip.current!.scrollLeft) / Math.max(6, event.timeStamp - start.at) * .4; start.at = event.timeStamp;
    strip.current!.scrollLeft = left;
  };
  const up = () => {
    let { speed, moved } = drag.current || { speed: 0, moved: false };
    if (!moved) return;
    const slide = () => { speed *= .94; if (!strip.current || Math.abs(speed) < .03) return; strip.current.scrollLeft += speed * 16; glide.current = requestAnimationFrame(slide); };
    slide();
  };

  return (
    <section aria-label="繼續收聽與最新錄音" className="mb-6">
      <div ref={box} className="ink-scroll">
        <div ref={strip} className="ink-strip" onScroll={rolled} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDragStart={event => event.preventDefault()}
          onClickCapture={event => { if (drag.current?.moved) { event.preventDefault(); event.stopPropagation(); } drag.current = null; }}>
          {list.map((track, i) => <Portrait key={track.id} track={track} label={resume.has(track.id) ? '繼續聽' : '新上架'} front={i === front} order={i} onPick={() => pick(i)} />)}
        </div>
        <span className="ink-rod" aria-hidden /><span className="ink-rod ink-rod-end" aria-hidden />
        <IconButton label="往左看" icon={ChevronLeft} className="ink-arrow left-7" onClick={() => turn(-1)} />
        <IconButton label="往右看" icon={ChevronRight} className="ink-arrow right-7" onClick={() => turn(1)} />
      </div>
      <Colophon track={list[front] || list[0]} resume={resume.has((list[front] || list[0]).id)} />
    </section>
  );
}

function Portrait({ track, label, front, order, onPick }: { track: Track; label: string; front: boolean; order: number; onPick: () => void }) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const on = status === 'playing' || status === 'loading';
  return (
    <button type="button" aria-label={`${on ? '暫停' : '播放'}：${track.title}`} aria-current={front || undefined} onClick={() => { onPick(); if (on) toggle(); else void play(track); }} className={cx('ink-portrait', on && 'ink-now')} style={{ '--i': order } as React.CSSProperties}>
      <span className="ink-face"><Cover track={track} eager />{on && <span className="ink-face-on">{status === 'playing' ? <PlayingBars className="h-10" /> : <LoaderCircle className="size-9 animate-spin" aria-hidden />}</span>}</span>
      <span className="ink-column"><b>{track.title}</b><span>{track.speakers.join('、')}</span></span>
      <span className="ink-stamp">{label}</span>
    </button>
  );
}

/** 卷下的題跋：這一場的標題、講師，和一個用圓相畫成的播放鍵，畫滿一圈就是聽完。 */
function Colophon({ track, resume }: { track: Track; resume: boolean }) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const position = player.use(state => state.track?.id === track.id ? Math.floor(state.position) : track.listen?.position || 0);
  const on = status === 'playing' || status === 'loading', left = Math.max(1, Math.round((track.duration - position) / 60));
  return (
    <div className="ink-colophon">
      <Link href={to.track(track.id)} key={track.id} className="ink-written min-w-0 flex-1">
        <b className="ink-mao line-clamp-2 text-[1.35rem] leading-snug">{track.title}</b>
        <span className="block truncate"><span className="text-brand-ink">{track.speakers.join('、')}</span><span className="text-muted">　{resume || on ? `還剩 ${left} 分鐘` : minutesLabel(track.duration)}</span></span>
      </Link>
      <button type="button" aria-label={on ? '暫停' : resume ? '從上次的地方繼續聽' : '播放'} onClick={() => on ? toggle() : void play(track)} className="ink-play" style={{ '--done': `${track.duration ? position / track.duration * 100 : 0}%` } as React.CSSProperties}>
        {status === 'loading' ? <LoaderCircle className="size-8 animate-spin" aria-hidden /> : on ? <Pause className="size-8" fill="currentColor" aria-hidden /> : <Play className="size-8 translate-x-0.5" fill="currentColor" aria-hidden />}
      </button>
    </div>
  );
}
