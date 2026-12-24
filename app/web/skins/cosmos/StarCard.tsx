import { Check, EyeOff, Heart, LoaderCircle, MessageCircle, Pause, Play, Star } from 'lucide-react';
import { Link } from 'wouter';
import { minutesLabel } from '../../../shared/time';
import { to } from '../../core/links';
import { toggleLike } from '../../features/shared/actions';
import { lazyPaint } from '../../features/shared/lazyPaint';
import { lockLabel } from '../../features/shared/TrackCard';
import { TrackMenu } from '../../features/shared/TrackMenu';
import { play, player, toggle } from '../../player/engine';
import { Cover, cx, PlayingBars } from '../../ui';
import type { SkinParts } from '../types';
import { gemStyle } from '../kit/gems';

/** 星卡：每一場錄音都是一張有厚度的收藏卡，邊框是講師獎銜的寶石色，傾斜時會反光。 */
export function StarCard({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const playing = status === 'playing', on = playing || status === 'loading';
  const lock = lockLabel(track);
  const progress = track.listen && !track.listen.completed ? track.listen.progress : 0;
  const paint = lazyPaint(track.id, 326);
  return (
    <article {...paint} style={{ ...paint.style, ...gemStyle(track.speakerRank) }} className="star-slot">
      <div className={cx('star-card tilt', on && 'star-on')}>
        <div className="star-photo">
          <Cover track={track} eager={eager} />
          <span className="star-foil" aria-hidden />
          {playing && <span className="absolute left-2 top-2 rounded-lg bg-black/60 p-1.5 text-white"><PlayingBars className="h-5" /></span>}
          {lock
            ? <span className="star-lock"><lock.icon className="size-3.5 shrink-0" aria-hidden />{lock.text}</span>
            : <button type="button" aria-label={on ? `暫停：${track.title}` : `播放：${track.title}`} onClick={() => on ? toggle() : void play(track)} className="star-play">
                {on && !playing ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : playing ? <Pause className="size-5" fill="currentColor" aria-hidden /> : <Play className="size-5 translate-x-px" fill="currentColor" aria-hidden />}
              </button>}
          {progress > 0 && <span aria-hidden className="star-progress"><span style={{ width: `${progress}%` }} /></span>}
        </div>
        <p className="star-plate"><span className="truncate">{track.speakers.join('、')}</span>{track.speakerRank && <small className="truncate">{track.speakerRank}</small>}</p>
        <h3 className="star-title"><Link href={to.track(track.id)} className="line-clamp-3 outline-none after:absolute after:inset-0 after:rounded-[inherit]">{track.title}</Link></h3>
        <p className="mt-auto flex flex-wrap items-center gap-x-2 pt-1 text-sm text-muted">
          <span>{minutesLabel(track.duration)}</span>
          {track.isHidden && <span className="inline-flex items-center gap-1"><EyeOff className="size-3.5" aria-hidden />隱藏</span>}
          {track.listen?.completed && <span className="inline-flex items-center gap-1 text-good"><Check className="size-4" aria-hidden />聽完了</span>}
          {track.ratingCount > 0 && <span className="inline-flex items-center gap-0.5 font-semibold tabular-nums"><Star className="size-4 text-star" fill="currentColor" aria-hidden />{track.rating.toFixed(1)}</span>}
        </p>
        <div className="star-actions">
          <button type="button" aria-pressed={track.liked} aria-label={`按讚，目前 ${track.likes}`} onClick={() => void toggleLike(track)}><Heart className="size-5" fill={track.liked ? 'currentColor' : 'none'} aria-hidden />{track.likes}</button>
          <Link href={`${to.track(track.id)}#comments`} aria-label={`${track.comments} 則心得`}><MessageCircle className="size-5" aria-hidden />{track.comments}</Link>
        </div>
        {menu && <div className="star-menu">{menu}</div>}
      </div>
    </article>
  );
}
