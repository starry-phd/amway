import { BatteryCharging, KeyRound, Lock, LogIn } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Track } from '../../../shared/types';
import { formatBatteries } from '../../../shared/battery';
import { part } from '../../skins/runtime';

/** 為什麼還不能聽，一句話。能聽就是 null。 */
export function lockLabel(track: Track): { icon: typeof Lock; text: string } | null {
  switch (track.access) {
    case 'login': return { icon: LogIn, text: '登入後可聽' };
    case 'rank': return { icon: Lock, text: `${track.requiredRank}以上` };
    case 'battery': return { icon: BatteryCharging, text: `${formatBatteries(track.unlockCost)} 顆解鎖` };
    case 'vip': return { icon: KeyRound, text: '私密分享' };
    default: return null;
  }
}

/** 清單上的一張錄音卡。整張可以點進詳細頁，圖上的按鈕直接播放。右上角預設是更多選單，傳 menu 可以換掉，傳 null 就不顯示。 */
export const TrackCard = part('TrackCard');

export const TrackGrid = ({ children }: { children: ReactNode }) => <div className="track-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div>;
