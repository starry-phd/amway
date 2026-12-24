import { BookOpen, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { navigate } from 'wouter/use-browser-location';
import { to } from '../../core/links';
import { useTracks } from '../../core/query';
import { useFullscreen } from '../../features/lucky/summon';
import { afterSheet } from '../../features/shared/urlState';
import { BADGES, badgeUrl } from '../../features/speakers/RankBadge';
import { groupSpeakers, plainRank } from '../../features/speakers/speakers';
import { Button, cx } from '../../ui';
import type { SkinParts } from '../types';
import { burst, type BurstKind } from './burst';
import { gemOf, gemStyle } from './gems';
import { useSwipe } from './swipe';
import './hall.css';

type Look = {
  /** 樣式用的類別，和整間的名稱。 */ look: string; title: string;
  /** 獎章後面、前面的擺設（展示櫃、燈箱……）。 */ Back?: ComponentType; Front?: ComponentType;
  sounds: { open(): void; turn(): void; land(glow: number): void };
  /** 獎章放好那一刻噴出來的東西；不給就不噴。 */ pieces?: { kind: BurstKind; colors: string[] };
};

/** 獎章館：一次看一枚，左右滑換下一枚，底下整排可以直接跳。每一款給自己的擺設和聲音。 */
export function createHall({ look, title, Back, Front, sounds, pieces }: Look) {
  function Hall({ rank, onClose }: { rank: string; onClose: () => void }) {
    const dialog = useFullscreen(onClose), heading = useRef<HTMLHeadingElement>(null), strip = useRef<HTMLDivElement>(null), art = useRef<HTMLDivElement>(null);
    const [{ name, side }, setPage] = useState({ name: BADGES.includes(rank) ? rank : BADGES[0], side: 1 });
    const index = BADGES.indexOf(name);
    const show = (next: string, way = BADGES.indexOf(next) >= index ? 1 : -1) => { if (next !== name) { setPage({ name: next, side: way }); sounds.turn(); } };
    const go = (step: number) => show(BADGES[(index + step + BADGES.length) % BADGES.length], step);
    const { swipe } = useSwipe({ onStep: go });
    const { data: tracks = [] } = useTracks();
    const speakers = useMemo(() => groupSpeakers(tracks).filter(speaker => plainRank(speaker.rank) === name).sort((a, b) => b.tracks.length - a.tracks.length), [tracks, name]);
    useEffect(() => { sounds.open(); heading.current?.focus({ preventScroll: true }); }, []);
    useEffect(() => {
      strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      const timer = setTimeout(() => {
        const box = art.current?.getBoundingClientRect(), { glow, main, pair } = gemOf(name);
        sounds.land(glow);
        if (box && pieces) burst({ x: box.left + box.width / 2, y: box.top + box.height / 2, kind: pieces.kind, count: 12 + glow * 5, colors: [...pieces.colors, main, pair], power: .9 });
      }, 620);
      return () => clearTimeout(timer);
    }, [name]);
    return (
      <dialog ref={dialog} aria-label={title} className={cx('hall', look)} style={gemStyle(name)} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => { if (event.key === 'ArrowLeft') go(-1); if (event.key === 'ArrowRight') go(1); }}>
        <div className="hall-stage" {...swipe}>
          {Back && <Back />}
          <div ref={art} className="hall-pull"><div key={name} className="hall-medal" style={{ '--side': side } as React.CSSProperties}><span className="hall-halo" aria-hidden /><img src={badgeUrl(name)} alt={`${name}獎章`} draggable={false} /></div></div>
          {Front && <Front />}
          <button type="button" aria-label="上一枚" className="hall-arrow left-3" onPointerDown={event => event.stopPropagation()} onClick={() => go(-1)}><ChevronLeft className="size-7" aria-hidden /></button>
          <button type="button" aria-label="下一枚" className="hall-arrow right-3" onPointerDown={event => event.stopPropagation()} onClick={() => go(1)}><ChevronRight className="size-7" aria-hidden /></button>
        </div>
        <h1 key={name} ref={heading} tabIndex={-1} className="hall-name">{name}</h1>
        <div className="hall-text" aria-live="polite">
          {speakers.length
            ? <><p>有 {speakers.length} 位講師</p><p className="hall-people">{speakers.slice(0, 8).map(speaker => <button key={speaker.name} type="button" onClick={() => { onClose(); afterSheet(() => navigate(to.speaker(speaker.name))); }} className="hall-person">{speaker.name}</button>)}</p></>
            : <p>還沒有這個獎銜的講師錄音</p>}
        </div>
        <div ref={strip} className="hall-strip">{BADGES.map(item => <button key={item} type="button" aria-label={item} aria-pressed={item === name} onClick={() => show(item)} className="hall-pin"><img src={badgeUrl(item)} alt="" loading="lazy" decoding="async" /></button>)}</div>
        <button type="button" aria-label="關閉" onClick={onClose} className="hall-close"><X className="size-6" aria-hidden /></button>
      </dialog>
    );
  }

  /** 獎章小圖。zoom 的可以點開，進獎章館看大張。 */
  function Badge({ rank, size = 48, className, zoom }: SkinParts['RankBadge']) {
    const [broken, setBroken] = useState(false), [open, setOpen] = useState(false), src = badgeUrl(rank);
    if (!src || broken) return null;
    const name = plainRank(rank), box = { width: size, height: size, ...gemStyle(rank) }, big = size >= 48 && 'hall-badge-big';
    const inside = <img src={src} alt={zoom ? '' : `${name}獎章`} width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} />;
    if (!zoom) return <span className={cx('hall-badge', big, className)} style={box}>{inside}</span>;
    return <><button type="button" aria-label={`放大看${name}獎章`} onClick={() => setOpen(true)} className={cx('hall-badge hall-badge-big', className)} style={box}>{inside}</button>{open && <Hall rank={name} onClose={() => setOpen(false)} />}</>;
  }

  /** 皇冠大使頁最上面：一頂皇冠，下面可以進獎章館。 */
  const crownPage = (Crown: ComponentType, label: ReactNode) => function CrownArt() {
    const [open, setOpen] = useState(false);
    return <><Crown /><Button variant="outline" icon={BookOpen} className="order-last mt-3" onClick={() => setOpen(true)}>{label}</Button>{open && <Hall rank="創辦人皇冠大使" onClose={() => setOpen(false)} />}</>;
  };
  return { Hall, Badge, crownPage };
}
