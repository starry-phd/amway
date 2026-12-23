import { Check, EyeOff, Heart, KeyRound, LoaderCircle, Lock, MessageCircle, Pause, Play, Star, BatteryCharging, LogIn } from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { Link } from 'wouter';
import type { Track } from '../../../shared/types';
import { minutesLabel } from '../../../shared/time';
import { formatBatteries } from '../../../shared/battery';
import { to } from '../../core/links';
import { play, player, toggle } from '../../player/engine';
import { Cover, cx, PlayingBars } from '../../ui';
import { toggleLike } from './actions';
import { TrackMenu } from './TrackMenu';

/** 為什麼還不能聽，一句話。能聽就是 null。 */
export function lockLabel(track: Track): { icon: typeof Lock; text: string } | null {
  switch (track.access) {
    case 'login': return { icon: LogIn, text: '登入後可聽' };
    case 'rank': return { icon: Lock, text: `${track.requiredRank}以上` };
    case 'battery': return { icon: BatteryCharging, text: `${formatBatteries(track.unlockCost)} 顆解鎖` };
    case 'vip': return { icon: KeyRound, text: '私密分享' };
    default: return null;
  }
}

/**
 * 捲到才排版，一百多張卡片切換條件時才不會卡住。
 * 量過的高度要記著，返回清單時才能捲回原來的位置。
 */
const heights = new Map<string, number>();
const measure = new ResizeObserver(entries => entries.forEach(({ target, contentRect }) => heights.set((target as HTMLElement).dataset.id!, contentRect.height)));
const watch = (card: HTMLElement | null) => { if (card) measure.observe(card); return () => { if (card) measure.unobserve(card); }; };

/** 清單上的一張錄音卡。整張可以點進詳細頁，圖上的按鈕直接播放。右上角預設是更多選單，傳 menu 可以換掉，傳 null 就不顯示。 */
export const TrackCard = memo(function TrackCard({ track, menu = <TrackMenu track={track} />, eager }: { track: Track; menu?: ReactNode; eager?: boolean }) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const playing = status === 'playing', on = playing || status === 'loading';
  const lock = lockLabel(track);
  const progress = track.listen && !track.listen.completed ? track.listen.progress : 0;
  return (
    <article ref={watch} data-id={track.id} style={{ contentVisibility: 'auto', containIntrinsicHeight: `auto ${heights.get(track.id) || 138}px` }} className={cx('card group relative flex gap-3.5 p-3 transition hover:border-brand/60 has-[a:focus-visible]:border-brand', on && 'border-brand! ring-2 ring-brand/35')}>
      <div className="relative w-28 shrink-0 self-start overflow-clip rounded-2xl sm:w-32">
        <Cover track={track} eager={eager} />
        {lock
          ? <span className="absolute inset-x-0 bottom-0 flex min-h-7 items-center justify-center gap-1 bg-[#10142a]/80 px-1 text-xs font-semibold text-white"><lock.icon className="size-3.5" aria-hidden />{lock.text}</span>
          : <button type="button" aria-label={on ? `暫停：${track.title}` : `播放：${track.title}`} onClick={() => on ? toggle() : void play(track)} className="absolute bottom-1.5 right-1.5 z-10 grid size-11 place-items-center rounded-full bg-brand text-white shadow-lg transition active:scale-90">
              {on && !playing ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : playing ? <Pause className="size-5" fill="currentColor" aria-hidden /> : <Play className="size-5 translate-x-px" fill="currentColor" aria-hidden />}
            </button>}
        {playing && <span className="absolute left-1.5 top-1.5 rounded-lg bg-black/60 p-1.5 text-white"><PlayingBars className="h-5" /></span>}
        {progress > 0 && <span aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 bg-black/35"><span className="block h-full bg-star" style={{ width: `${progress}%` }} /></span>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className={cx('text-lg font-bold leading-snug text-pretty', Boolean(menu) && 'pr-9')}><Link href={to.track(track.id)} className="after:absolute after:inset-0 after:rounded-[inherit] line-clamp-2 outline-none">{track.title}</Link></h3>
        <p className="flex flex-wrap items-baseline gap-x-1.5 font-medium text-brand-ink">{track.speakers.join('、')}{track.speakerRank && <span className="text-sm text-muted">{track.speakerRank}</span>}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted">
          <span>{[minutesLabel(track.duration), track.categories.join('、')].filter(Boolean).join('・')}</span>
          {track.isHidden && <span className="inline-flex items-center gap-1"><EyeOff className="size-3.5" aria-hidden />隱藏</span>}
          {track.listen?.completed && <span className="inline-flex items-center gap-1 text-good"><Check className="size-4" aria-hidden />聽完了</span>}
        </p>
        <div className="relative z-10 -mb-1.5 -ml-2 mt-auto flex items-center gap-1 pt-1 text-sm font-semibold text-muted tabular-nums">
          <button type="button" aria-pressed={track.liked} aria-label={`按讚，目前 ${track.likes}`} onClick={() => void toggleLike(track)} className={cx('inline-flex min-h-11 items-center gap-1 rounded-full px-2 transition active:scale-90', track.liked && 'text-brand-ink')}><Heart className="size-5" fill={track.liked ? 'currentColor' : 'none'} aria-hidden />{track.likes}</button>
          <Link href={`${to.track(track.id)}#comments`} aria-label={`${track.comments} 則心得`} className="inline-flex min-h-11 items-center gap-1 rounded-full px-2"><MessageCircle className="size-5" aria-hidden />{track.comments}</Link>
          {track.ratingCount > 0 && <span className="inline-flex items-center gap-1 px-2"><Star className="size-5 text-star" fill="currentColor" aria-hidden />{track.rating.toFixed(1)}</span>}
        </div>
      </div>
      {menu && <div className="absolute right-1 top-1 z-10">{menu}</div>}
    </article>
  );
});

export const TrackGrid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;
