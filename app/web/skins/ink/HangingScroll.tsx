import { Check, EyeOff, Heart, LoaderCircle, MessageCircle, Pause, Play, Star } from 'lucide-react';
import { useMemo } from 'react';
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
import { appear } from '../kit/appear';

/** 立軸：每一場錄音是一幅掛軸。第一次看到時會從上面放下來，照片再被墨染出來。 */
export function HangingScroll({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const playing = status === 'playing', on = playing || status === 'loading';
  const lock = lockLabel(track);
  const progress = track.listen && !track.listen.completed ? track.listen.progress : 0;
  const hang = useMemo(() => appear(`track-${track.id}`, 'ink-in'), [track.id]);
  return (
    <article {...lazyPaint(track.id, 352)} className="ink-slot">
      <div ref={hang} className={cx('ink-hang', on && 'ink-now')}>
        <span className="ink-cord" aria-hidden />
        <div className="ink-mount">
          <div className="ink-photo">
            <span className="ink-print"><Cover track={track} eager={eager} />{lock && <span className="ink-lock"><lock.icon className="size-3.5 shrink-0" aria-hidden />{lock.text}</span>}</span>
            {playing && <span className="absolute left-3 top-3 bg-black/60 p-1.5 text-white"><PlayingBars className="h-5" /></span>}
            {!lock && <button type="button" aria-label={on ? `暫停：${track.title}` : `播放：${track.title}`} onClick={() => on ? toggle() : void play(track)} className="ink-dot">
              {on && !playing ? <LoaderCircle className="size-6 animate-spin" aria-hidden /> : playing ? <Pause className="size-5" fill="currentColor" aria-hidden /> : <Play className="size-5 translate-x-px" fill="currentColor" aria-hidden />}
            </button>}
          </div>
          {progress > 0 && <span aria-hidden className="ink-progress"><span style={{ width: `${progress}%` }} /></span>}
          <h3 className="ink-title"><Link href={to.track(track.id)} className="line-clamp-3 outline-none after:absolute after:inset-0">{track.title}</Link></h3>
          <p className="ink-by"><span>{track.speakers.join('、')}</span>{track.speakerRank && <small>{track.speakerRank}</small>}</p>
          <p className="mt-auto flex flex-wrap items-center gap-x-2 pt-0.5 text-[.9rem] text-muted">
            <span>{minutesLabel(track.duration)}</span>
            {track.isHidden && <span className="inline-flex items-center gap-1"><EyeOff className="size-3.5" aria-hidden />隱藏</span>}
            {track.listen?.completed && <span className="inline-flex items-center gap-1 text-good"><Check className="size-4" aria-hidden />聽完了</span>}
            {track.ratingCount > 0 && <span className="inline-flex items-center gap-0.5 tabular-nums"><Star className="size-4 text-star" fill="currentColor" aria-hidden />{track.rating.toFixed(1)}</span>}
          </p>
          <div className="ink-acts">
            <button type="button" aria-pressed={track.liked} aria-label={`按讚，目前 ${track.likes}`} onClick={() => void toggleLike(track)}><Heart className="size-5" fill={track.liked ? 'currentColor' : 'none'} aria-hidden />{track.likes}</button>
            <Link href={`${to.track(track.id)}#comments`} aria-label={`${track.comments} 則心得`}><MessageCircle className="size-5" aria-hidden />{track.comments}</Link>
          </div>
        </div>
        <span className="ink-weight" aria-hidden />
        {menu && <div className="ink-menu">{menu}</div>}
      </div>
    </article>
  );
}
