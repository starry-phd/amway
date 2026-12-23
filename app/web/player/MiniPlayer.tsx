import { LoaderCircle, Pause, Play, RotateCcw, X } from 'lucide-react';
import { clock } from '../../shared/time';
import { Cover, IconButton } from '../ui';
import { expand, player, stop, toggle } from './engine';

export function MiniPlayer() {
  const { track, status, position, duration } = player.use(state => state);
  if (!track) return null;
  const Icon = status === 'error' ? RotateCcw : status === 'playing' ? Pause : Play;
  return (
    <aside aria-label="播放中" className="fixed inset-x-0 bottom-[var(--bar)] z-30 px-3 pb-2 lg:bottom-0 lg:pb-4">
      <div className="mx-auto flex max-w-2xl animate-rise items-center gap-3 overflow-hidden rounded-2xl border border-line bg-surface p-2 shadow-float relative">
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 origin-left bg-brand" style={{ transform: `scaleX(${duration ? position / duration : 0})` }} />
        <button type="button" onClick={() => expand(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`打開播放器：${track.title}`}>
          <Cover track={track} className="size-12! rounded-xl" />
          <span className="min-w-0"><b className="block truncate">{track.title}</b><span className="block truncate text-sm text-muted">{status === 'error' ? '播放失敗，點右邊重試' : `${clock(position)}／${clock(duration)}　${track.speakers.join('、')}`}</span></span>
        </button>
        <button type="button" onClick={toggle} aria-label={status === 'playing' ? '暫停' : '播放'} className="grid size-12 shrink-0 place-items-center rounded-full bg-brand text-white active:scale-90 transition">
          {status === 'loading' ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : <Icon className="size-6" fill={status === 'error' ? 'none' : 'currentColor'} aria-hidden />}
        </button>
        <IconButton label="關閉播放器" icon={X} onClick={stop} />
      </div>
    </aside>
  );
}
