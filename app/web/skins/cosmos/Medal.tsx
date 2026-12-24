import { lazy, useState } from 'react';
import { toast } from '../../ui/feedback';
import { badgeUrl } from '../../features/speakers/RankBadge';
import { plainRank } from '../../features/speakers/speakers';
import { cx } from '../../ui';
import { Safe } from '../Safe';
import type { SkinParts } from '../types';
import { gemStyle } from '../kit/gems';
import { canRender } from './three/support';

const MedalHall = lazy(() => import('./three/MedalHall'));

/** 獎章：像掛在空中的金屬牌，輕輕擺動、有厚度。zoom 的可以點開，拿在手上轉。 */
export function Medal({ rank, size = 48, className, zoom }: SkinParts['RankBadge']) {
  const [broken, setBroken] = useState(false);
  const [open, setOpen] = useState(false);
  const src = badgeUrl(rank);
  if (!src || broken) return null;
  const name = `${plainRank(rank)}獎章`;
  const box = { width: size, height: size, '--badge': `url("${src}")`, ...gemStyle(rank) } as React.CSSProperties;
  const inside = <span className="medal-swing"><img src={src} alt={zoom && canRender() ? '' : name} width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} />{size >= 48 && <span className="medal-shine" aria-hidden />}</span>;
  if (!zoom || !canRender()) return <span className={cx('medal', size >= 48 && 'medal-big', className)} style={box}>{inside}</span>;
  return (
    <>
      <button type="button" aria-label={`放大看${name}`} onClick={() => setOpen(true)} className={cx('medal medal-big medal-zoom', className)} style={box}>{inside}</button>
      {open && <Safe onFail={() => { setOpen(false); toast.error('獎章館沒有下載成功，請再試一次'); }}><MedalHall rank={plainRank(rank)} onClose={() => setOpen(false)} /></Safe>}
    </>
  );
}
