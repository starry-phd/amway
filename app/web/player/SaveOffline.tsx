import { Check, Download, X, type LucideIcon } from 'lucide-react';
import type { Track } from '../../shared/types';
import { askLogin } from '../core/login';
import { useMe } from '../core/query';
import { confirm, toast } from '../ui/feedback';
import { cancelOffline, canSaveOffline, offline, removeOffline, saveOffline } from './offline';

export const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;
export const OFFLINE_HELP = '先把錄音存在這台裝置，之後沒有網路也能聽，也不會用到行動數據。\n存好的在「收聽紀錄」的「離線播放」，隨時可以移除；登出時會自動清掉。';

export async function askRemoveOffline(track: Pick<Track, 'id' | 'title'>) {
  if (!await confirm({ title: '移除離線播放？', body: `《${track.title}》從這台裝置移除後，有網路時還是可以聽。`, confirm: '移除', danger: true })) return;
  await removeOffline(track.id);
  toast.ok('已經移除');
}

export type OfflineAction = { icon: LucideIcon; text: string; label: string; saved: boolean; run: () => void };
/** 離線播放的按鈕現在該長什麼樣子、按下去做什麼。不能存的時候是 null。每個畫面自己畫按鈕，才能和旁邊的按讚、收藏長得一樣。 */
export function useOffline(track: Track): OfflineAction | null {
  const me = useMe();
  const item = offline.use(state => state.items[track.id]);
  const progress = offline.use(state => state.loading[track.id]);
  if (!canSaveOffline || track.access !== 'play') return null;
  if (progress !== undefined) return { icon: X, text: `${Math.round(progress * 100)}%`, label: `下載中 ${Math.round(progress * 100)}%，按一下取消`, saved: false, run: () => cancelOffline(track.id) };
  if (item) return { icon: Check, text: '已下載', label: '已下載，沒有網路也能聽。按一下可以移除', saved: true, run: () => void askRemoveOffline(track) };
  return {
    icon: Download, text: '離線播放', label: '離線播放：下載到這台裝置', saved: false,
    run: () => {
      if (!me) return askLogin('登入後就能下載錄音，沒有網路也能聽。');
      void saveOffline(track).then(() => { if (offline.get().items[track.id]) toast.ok('下載好了，沒有網路也能聽'); }, toast.error);
    }
  };
}
