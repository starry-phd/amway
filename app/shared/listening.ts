import type { Person } from './types';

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
