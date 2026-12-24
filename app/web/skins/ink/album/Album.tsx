import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { navigate } from 'wouter/use-browser-location';
import { to } from '../../../core/links';
import { useTracks } from '../../../core/query';
import { useFullscreen } from '../../../features/lucky/summon';
import { afterSheet } from '../../../features/shared/urlState';
import { BADGES, badgeUrl } from '../../../features/speakers/RankBadge';
import { groupSpeakers, plainRank } from '../../../features/speakers/speakers';
import { cx } from '../../../ui';
import { gemStyle } from '../../kit/gems';
import { burst } from '../../kit/burst';
import { albumSounds } from '../sounds';
import './album.css';

/** 印譜：一頁一枚獎章，先是墨拓，再一點一點染上顏色。左右翻頁，下面那排直接翻到那一枚。 */
export default function Album({ rank, onClose }: { rank: string; onClose: () => void }) {
  const dialog = useFullscreen(onClose);
  const title = useRef<HTMLHeadingElement>(null), strip = useRef<HTMLDivElement>(null), art = useRef<HTMLDivElement>(null), drag = useRef<{ x: number; id: number } | null>(null);
  const [{ name, side }, setPage] = useState({ name: rank, side: 1 });
  const index = BADGES.indexOf(name);
  const show = (next: string) => { if (next === name) return; setPage({ name: next, side: BADGES.indexOf(next) >= index ? 1 : -1 }); albumSounds.turn(); };
  const go = (step: number) => { setPage({ name: BADGES[(index + step + BADGES.length) % BADGES.length], side: step }); albumSounds.turn(); };
  const { data: tracks = [] } = useTracks();
  const speakers = useMemo(() => groupSpeakers(tracks).filter(speaker => plainRank(speaker.rank) === name).sort((a, b) => b.tracks.length - a.tracks.length), [tracks, name]);

  useEffect(() => { albumSounds.open(); title.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    const timer = setTimeout(() => {
      albumSounds.stamp();
      const box = art.current?.getBoundingClientRect();
      if (box) burst({ x: box.left + box.width / 2, y: box.top + box.height / 2, kind: 'blot', count: 16, colors: ['#c9a14a', '#e6c97e', '#b5342a'], power: .9 });
    }, 950);
    return () => clearTimeout(timer);
  }, [name]);

  // 手指左右拖，頁面跟著斜一點，放開就翻過去
  const down = (event: PointerEvent) => { drag.current = { x: event.clientX, id: event.pointerId }; };
  const move = (event: PointerEvent) => { if (drag.current) art.current!.style.setProperty('--pull', `${Math.max(-120, Math.min(120, event.clientX - drag.current.x))}`); };
  const up = (event: PointerEvent) => { const by = drag.current ? event.clientX - drag.current.x : 0; drag.current = null; art.current!.style.removeProperty('--pull'); if (Math.abs(by) > 46) go(by < 0 ? 1 : -1); };

  return (
    <dialog ref={dialog} aria-label="獎章印譜" className="ink-album" style={gemStyle(name)} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => { if (event.key === 'ArrowLeft') go(-1); if (event.key === 'ArrowRight') go(1); }}>
      <div className="ink-album-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div ref={art} className="ink-album-pull">
          <div key={name} className="ink-album-page" style={{ '--side': side } as React.CSSProperties}>
            <span className="ink-album-halo" aria-hidden />
            <img src={badgeUrl(name)} alt="" className="ink-album-rubbing" draggable={false} />
            <img src={badgeUrl(name)} alt={`${name}獎章`} className="ink-album-color" draggable={false} />
          </div>
        </div>
        <h1 key={name} ref={title} tabIndex={-1} className="ink-album-name outline-none">{name}</h1>
        <span key={`${name}-seal`} className="ink-album-seal" aria-hidden>{`繁星\n印譜`}</span>
        <button type="button" aria-label="上一枚" className="ink-album-arrow left-2" onPointerDown={event => event.stopPropagation()} onClick={() => go(-1)}><ChevronLeft className="size-7" aria-hidden /></button>
        <button type="button" aria-label="下一枚" className="ink-album-arrow right-2" onPointerDown={event => event.stopPropagation()} onClick={() => go(1)}><ChevronRight className="size-7" aria-hidden /></button>
      </div>
      <div className="ink-album-text" aria-live="polite">
        {speakers.length
          ? <><p>有 {speakers.length} 位講師</p><p className="flex max-h-24 flex-wrap justify-center gap-2 overflow-y-auto">{speakers.slice(0, 8).map(speaker => <button key={speaker.name} type="button" onClick={() => { onClose(); afterSheet(() => navigate(to.speaker(speaker.name))); }} className="ink-album-person">{speaker.name}</button>)}</p></>
          : <p>還沒有這個獎銜的講師錄音</p>}
      </div>
      <div ref={strip} className="ink-album-strip">
        {BADGES.map(item => <button key={item} type="button" aria-label={item} aria-pressed={item === name} onClick={() => show(item)} className={cx('ink-album-pin', item === name && 'ink-album-on')}><img src={badgeUrl(item)} alt="" loading="lazy" decoding="async" /></button>)}
      </div>
      <button type="button" aria-label="關閉" onClick={onClose} className="ink-album-close"><X className="size-6" aria-hidden /></button>
    </dialog>
  );
}
