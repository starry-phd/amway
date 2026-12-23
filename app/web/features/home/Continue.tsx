import { Play } from 'lucide-react';
import { clock } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { play } from '../../player/engine';
import { Cover } from '../../ui';

const left = ({ duration, listen }: Track) => {
  const seconds = Math.max(0, duration - (listen?.position || 0));
  return seconds >= 60 ? `還剩 ${Math.round(seconds / 60)} 分鐘` : `還剩 ${clock(seconds)}`;
};

/** 聽到一半的錄音，點一下從上次的地方接著播。 */
export function Continue({ tracks }: { tracks: Track[] }) {
  const recent = tracks.filter(track => track.access === 'play' && track.listen && !track.listen.completed && track.listen.position > 10)
    .sort((a, b) => b.listen!.lastAt - a.listen!.lastAt).slice(0, 10);
  if (!recent.length) return null;
  return (
    <section aria-label="繼續收聽" className="mb-5">
      <h2 className="mb-2 text-xl font-bold">繼續收聽</h2>
      <div className="scroll-row -mx-4 snap-x snap-mandatory scroll-px-4 gap-3 px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6">
        {recent.map(track => (
          <button key={track.id} type="button" onClick={() => void play(track)} aria-label={`繼續播放：${track.title}，${left(track)}`} className={`card group flex w-[17.5rem] shrink-0 snap-start items-center gap-3 p-2.5 text-left transition hover:border-brand/60 active:scale-[.98] ${recent.length === 1 ? 'max-sm:w-full' : ''}`}>
            <span className="relative w-20 shrink-0 overflow-hidden rounded-xl">
              <Cover track={track} eager />
              <span className="absolute inset-0 grid place-items-center bg-black/25 text-white"><Play className="size-8 drop-shadow" fill="currentColor" aria-hidden /></span>
            </span>
            <span className="min-w-0 flex-1">
              <b className="line-clamp-2 leading-snug">{track.title}</b>
              <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(4, track.listen!.progress)}%` }} /></span>
              <span className="mt-1 block text-sm text-muted">{left(track)}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
