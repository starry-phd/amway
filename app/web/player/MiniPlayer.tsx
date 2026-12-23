import { LoaderCircle, Pause, Play, RotateCcw, RotateCw, X } from 'lucide-react';
import { useEffect } from 'react';
import { resumePoint } from '../../shared/listening';
import { clock, DAY } from '../../shared/time';
import { useMe, useTracks } from '../core/query';
import { Cover, IconButton } from '../ui';
import { expand, offer, player, skip, stop, toggle } from './engine';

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

export function MiniPlayer() {
  useContinue();
  const { track, status, position, duration, error } = player.use(state => state);
  if (!track) return null;
  const busy = status === 'loading';
  const Icon = status === 'error' ? RotateCcw : status === 'playing' ? Pause : Play;
  const line = error || (status === 'idle' ? `上次聽到 ${clock(position)}，接著聽` : `${clock(position)}／${clock(duration)}　${track.speakers.join('、')}`);
  return (
    <aside aria-label={status === 'idle' ? '繼續收聽' : '播放中'} className="fixed inset-x-0 bottom-[var(--bar)] z-30 px-3 pb-5 lg:bottom-0 lg:pb-4">
      <div className="mini-player relative mx-auto flex max-w-2xl animate-rise items-center gap-3 overflow-hidden rounded-2xl border border-line bg-surface p-2 shadow-float">
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 origin-left bg-brand" style={{ transform: `scaleX(${duration ? position / duration : 0})` }} />
        <button type="button" onClick={() => expand(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`打開播放器：${track.title}`}>
          <Cover track={track} className="size-12! rounded-xl" />
          <span className="min-w-0"><b className="block truncate">{track.title}</b><span className="block truncate text-sm text-muted tabular-nums">{line}</span></span>
        </button>
        <span className="hidden sm:flex"><IconButton label="倒退 10 秒" icon={RotateCcw} onClick={() => skip(-10)} /><IconButton label="前進 10 秒" icon={RotateCw} onClick={() => skip(10)} /></span>
        <button type="button" onClick={toggle} aria-label={busy || status === 'playing' ? '暫停' : '播放'} className="play-orb grid size-12 shrink-0 place-items-center rounded-full bg-brand text-white transition active:scale-90">
          {busy ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : <Icon className="size-6" fill={status === 'error' ? 'none' : 'currentColor'} aria-hidden />}
        </button>
        <IconButton label="關閉播放器" icon={X} onClick={stop} />
      </div>
    </aside>
  );
}
