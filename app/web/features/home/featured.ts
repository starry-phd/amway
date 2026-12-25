import { useMemo, useRef } from 'react';
import { hasHeard, pickFeatured, withinReach } from '../../../shared/listening';
import type { Track } from '../../../shared/types';
import { goingBack } from '../../core/back';
import { played } from '../../player/engine';
import { part } from '../../skins/runtime';

/** 一排最多幾場。 */
const MOST = 9;
/** 最近一次放在首頁的那一排。 */
let last: string[] = [];

/**
 * 首頁推薦的那一排，規則在 pickFeatured。每次進首頁都重新抽；按「返回」回來，還是離開時的那一排。
 * 人在首頁時不會變動，正要聽的那張才不會突然不見；登入、登出後有聽過的或不能聽的，才整排重抽。
 */
export function useFeatured(tracks: Track[]): Track[] {
  const row = useRef(goingBack() ? last : []);
  return useMemo(() => {
    if (!tracks.length) return [];
    const byId = new Map(tracks.map(track => [track.id, track]));
    const stays = (id: string) => { const track = byId.get(id); return track && withinReach(track) && (!hasHeard(track) || played.has(id)); };
    if (!row.current.length || !row.current.every(stays)) row.current = last = pickFeatured(tracks, played, MOST).map(({ id }) => id);
    return row.current.map(id => byId.get(id)!);
  }, [tracks]);
}

/** 首頁推薦的樣子，由目前這款介面提供。 */
export const Featured = part('HomeLead');
