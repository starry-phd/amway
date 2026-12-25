import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link } from 'wouter';
import { isHalfway } from '../../../shared/listening';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { lockLabel } from '../../features/shared/TrackCard';
import { player } from '../../player/engine';
import { Cover, cx, IconButton, PlayingBars } from '../../ui';
import { cue } from '../cue';
import { PlayIcon, pressName, pressTrack, usePlaying } from '../kit/card';
import type { SkinParts } from '../types';

/** 首頁最上面的手卷：左右拉開，兩邊的木軸會跟著轉。 */
export function Handscroll({ tracks: list }: SkinParts['HomeLead']) {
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
    <section aria-label="推薦錄音" className="mb-6">
      <div ref={box} className="ink-scroll">
        <div ref={strip} className="ink-strip" onScroll={rolled} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDragStart={event => event.preventDefault()}
          onClickCapture={event => { if (drag.current?.moved) { event.preventDefault(); event.stopPropagation(); } drag.current = null; }}>
          {list.map((track, i) => <Portrait key={track.id} track={track} label={lockLabel(track)?.text || (isHalfway(track) ? '繼續聽' : '推薦')} front={i === front} order={i} onPick={() => pick(i)} />)}
        </div>
        <span className="ink-rod" aria-hidden /><span className="ink-rod ink-rod-end" aria-hidden />
        <IconButton label="往左看" icon={ChevronLeft} className="ink-arrow left-7" onClick={() => turn(-1)} />
        <IconButton label="往右看" icon={ChevronRight} className="ink-arrow right-7" onClick={() => turn(1)} />
      </div>
      <Colophon track={list[front] || list[0]} />
    </section>
  );
}

function Portrait({ track, label, front, order, onPick }: { track: Track; label: string; front: boolean; order: number; onPick: () => void }) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const on = status === 'playing' || status === 'loading';
  return (
    <button type="button" aria-label={pressName(track, on)} aria-current={front || undefined} onClick={() => { onPick(); pressTrack(track, on); }} className={cx('ink-portrait', on && 'ink-now')} style={{ '--i': order } as React.CSSProperties}>
      <span className="ink-face"><Cover track={track} eager />{on && <span className="ink-face-on">{status === 'playing' ? <PlayingBars className="h-10" /> : <LoaderCircle className="size-9 animate-spin" aria-hidden />}</span>}</span>
      <span className="ink-column"><b>{track.title}</b><span>{track.speakers.join('、')}</span></span>
      <span className="ink-stamp">{label}</span>
    </button>
  );
}

/** 卷下的題跋：這一場的標題、講師，和一個用圓相畫成的播放鍵，畫滿一圈就是聽完。 */
function Colophon({ track }: { track: Track }) {
  const { on, loading, locked, note, name, done, press } = usePlaying(track);
  return (
    <div className="ink-colophon">
      <Link href={to.track(track.id)} key={track.id} className="ink-written min-w-0 flex-1">
        <b className="ink-mao line-clamp-2 text-[1.35rem] leading-snug">{track.title}</b>
        <span className="line-clamp-2"><span className="text-brand-ink">{track.speakers.join('、')}</span><span className="text-muted">　{note}</span></span>
      </Link>
      <button type="button" aria-label={name} onClick={press} className="ink-play" style={{ '--done': `${done * 100}%` } as React.CSSProperties}>
        <PlayIcon on={on} loading={loading} locked={locked} size={32} />
      </button>
    </div>
  );
}
