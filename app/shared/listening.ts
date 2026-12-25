import { plain } from './catalog';
import type { Person, Track } from './types';

export const RATES = [0.7, 1, 1.25, 1.5, 2, 2.3];
/** 真的聽滿八成，而且播到過結尾附近，才算聽完。 */
export const COMPLETE_HEARD = 0.8;
export const COMPLETE_POSITION = 0.95;

/** 播放器回報的內容。rate 是這段時間的播放速度；ago 是幾秒前記下的（沒有網路時先存著，連上再補送）。 */
export type ListenReport = { position: number; duration: number; rate: number; playing: boolean; ago?: number };
/** reward 只有「這次剛好聽完」才會有，是拿到幾顆電池（可能是 0）。 */
export type ListenResult = { position: number; progress: number; completed: boolean; lastAt: number; reward?: number };

/** 從哪裡接著播：剛開頭或已經到結尾附近，就從頭開始。 */
export const resumePoint = (track: { duration: number; listen: { position: number } | null }) => {
  const position = track.listen?.position || 0;
  return position > 10 && !(track.duration > 0 && position >= track.duration * COMPLETE_POSITION) ? position : 0;
};

/** 聽過了沒：聽了十秒以上才算，點錯馬上關掉的不算（和收聽紀錄一樣）。 */
export const hasHeard = ({ listen }: { listen: Track['listen'] }) => Boolean(listen && (listen.completed || listen.progress > 0 || listen.position >= 10));
/** 聽到一半，可以接著聽。 */
export const isHalfway = ({ listen }: { listen: Track['listen'] }) => Boolean(listen && !listen.completed && listen.position > 10);

/**
 * 播完接著播哪一場：聽得到、還沒聽過的，隨機挑一場；都聽過了就沒有下一場（擁有者 2026-12-25 指定，不照清單或系列的順序）。
 * played 是這次打開以後播過的，收聽紀錄還沒送出去時也不會重複。
 */
export function pickNext<T extends Pick<Track, 'id' | 'access' | 'listen'>>(tracks: T[], played: ReadonlySet<string>, random = Math.random): T | undefined {
  const fresh = tracks.filter(track => track.access === 'play' && !hasHeard(track) && !played.has(track.id));
  return fresh[Math.floor(random() * fresh.length)];
}

/** 要用電池解鎖的；訪客是登入以後就能用電池解鎖的（有限制獎銜的，登入了也不一定能聽，不算）。 */
export const needsBattery = ({ access, unlockCost, requiredRank }: Pick<Track, 'access' | 'unlockCost' | 'requiredRank'>) => access === 'battery' || access === 'login' && unlockCost > 0 && requiredRank === '無';
/** 現在就能聽，或用電池解鎖就能聽的。首頁推薦和召喚繁星都從這裡面挑，會員和訪客一樣（擁有者 2026-12-25 指定）。 */
export const withinReach = (track: Pick<Track, 'access' | 'unlockCost' | 'requiredRank'>) => track.access === 'play' || needsBattery(track);

/** 名字多寫了英文名或地區（吳彩雲、吳彩雲Anita），也當作同一個人。 */
const samePerson = (a: string[], b: string[]) => a.some(one => b.some(other => one.includes(other) || other.includes(one)));
/**
 * 首頁推薦哪幾場：能聽或用電池解鎖就能聽的、還沒聽過的，隨機挑；同一排裡，每個人只出現一次（擁有者 2026-12-25 指定，不照上架的先後）。
 * played 和 pickNext 的一樣。沒有照片的、私密的不推薦；不夠就少放幾場，不拿聽過的來補。
 */
export function pickFeatured<T extends Pick<Track, 'id' | 'access' | 'unlockCost' | 'requiredRank' | 'listen' | 'speakers' | 'thumb' | 'isHidden'>>(tracks: T[], played: ReadonlySet<string>, most: number, random = Math.random): T[] {
  let left = tracks.filter(track => withinReach(track) && track.thumb && !track.isHidden && !hasHeard(track) && !played.has(track.id))
    .map(track => ({ track, names: track.speakers.map(plain).filter(Boolean) }));
  const list: T[] = [];
  while (left.length && list.length < most) {
    const next = left[Math.floor(random() * left.length)];
    list.push(next.track);
    left = left.filter(other => other !== next && !samePerson(other.names, next.names));
  }
  return list;
}

export type HistoryEntry = {
  id: string;
  title: string;
  speakers: string[];
  speakerRank: string;
  cover: string;
  thumb: string;
  categories: string[];
  duration: number;
  position: number;
  progress: number;
  /** 真的聽到的秒數，拖曳跳過的不算。 */
  heard: number;
  completed: boolean;
  firstAt: number;
  lastAt: number;
  completedAt: number;
  rating: number;
  comment: string;
};

export type LearningSummary = {
  completed: number;
  unfinished: number;
  seconds: number;
  /** 連續幾天有聽；今天還沒聽，會先算到昨天。 */
  streak: number;
  days: number;
  /** 最近七天每天聽幾秒，最後一個是今天。 */
  week: number[];
  topCategories: { name: string; count: number }[];
  comments: number;
  shares: number;
};

export type Learning = { person: Person; joinedOn: string; summary: LearningSummary; entries: HistoryEntry[] };
