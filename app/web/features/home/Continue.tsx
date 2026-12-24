import { useState } from 'react';
import type { Track } from '../../../shared/types';
import { part } from '../../skins/runtime';

/** 聽到一半的錄音，最近聽的在前面。播放中會一直更新「最後收聽時間」；順序用第一次看到的時間排，正在播的那張才不會跳走。 */
export function useUnfinished(tracks: Track[]): Track[] {
  const [seen] = useState(() => new Map<string, number>());
  const recent = tracks.filter(track => track.access === 'play' && track.listen && !track.listen.completed && track.listen.position > 10);
  for (const { id, listen } of recent) if (!seen.has(id)) seen.set(id, listen!.lastAt);
  recent.sort((a, b) => seen.get(b.id)! - seen.get(a.id)!).splice(10);
  return recent;
}

/** 首頁最上面：聽到一半的錄音和精選。 */
export const Continue = part('HomeLead');
