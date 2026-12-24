import type { ReactNode } from 'react';
import { UploadElsewhere } from '../features/studio/UploadProgress';
import { MiniPlayer } from '../player/MiniPlayer';
import { PlayerSheet } from '../player/PlayerSheet';
import { player } from '../player/engine';
import { cx } from '../ui';

/**
 * 每一款外框裡相同的部分：頁面、上傳進度、播放器。各款只給自己的底部選單（dock），高度用 --bar 說明。
 * 沒有上方工具列，手機和電腦都一樣（擁有者 2026-12-24 指定永遠移除）；原本在上面的東西都在「我的」。
 */
export function Layout({ children, dock }: { children: ReactNode; dock: ReactNode }) {
  const playing = player.use(state => Boolean(state.track));
  return (
    <div className={cx('app-frame min-h-dvh overflow-x-clip pt-[env(safe-area-inset-top)]', playing ? 'pb-[calc(var(--bar)+6rem)]' : 'pb-[calc(var(--bar)+1rem)]')}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-brand focus:px-4 focus:py-2 focus:text-white">跳到內容</a>
      <UploadElsewhere />
      {children}
      <MiniPlayer />
      <PlayerSheet />
      {dock}
    </div>
  );
}
