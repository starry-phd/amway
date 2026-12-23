import type { Track } from './types';

export const MAX_KEYWORDS = 20;
export const MAX_KEYWORD_LENGTH = 30;

export type Category = { name: string; count: number };
export type TrackKeyword = { name: string; /** 自己加的，或自己是上傳者、超級管理員。 */ removable: boolean };
export type LuckyDraw = {
  track: Track;
  /** 今天聽完可以再拿幾顆；聽過、領過或今天已達上限是 0。 */
  bonus: number;
};

export const cleanKeyword = (value: string) => value.replace(/\s+/g, ' ').replace(/^[\s#＃]+|\s+$/g, '');

/** 比對人名與搜尋文字用：不分全形半形、大小寫、空白與台／臺。 */
export const plain = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/臺/g, '台');
