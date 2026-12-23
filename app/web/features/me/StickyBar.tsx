import type { ReactNode } from 'react';
import { player } from '../../player/engine';
import { cx } from '../../ui';

/** 停在畫面下方的操作列（儲存、合併）；有迷你播放器時往上讓開。 */
export function StickyBar({ children }: { children: ReactNode }) {
  const playing = player.use(state => Boolean(state.track));
  return <div className={cx('sticky z-10 flex items-center gap-2 rounded-full border border-line bg-surface p-2 pl-5 shadow-float', playing ? 'bottom-[calc(var(--bar)+5.5rem)] lg:bottom-28' : 'bottom-[calc(var(--bar)+.5rem)] lg:bottom-4')}>{children}</div>;
}
