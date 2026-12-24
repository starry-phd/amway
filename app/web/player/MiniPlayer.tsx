import { ChevronUp, LoaderCircle, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { resumePoint } from '../../shared/listening';
import { clock, DAY } from '../../shared/time';
import { useMe, useTracks } from '../core/query';
import { skin } from '../skins/runtime';
import { Cover, cx, IconButton } from '../ui';
import { expand, offer, player, skip, stop, toggle } from './engine';
import { useTuck } from './tuck';
import './mini.css';

/** 打開網站時，把最近聽到一半的那場放進播放器。每次打開（或換人登入）只放一次，關掉就不再跳出來。 */
let offeredTo: string | null = null;
function useContinue() {
  const { data: tracks } = useTracks();
  const me = useMe()?.id || 'guest';
  useEffect(() => {
    if (!tracks || offeredTo === me) return;
    offeredTo = me;
    const [last] = tracks.filter(track => track.access === 'play' && track.listen && !track.listen.completed && resumePoint(track) && track.listen.lastAt > Date.now() - 60 * DAY).sort((a, b) => b.listen!.lastAt - a.listen!.lastAt);
    if (last) offer(last);
  }, [tracks, me]);
}

/** 底部選單有多高、按鈕那一排在哪裡：每一款介面都不一樣，直接量。 */
function useDock(on: boolean) {
  const [dock, setDock] = useState({ '--dock': 'var(--bar)', '--dock-x': '0px' });
  const { id } = skin.use(state => state);
  useLayoutEffect(() => {
    const nav = document.querySelector<HTMLElement>('nav[aria-label=底部選單]'), row = nav?.querySelector<HTMLElement>(':scope > div');
    if (!on || !nav || !row) return;
    const measure = () => setDock({ '--dock': `${nav.offsetHeight + parseFloat(getComputedStyle(nav).bottom)}px`, '--dock-x': `${row.getBoundingClientRect().left}px` });
    const watch = new ResizeObserver(measure);
    watch.observe(nav);
    measure();
    return () => watch.disconnect();
  }, [on, id]);
  return dock as CSSProperties;
}

/**
 * 畫面下方的播放列。往下看內容時自動躲到底部選單後面，只留進度線和右下角的小標籤
 * （講師照片、暫停）；往回捲、回到頂端或點照片就回來（擁有者 2026-12-24 指定）。
 */
export function MiniPlayer() {
  useContinue();
  const { track, status, position, duration, error } = player.use(state => state);
  const bar = useRef<HTMLDivElement>(null);
  const [away, open] = useTuck(track?.id, () => Boolean(bar.current?.querySelector(':focus-visible')));
  const dock = useDock(Boolean(track));
  if (!track) return null;
  const busy = status === 'loading', tucked = away && status !== 'error'; // 出錯時要看得到原因
  const Icon = status === 'error' ? RotateCcw : status === 'playing' ? Pause : Play;
  const line = error || (status === 'idle' ? `上次聽到 ${clock(position)}，接著聽` : `${clock(position)}／${clock(duration)}　${track.speakers.join('、')}`);
  const done = { transform: `scaleX(${duration ? position / duration : 0})` };
  const orb = (size: string, icon: string) => (
    <button type="button" onClick={toggle} aria-label={busy || status === 'playing' ? '暫停' : '播放'} className={cx('play-orb grid shrink-0 place-items-center rounded-full bg-brand text-white transition active:scale-90', size)}>
      {busy ? <LoaderCircle className={cx('animate-spin', icon)} aria-hidden /> : <Icon className={icon} fill={status === 'error' ? 'none' : 'currentColor'} aria-hidden />}
    </button>
  );
  return (
    <aside aria-label={status === 'idle' ? '繼續收聽' : '播放中'} style={dock} className="mini pointer-events-none fixed inset-x-0 bottom-0 z-30">
      <div inert={tucked} className={cx('mini-full px-3', tucked && 'mini-away')}>
        <div ref={bar} className="mini-player pointer-events-auto relative mx-auto flex max-w-2xl animate-rise items-center gap-3 overflow-hidden rounded-2xl border border-line bg-surface p-2 shadow-float">
          <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 origin-left bg-brand" style={done} />
          <button type="button" onClick={() => expand(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`打開播放器：${track.title}`}>
            <Cover track={track} className="size-12! rounded-xl" />
            <span className="min-w-0"><b className="block truncate">{track.title}</b><span className="block truncate text-sm text-muted tabular-nums">{line}</span></span>
          </button>
          <span className="hidden sm:flex"><IconButton label="倒退 10 秒" icon={RotateCcw} onClick={() => skip(-10)} /><IconButton label="前進 10 秒" icon={RotateCw} onClick={() => skip(10)} /></span>
          {orb('size-12', 'size-6')}
          <IconButton label="關閉播放器" icon={X} onClick={stop} />
        </div>
      </div>
      <div inert={!tucked} className={cx('mini-small', !tucked && 'mini-away')}>
        <span aria-hidden className="mini-line"><i style={done} /></span>
        <div className="mini-tag pointer-events-auto">
          <button type="button" onClick={() => { open(); bar.current?.querySelector('button')?.focus({ preventScroll: true }); }} aria-label={`放回播放列：${track.title}`} className="mini-face">
            <Cover track={track} eager />
            <span className="mini-time" aria-hidden><span>{clock(position)}</span><ChevronUp /></span>
          </button>
          {orb('size-11', 'size-[1.4rem]')}
        </div>
      </div>
    </aside>
  );
}
