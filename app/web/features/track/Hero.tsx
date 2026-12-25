import { BookmarkCheck, BookmarkPlus, Check, EyeOff, Headphones, Heart, ImageDown, MessageCircle, Pencil, Share2, type LucideIcon } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { minutesLabel } from '../../../shared/time';
import type { TrackDetail } from '../../../shared/types';
import { to } from '../../core/links';
import { OFFLINE_HELP, useOffline } from '../../player/SaveOffline';
import { Artwork } from '../../player/Artwork';
import { Chip, cx, Stars, Tip } from '../../ui';
import { homeLink } from '../home/filters';
import { AskButton } from '../qa/AskParts';
import { rate, toggleFavorite, toggleLike } from '../shared/actions';
import { CardSheet } from '../share/card/CardSheet';
import { shareTrack } from '../share/share';
import { RankBadge } from '../speakers/RankBadge';
import type { Mode } from '../talk/Talk';
import { Listen } from './Listen';
import { Locked } from './Locked';

const ACTION = 'flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[min(.875rem,4.1vw)] font-semibold tabular-nums transition hover:bg-tint active:scale-95';
function Action({ icon: Icon, active, label, onClick, children }: { icon: LucideIcon; active?: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-label={label} aria-pressed={active} onClick={onClick} className={cx(ACTION, active && 'text-star')}><Icon className="size-6" fill={active ? 'currentColor' : 'none'} aria-hidden />{children}</button>;
}

/** 詳細頁的上半部：不管網站是淺色或深色，這一塊都是夜空（dark 讓裡面的元件用深色配色）。 */
export function Hero({ track, onTalk }: { track: TrackDetail; /** 到下面的留言板問 AI 或寫心得 */ onTalk: (mode: Mode) => void }) {
  const [card, setCard] = useState(false);
  const offline = useOffline(track);
  return (
    <section className="track-hero dark relative isolate overflow-clip rounded-[1.75rem] bg-[#101532] text-ink shadow-float">
      {track.thumb && <img src={track.thumb} alt="" className="absolute inset-0 -z-20 size-full scale-125 object-cover opacity-45 blur-3xl" />}
      <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-b from-[#101532]/55 to-[#101532]/95" />
      <div className="grid grid-cols-1 gap-6 p-5 sm:p-7 lg:grid-cols-[21rem_minmax(0,1fr)] lg:gap-10 lg:p-9">
        <div className="relative mx-auto w-60 max-w-full self-center sm:w-72 lg:w-full">
          <Artwork track={track} />
        </div>
        <div className="grid min-w-0 grid-cols-1 content-start gap-5">
          <div className="text-center lg:text-left">
            <div className="mb-2 flex flex-wrap justify-center gap-2 lg:justify-start">
              {track.categories.map(name => <Chip key={name} href={homeLink({ cat: name })}>{name}</Chip>)}
              {track.isHidden && <Chip icon={EyeOff} className="min-h-9!">隱藏</Chip>}
              {track.listen?.completed && <Chip icon={Check} className="min-h-9!">聽完了</Chip>}
            </div>
            <h2 className="text-[1.7rem] font-extrabold leading-snug sm:text-4xl">{track.title}</h2>
            <div className="track-by mt-2 flex items-center justify-center gap-3 lg:justify-start">
              <p className="text-lg font-semibold">
                <span className="track-names">{track.speakers.map((name, i) => <Fragment key={name}>{i > 0 && '、'}<Link href={to.speaker(name)} className="inline-flex min-h-11 items-center text-brand-ink underline decoration-white/30 underline-offset-[6px]">{name}</Link></Fragment>)}</span>
                {track.speakerRank && <span className="ml-2 font-medium text-muted">{track.speakerRank}</span>}
              </p>
              <RankBadge rank={track.speakerRank} size={52} zoom />
            </div>
            <p className="mt-1 flex flex-wrap items-center justify-center gap-x-4 text-muted lg:justify-start">
              <span>{minutesLabel(track.duration)}</span>
              {track.plays > 0 && <span className="inline-flex items-center gap-1.5"><Headphones className="size-4" aria-hidden />{track.plays.toLocaleString()} 次</span>}
            </p>
          </div>
          {track.access === 'play' ? <Listen track={track}><AskButton track={track} onClick={() => onTalk('ask')} /></Listen> : <><Locked track={track} /><AskButton track={track} onClick={() => onTalk('ask')} /></>}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-white/12 pt-4 lg:justify-start [&_.text-line]:text-white/45">
            {track.access === 'play' && <span className="font-semibold">{track.myRating ? '我的評分' : '給個評分'}</span>}
            <Stars value={track.rating} count={track.ratingCount} mine={track.myRating} size={28} onRate={track.access === 'play' ? score => void rate(track, score) : undefined} />
          </div>
          <div className="track-actions -mx-2 -mb-2 grid grid-cols-[repeat(auto-fit,minmax(min(3.75rem,15.5vw),1fr))]">
            <Action icon={Heart} active={track.liked} label={`喜歡，目前 ${track.likes}`} onClick={() => void toggleLike(track)}>{track.likes || '喜歡'}</Action>
            <Action icon={track.favorited ? BookmarkCheck : BookmarkPlus} label={track.favorited ? '取消收藏' : '收藏'} onClick={() => void toggleFavorite(track)}>{track.favorited ? '已收藏' : '收藏'}</Action>
            {offline && <span className="relative grid">
              <Action icon={offline.icon} label={offline.label} onClick={offline.run}><span className="whitespace-nowrap">{offline.text}</span></Action>
              <Tip about="離線播放" className="absolute! left-[calc(50%+.85rem)] top-1.5 ms-0!">{OFFLINE_HELP}</Tip>
            </span>}
            <Action icon={MessageCircle} label={`寫心得，目前 ${track.comments} 則`} onClick={() => onTalk('note')}>{track.comments || '心得'}</Action>
            {(!track.isVip || track.canEdit) && <Action icon={Share2} label="分享" onClick={() => void shareTrack(track)}>分享</Action>}
            <Action icon={ImageDown} label="做成圖卡" onClick={() => setCard(true)}>圖卡</Action>
            {track.canEdit && <Link href={to.editTrack(track.id)} className={ACTION}><Pencil className="size-6" aria-hidden />編輯</Link>}
          </div>
        </div>
      </div>
      {card && <CardSheet track={track} onClose={() => setCard(false)} />}
    </section>
  );
}
