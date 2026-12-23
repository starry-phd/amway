import { Check, Download, X } from 'lucide-react';
import type { Track } from '../../shared/types';
import { askLogin } from '../core/login';
import { useMe } from '../core/query';
import { Button } from '../ui';
import { confirm, toast } from '../ui/feedback';
import { cancelOffline, canSaveOffline, offline, removeOffline, saveOffline } from './offline';

const DEVICE = /Android|iPhone|iPod/.test(navigator.userAgent) ? '手機' : '這台裝置';
export const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;

export async function askRemoveOffline(track: Pick<Track, 'id' | 'title'>) {
  if (!await confirm({ title: '移除存下來的錄音？', body: `《${track.title}》從${DEVICE}移除後，有網路時還是可以聽。`, confirm: '移除', danger: true })) return;
  await removeOffline(track.id);
  toast.ok('已經移除');
}

/** 把一場錄音存在這台裝置，沒有網路也能聽。 */
export function SaveOffline({ track, className, size }: { track: Track; className?: string; size?: 'sm' | 'md' }) {
  const me = useMe();
  const item = offline.use(state => state.items[track.id]);
  const progress = offline.use(state => state.loading[track.id]);
  if (!canSaveOffline || track.access !== 'play') return null;
  const look = { className, size, variant: 'soft' as const };
  if (progress !== undefined) return <Button {...look} icon={X} aria-label={`取消下載：${track.title}`} onClick={() => cancelOffline(track.id)}><span className="tabular-nums">存檔中 {Math.round(progress * 100)}%</span></Button>;
  if (item) return <Button {...look} icon={Check} aria-label={`已存在${DEVICE}，按一下可以移除`} onClick={() => void askRemoveOffline(track)}>已存在{DEVICE}</Button>;
  const save = () => me
    ? saveOffline(track).then(() => { if (offline.get().items[track.id]) toast.ok('存好了，沒有網路也能聽'); }, toast.error)
    : askLogin(`登入後就能把錄音存在${DEVICE}，沒有網路也能聽。`);
  return <Button {...look} icon={Download} onClick={() => void save()}>存到{DEVICE}</Button>;
}
