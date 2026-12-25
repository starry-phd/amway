import { useEffect, useRef } from 'react';
import type { LuckyDraw } from '../../../shared/catalog';
import { withinReach } from '../../../shared/listening';
import { taiwanDay } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { api, RequestError } from '../../core/api';
import { refreshSession, useSession, useTracks } from '../../core/query';
import { saved } from '../../core/store';

const SKIP_KEY = 'echo_lucky_agreed';
const shuffle = <T,>(list: T[]) => list.map(item => [Math.random(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);

/** 還沒看到結果的那一次。中途斷線或關掉視窗，下次沿用同一個代碼，伺服器會給同一場，不會重複扣電池。 */
const pending = { id: '', who: '' };

/** 送出召喚。看到結果後要呼叫 seen()，下一次才會是新的一場。 */
export async function call(): Promise<LuckyDraw> {
  pending.id ||= crypto.randomUUID();
  try {
    const result = await api.post<LuckyDraw>('/api/lucky', { operationId: pending.id });
    if (pending.who) void refreshSession();
    return result;
  } catch (error) {
    // 伺服器明確拒絕（例如電池不夠）才算結束；其他情況可能已經扣款，要用同一個代碼重試
    if (error instanceof RequestError && error.status >= 400 && error.status < 500) pending.id = '';
    throw error;
  }
}
export const seen = () => { pending.id = ''; };

/** 召喚繁星的規則：費用、要不要先問、送出。每一款介面的畫面都用這一份，扣電池的方式才會一樣。 */
export function useSummon() {
  const session = useSession().data;
  const { data: tracks = [] } = useTracks();
  const who = session?.me?.id || '';
  const cost = who ? session!.settings.luckyCost : 0;
  if (pending.who !== who) Object.assign(pending, { id: '', who });
  return {
    cost, balance: session?.me?.batteries ?? 0, reward: session?.settings.luckyReward ?? 0, call, seen,
    /** 可能抽到要另外用電池解鎖的，召喚前要先說。 */ locks: tracks.some(track => track.access === 'battery'),
    /** 要花電池，而且今天還沒說過「不用再問」。 */
    mustAsk: () => cost > 0 && !pending.id && saved.get(SKIP_KEY, '') !== taiwanDay(),
    agreeToday: () => saved.set(SKIP_KEY, taiwanDay()),
    /** 等待時閃過的講師，隨機幾位。 */
    faces(count: number): Track[] {
      const pool = tracks.filter(track => track.thumb && withinReach(track));
      return shuffle(pool.length > 5 ? pool : tracks.filter(track => track.thumb)).slice(0, count);
    }
  };
}
export type Summon = ReturnType<typeof useSummon>;

/** 全螢幕視窗；手機的返回鍵和 Esc 都會關閉。 */
export function useFullscreen(onClose: () => void) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    dialog.current!.showModal();
    // 桌機替捲軸預留的那一條也要蓋掉，才是真的全螢幕
    const { style } = document.documentElement;
    const before = { overflow: style.overflow, scrollbarGutter: style.scrollbarGutter };
    Object.assign(style, { overflow: 'hidden', scrollbarGutter: 'auto' });
    const marker = { ...history.state, sheet: `lucky-${Date.now()}` };
    history.pushState(marker, '');
    const mine = () => history.state?.sheet === marker.sheet;
    const onPop = () => { if (!mine()) close.current(); };
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      Object.assign(style, before);
      if (mine()) history.back();
    };
  }, []);
  return dialog;
}

