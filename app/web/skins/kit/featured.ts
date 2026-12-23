import { useMemo, useRef } from 'react';
import type { Track } from '../../../shared/types';
import { useUnfinished } from '../../features/home/Continue';

/**
 * 首頁最上面要放哪幾場：先放聽到一半的，再放最新的。
 * 名單在這次停留期間固定：開始播一場時，整排才不會重排；錄音變多或變少（例如登入後）才重選。
 */
export function useFeatured(tracks: Track[], most = 9): { list: Track[]; resume: Set<string> } {
  const unfinished = useUnfinished(tracks);
  const kept = useRef<{ ids: string[]; total: number }>({ ids: [], total: -1 });
  const byId = useMemo(() => new Map(tracks.map(track => [track.id, track])), [tracks]);
  if (kept.current.total !== tracks.length) {
    const first = unfinished.slice(0, 5).map(({ id }) => id);
    const fresh = tracks.filter(track => track.access === 'play' && track.thumb && !first.includes(track.id) && !track.listen?.completed).map(({ id }) => id);
    kept.current = { ids: [...first, ...fresh.slice(0, most - first.length)], total: tracks.length };
  }
  return { list: kept.current.ids.flatMap(id => byId.get(id) || []), resume: new Set(unfinished.map(({ id }) => id)) };
}
