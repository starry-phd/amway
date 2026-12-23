import { lazy, useState } from 'react';
import { badgeUrl } from '../../features/speakers/RankBadge';
import { plainRank } from '../../features/speakers/speakers';
import { cx } from '../../ui';
import { toast } from '../../ui/feedback';
import { gemStyle } from '../kit/gems';
import { Safe } from '../Safe';
import type { SkinParts } from '../types';

export const Album = lazy(() => import('./album/Album'));
export const albumFailed = (close: () => void) => () => { close(); toast.error('印譜沒有下載成功，請再試一次'); };

/** 獎章：後面有一團淡彩。zoom 的可以點開，翻印譜看大張。 */
export function Seal({ rank, size = 48, className, zoom }: SkinParts['RankBadge']) {
  const [broken, setBroken] = useState(false);
  const [open, setOpen] = useState(false);
  const src = badgeUrl(rank);
  if (!src || broken) return null;
  const name = `${plainRank(rank)}獎章`, big = size >= 48, box = { width: size, height: size, ...gemStyle(rank) };
  const inside = <img src={src} alt={zoom ? '' : name} width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} />;
  if (!zoom) return <span className={cx('ink-badge-art', big && 'ink-badge-big', className)} style={box}>{inside}</span>;
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" aria-label={`放大看${name}`} onClick={() => setOpen(true)} className={cx('ink-badge-art ink-badge-big', className)} style={box}>{inside}</button>
      {open && <Safe onFail={albumFailed(close)}><Album rank={plainRank(rank)} onClose={close} /></Safe>}
    </>
  );
}
