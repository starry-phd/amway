import { Bookmark, Check, EyeOff, Heart, LoaderCircle, MessageCircle, Pause, Play, Share2, Star } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Link } from 'wouter';
import { isHalfway } from '../../../shared/listening';
import { minutesLabel } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { shareTrack } from '../../features/share/share';
import { toggleFavorite, toggleLike } from '../../features/shared/actions';
import { lockLabel } from '../../features/shared/TrackCard';
import { play, player, toggle } from '../../player/engine';
import { cx } from '../../ui';

/** 一場錄音現在的狀態，和按下播放要做的事。卡片、首頁、唱片都用這一份。 */
export function usePlaying(track: Track) {
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle');
  const position = player.use(state => state.track?.id === track.id ? Math.floor(state.position) : track.listen?.position || 0);
  const playing = status === 'playing', on = playing || status === 'loading';
  return {
    playing, on, loading: status === 'loading', done: track.duration ? Math.min(1, position / track.duration) : 0,
    /** 聽到一半，或正在聽。 */ begun: on || isHalfway(track), /** 剩幾分鐘。 */ left: Math.max(1, Math.round((track.duration - position) / 60)),
    press: () => { if (on) toggle(); else void play(track); }
  };
}

/** 播放、暫停、讀取中的圖。 */
export const PlayIcon = ({ on, loading, size = 24 }: { on: boolean; loading?: boolean; size?: number }) => {
  const Icon = loading ? LoaderCircle : on ? Pause : Play;
  return <Icon width={size} height={size} className={cx(loading && 'animate-spin', !on && !loading && 'translate-x-[6%]')} fill={loading ? 'none' : 'currentColor'} aria-hidden />;
};

/** 清單卡片上的零件，位置和樣子由各款排。 */
export function useCard(track: Track) {
  // 卡片很多，只在狀態改變時重畫，不跟著秒數跑
  const status = player.use(state => state.track?.id === track.id ? state.status : 'idle'), playing = status === 'playing', on = playing || status === 'loading';
  return { playing, on, loading: status === 'loading', lock: lockLabel(track), progress: track.listen && !track.listen.completed ? track.listen.progress : 0 };
}
export const CardPlay = ({ track, card: { on, loading }, className, children }: { track: Track; card: ReturnType<typeof useCard>; className?: string; children?: ReactNode }) => (
  <button type="button" aria-label={`${on ? '暫停' : '播放'}：${track.title}`} onClick={() => on ? toggle() : void play(track)} className={cx('kc-play', className)}>{children}<span className="kc-play-icon"><PlayIcon on={on} loading={loading} size={22} /></span></button>
);
export const CardLock = ({ lock }: { lock: ReturnType<typeof lockLabel> }) => lock && <span className="kc-lock"><lock.icon className="size-3.5 shrink-0" aria-hidden />{lock.text}</span>;
export const CardTitle = ({ track, lines = 'line-clamp-2' }: { track: Track; lines?: string }) => <h3 className="kc-title"><Link href={to.track(track.id)} className={cx(lines, 'outline-none after:absolute after:inset-0')}>{track.title}</Link></h3>;
/** 講師的名字，點了到他那一頁。整張卡片都是連結，所以名字要疊在上面才點得到。 */
export const CardNames = ({ track, className }: { track: Track; className?: string }) => <span className={className}>{track.speakers.map((name, i) => <Fragment key={name}>{i > 0 && '、'}<Link href={to.speaker(name)} className="relative z-10 py-1.5 underline decoration-current/35 decoration-1 underline-offset-[5px]">{name}</Link></Fragment>)}</span>;
export const CardBy = ({ track }: { track: Track }) => <p className="kc-by"><CardNames track={track} />{track.speakerRank && <small>{track.speakerRank}</small>}</p>;
export const CardFacts = ({ track, children }: { track: Track; children?: ReactNode }) => (
  <p className="kc-facts">
    {children}<span>{minutesLabel(track.duration)}</span>
    {track.isHidden && <span className="inline-flex items-center gap-1"><EyeOff className="size-3.5" aria-hidden />隱藏</span>}
    {track.listen?.completed && <span className="inline-flex items-center gap-1 text-good"><Check className="size-4" aria-hidden />聽完了</span>}
    {track.ratingCount > 0 && <span className="inline-flex items-center gap-0.5 tabular-nums"><Star className="size-4 text-star" fill="currentColor" aria-hidden />{track.rating.toFixed(1)}</span>}
  </p>
);
/** 收藏和分享直接放在卡片上，一按就好（擁有者 2026-12-25 指定，不要再收進「⋮」）。 */
export const CardSave = ({ track, className = 'kc-save' }: { track: Track; className?: string }) => (
  <button type="button" aria-pressed={track.favorited} aria-label={`收藏：${track.title}`} title="收藏" onClick={() => void toggleFavorite(track)} className={className}><Bookmark className="size-[1.35rem]" fill={track.favorited ? 'currentColor' : 'none'} aria-hidden /></button>
);
/** 私密錄音只有上傳者能分享。 */
export const CardShare = ({ track, className }: { track: Track; className?: string }) => (!track.isVip || track.canEdit) && (
  <button type="button" aria-label={`分享：${track.title}`} title="分享" onClick={() => void shareTrack(track)} className={className}><Share2 className="size-5" aria-hidden /></button>
);
export const CardActs = ({ track, className = 'kc-acts' }: { track: Track; className?: string }) => (
  <div className={className}>
    <button type="button" aria-pressed={track.liked} aria-label={`按讚，目前 ${track.likes}`} onClick={() => void toggleLike(track)}><Heart className="size-5" fill={track.liked ? 'currentColor' : 'none'} aria-hidden />{track.likes}</button>
    <Link href={`${to.track(track.id)}#comments`} aria-label={`${track.comments} 則心得`}><MessageCircle className="size-5" aria-hidden />{track.comments}</Link>
    <CardShare track={track} />
  </div>
);
