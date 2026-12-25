import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { minutesLabel } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { to } from '../../core/links';
import { lazyPaint } from '../../features/shared/lazyPaint';
import { TrackMenu } from '../../features/shared/TrackMenu';
import { play, player, toggle } from '../../player/engine';
import { Cover, cx, PlayingBars } from '../../ui';
import { cue } from '../cue';
import { appear } from '../kit/appear';
import { CardBy, CardFacts, CardLock, CardTitle, PlayIcon, useCard, usePlaying } from '../kit/card';
import { useFeatured } from '../kit/featured';
import { createStand } from '../kit/stand';
import { useSwipe } from '../kit/swipe';
import type { SkinParts } from '../types';

/** 首頁最上面：一次只看一場。照片完整不裁切，標題自己一整行，「播放」一定在第一眼的範圍裡；左右換下一場。 */
export function Lead({ tracks }: SkinParts['HomeLead']) {
  const { list, resume } = useFeatured(tracks);
  return list.length ? <Now key={list.map(({ id }) => id).join()} list={list} resume={resume} /> : null;
}
function Now({ list, resume }: { list: Track[]; resume: Set<string> }) {
  const [{ at, way }, setAt] = useState({ at: 0, way: 1 });
  const go = (step: 1 | -1) => { cue('select'); setAt({ at: (at + step + list.length) % list.length, way: step }); };
  const { swipe } = useSwipe({ onStep: go });
  const track = list[at], { on, loading, left, done, press } = usePlaying(track), resumed = resume.has(track.id);
  return (
    <section aria-label="繼續收聽與最新錄音" className={cx('si-lead', on && 'si-lead-on')} style={{ '--way': way } as React.CSSProperties}>
      <div className="si-lead-body" {...swipe}>
        <Link href={to.track(track.id)} key={track.id} className="si-lead-link">
          <span className="si-lead-photo"><Cover track={track} full eager />{list.length > 1 && <span className="si-lead-count" aria-label={`第 ${at + 1} 場，共 ${list.length} 場`}>{at + 1}／{list.length}</span>}</span>
          <span className="si-lead-side">
            <b className="si-lead-top">{on ? '正在播放' : resumed ? '接著聽' : '最新錄音'}</b>
            <span className="si-lead-by">{track.speakers.join('、')}</span>
            <span className="si-lead-time">{resumed || on ? `還剩 ${left} 分鐘` : minutesLabel(track.duration)}</span>
          </span>
          <b className="si-lead-title">{track.title}</b>
        </Link>
      </div>
      <span className="si-line" aria-hidden><i style={{ width: `${done * 100}%` }} /></span>
      <div className="si-lead-keys">
        {list.length > 1 && <button type="button" aria-label="上一場" onClick={() => go(-1)} className="si-key"><ChevronLeft className="size-7" strokeWidth={2.5} aria-hidden /></button>}
        <button type="button" onClick={press} aria-label={`${on ? '暫停' : '播放'}：${track.title}`} className="si-key si-key-play"><PlayIcon on={on} loading={loading} size={24} />{on ? '暫停' : resumed ? '接著聽' : '播放'}</button>
        {list.length > 1 && <button type="button" aria-label="下一場" onClick={() => go(1)} className="si-key"><ChevronRight className="size-7" strokeWidth={2.5} aria-hidden /></button>}
      </div>
    </section>
  );
}

/** 清單上的一場：照片、標題、講師、幾分鐘，和一顆寫著「播放」的按鈕。按讚和心得在點進去的那一頁。 */
export function Plain({ track, menu = <TrackMenu track={track} />, eager }: SkinParts['TrackCard']) {
  const card = useCard(track), { on, loading } = card, show = useMemo(() => appear(`track-${track.id}`, 'si-in'), [track.id]);
  return (
    <article {...lazyPaint(track.id, 180)} className="si-slot">
      <div ref={show} className={cx('kc-card si-row', on && 'si-row-on')}>
        <span className="si-row-photo"><Cover track={track} eager={eager} />{card.playing && <span className="si-row-bars"><PlayingBars className="h-6" /></span>}</span>
        <div className="si-row-text"><CardTitle track={track} /><CardBy track={track} /></div>
        <div className="si-row-foot">
          <CardFacts track={track} />
          {card.lock ? <CardLock lock={card.lock} /> : (
            <button type="button" aria-label={`${on ? '暫停' : '播放'}：${track.title}`} onClick={() => on ? toggle() : void play(track)} className="si-play"><PlayIcon on={on} loading={loading} size={18} />{on ? '暫停' : '播放'}</button>
          )}
        </div>
        {menu && <div className="kc-menu">{menu}</div>}
        {card.progress > 0 && <span className="si-line si-row-line" aria-hidden><i style={{ width: `${card.progress}%` }} /></span>}
      </div>
    </article>
  );
}

/** 錄音頁和播放器裡的照片：外框就是進度，聽了多少，線就沿著照片走到哪裡。 */
export function Framed({ track, place }: SkinParts['Artwork']) {
  const playing = player.use(state => state.track?.id === track.id && state.status === 'playing');
  const level = player.use(state => { const at = state.track?.id === track.id ? state.position : track.listen?.position || 0; return track.duration ? Math.min(100, Math.round(at / track.duration * 200) / 2) : 0; });
  return (
    <div className={cx('si-art', `si-art-${place}`, playing && 'si-art-on')}>
      <span className="si-art-photo"><Cover track={track} full eager /></span>
      <svg viewBox="0 0 100 100" aria-hidden><path d={AROUND} /><path d={AROUND} pathLength="100" strokeDasharray={`${level} 200`} opacity={level ? 1 : 0} /></svg>
    </div>
  );
}
/** 從正上方出發，順時針繞照片一圈。 */
const AROUND = 'M50 1.5H90.5A8 8 0 0 1 98.500 9.500V90.500A8 8 0 0 1 90.500 98.500H9.500A8 8 0 0 1 1.500 90.500V9.500A8 8 0 0 1 9.500 1.500Z';

/** 頒獎台：三塊素色的方塊，大大的 1、2、3。 */
export const Awards = createStand({ look: 'si-awards' });

/** 一筆畫成的皇冠。 */
export const Crown = () => (
  <svg viewBox="0 0 240 150" className="si-crown" aria-hidden>
    <path pathLength="1" d="M42 128H198L214 46 166 82 120 22 74 82 26 46Z" /><path pathLength="1" d="M42 146H198" />
    <circle cx="120" cy="104" r="8" />
  </svg>
);

/** 一顆電池，用高度表示有多少。用對數，十顆和一千顆都看得出差別。 */
export function Level({ amount }: SkinParts['BatteryArt']) {
  const level = amount > 0 ? Math.min(1, .14 + Math.log10(Math.max(1, amount)) * .28) : 0;
  return <span className="si-battery" aria-hidden style={{ '--level': level } as React.CSSProperties}><i /></span>;
}
