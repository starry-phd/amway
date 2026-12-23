import { LoaderCircle, Play } from 'lucide-react';
import { useState } from 'react';
import { clock } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { play, player, toggle } from '../../player/engine';
import { part } from '../../skins/runtime';
import { Cover, cx, PlayingBars, ScrollRow } from '../../ui';

const left = (seconds: number) => seconds >= 60 ? `還剩 ${Math.round(seconds / 60)} 分鐘` : `還剩 ${clock(Math.max(0, seconds))}`;

/** 正在播的那一張會跳動，進度跟著播放器走，再點一下就暫停。 */
function Item({ track, alone }: { track: Track; alone: boolean }) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const position = player.use(state => state.track?.id === track.id ? Math.floor(state.position) : track.listen!.position);
  const playing = status === 'playing', on = playing || status === 'loading';
  const rest = left(track.duration - position);
  return (
    <button type="button" onClick={() => on ? toggle() : void play(track)} aria-label={on ? `暫停：${track.title}` : `繼續播放：${track.title}，${rest}`}
      className={cx('card flex w-[17.5rem] shrink-0 snap-start items-center gap-3 p-2.5 text-left transition hover:border-brand/60 active:scale-[.98]', on && 'border-brand! ring-2 ring-brand/35', alone && 'max-sm:w-full')}>
      <span className="relative w-20 shrink-0 overflow-hidden rounded-xl">
        <Cover track={track} eager />
        <span className={cx('absolute inset-0 grid place-items-center text-white', on ? 'bg-black/50' : 'bg-black/25')}>
          {playing ? <PlayingBars className="h-8" /> : on ? <LoaderCircle className="size-8 animate-spin" aria-hidden /> : <Play className="size-8 drop-shadow" fill="currentColor" aria-hidden />}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <b className="line-clamp-2 leading-snug">{track.title}</b>
        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.max(4, position / track.duration * 100))}%` }} /></span>
        <span className="mt-1 block text-sm text-muted">{on && <b className="text-brand-ink">{playing ? '播放中' : '準備播放'}・</b>}{rest}</span>
      </span>
    </button>
  );
}

/** 聽到一半的錄音，最近聽的在前面。播放中會一直更新「最後收聽時間」；順序用第一次看到的時間排，正在播的那張才不會跳走。 */
export function useUnfinished(tracks: Track[]): Track[] {
  const [seen] = useState(() => new Map<string, number>());
  const recent = tracks.filter(track => track.access === 'play' && track.listen && !track.listen.completed && track.listen.position > 10);
  for (const { id, listen } of recent) if (!seen.has(id)) seen.set(id, listen!.lastAt);
  recent.sort((a, b) => seen.get(b.id)! - seen.get(a.id)!).splice(10);
  return recent;
}

/** 首頁最上面：聽到一半的錄音，點一下從上次的地方接著播。 */
export const Continue = part('HomeLead', function FlatContinue({ tracks }) {
  const recent = useUnfinished(tracks);
  if (!recent.length) return null;
  return (
    <section aria-label="繼續收聽" className="mb-4">
      <h2 className="mb-1 text-xl font-bold">繼續收聽</h2>
      <ScrollRow className="-mx-4 sm:-mx-6" row="gap-3 px-4 py-2 scroll-px-4 sm:px-6 sm:scroll-px-6 pointer-coarse:snap-x pointer-coarse:snap-mandatory">
        {recent.map(track => <Item key={track.id} track={track} alone={recent.length === 1} />)}
      </ScrollRow>
    </section>
  );
});
