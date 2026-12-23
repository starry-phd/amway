import { GAR_RANKS, isPublicRank, RANKS, requiredLevel, SPEAKER_RANKS } from './ranks';
import type { LinkItem, Person, SocialLink, Track } from './types';

/** 音檔管理的欄位、上限與規則。伺服器用來把關，表單用來提示。 */
export const MAX_SPEAKERS = 5;
export const MAX_CATEGORIES = 3;
/** 現有錄音最高用到 50 顆，上限不能再低，否則那幾場會無法儲存。 */
export const MAX_UNLOCK = 50;
export const MAX_COMMENT_REWARD = 20;
export const MAX_VIP_TRACKS = 10;
export const MAX_AUDIO_BYTES = 500 * 1024 * 1024;
export const PART_BYTES = 8 * 1024 * 1024;
export const HEAD_BYTES = 64;
export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'webm'] as const;
export type AudioKind = (typeof AUDIO_EXTENSIONS)[number];
export const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/opus', webm: 'audio/webm'
};
export const REQUIRED_RANKS = ['無', '3%', '9%', '15%', '銀章', '白金', '翡翠', '鑽石級以上'];
export const DELETE_WORD = '刪除';

export type TrackInput = {
  title: string;
  speakers: string[];
  speakerRank: string;
  cover: string;
  categories: string[];
  keywords: string[];
  series: string;
  seriesOrder: string;
  /** 2026、2026-03 或 2026-03-01；老錄音常常只記得年份。 */
  speechDate: string;
  description: string;
  requiredRank: string;
  unlockCost: number;
  commentReward: number;
  guestVisible: boolean;
  isHidden: boolean;
  /** 隱藏的錄音仍然可以用分享連結給人聽。 */
  hiddenShare: boolean;
  /** 只有拿到分享連結和密碼的人能聽。 */
  isVip: boolean;
  videos: LinkItem[];
  slides: LinkItem[];
  files: LinkItem[];
  socials: SocialLink[];
};
export type NewAudio = { uploadId: string; duration: number };
export type EditableTrack = { id: string; input: TrackInput; duration: number; vipPaid: boolean; /** 換錄音檔要再付一次轉錄逐字稿的費用。 */ redoTranscript: boolean };
/** 已經同意過、正在做或做好的，換檔之後要照新的長度重新同意一次。 */
export const redoesTranscript = (status: string) => Boolean(status) && status !== 'waiting';
export type BatchChange = Partial<Pick<TrackInput, 'categories' | 'requiredRank' | 'unlockCost' | 'commentReward' | 'guestVisible' | 'isHidden' | 'hiddenShare'>>;
export type StudioTrack = Track & { uploader: Person | null; transcript: string; vipExpiresAt: number; hiddenShare: boolean };
export type StudioOptions = { /** 第 n 級獎銜以上有幾位會員。 */ audience: number[]; vipCost: number; /** 還能設幾場私密錄音；null 是沒有限制。 */ vipLeft: number | null };
export type CoverItem = { name: string; cover: string; thumb: string };

export const EMPTY_TRACK: TrackInput = {
  title: '', speakers: [], speakerRank: '無', cover: '', categories: [], keywords: [], series: '', seriesOrder: '', speechDate: '', description: '',
  requiredRank: '無', unlockCost: 0, commentReward: 0, guestVisible: true, isHidden: false, hiddenShare: false, isVip: false,
  videos: [], slides: [], files: [], socials: []
};

export const cleanName = (value: unknown) => String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
const nameKey = (name: string) => name.replace(/\s+/g, '').toLowerCase();
/** 「陳維德&呂素如」拆成兩位；同一個人只算一次。 */
export function speakerNames(values: string[]): string[] {
  const seen = new Set<string>();
  return values.flatMap(value => String(value).split(/[&＆]/)).map(cleanName).filter(name => name && !seen.has(nameKey(name)) && seen.add(nameKey(name)));
}
/** tracks.speaker 欄位的格式。 */
export const speakerText = (speakers: string[]) => speakers.join('&');

/** 講師獎銜存成「GAR皇冠大使」；拆成獎銜和有沒有 GAR。 */
export function splitSpeakerRank(value: string): { rank: string; gar: boolean } {
  const rank = value.replace(/^GAR\s*/i, '').trim() || '無';
  return { rank, gar: /^GAR/i.test(value) && GAR_RANKS.includes(rank) };
}
export const isSpeakerRank = (value: string) => {
  const { rank, gar } = splitSpeakerRank(value);
  return (SPEAKER_RANKS as readonly string[]).includes(rank) && value === (gar ? `GAR${rank}` : rank);
};

/** 舊資料的日期（2016/11/27、2011、2015/12/6）整理成 2016-11-27、2011、2015-12-06。 */
export function speechDate(value: unknown): string {
  const match = String(value ?? '').trim().match(/^(\d{4})(?:[-/.年](\d{1,2})(?:[-/.月](\d{1,2}))?)?/);
  if (!match || Number(match[1]) < 1950) return '';
  const [, year, month, day] = match;
  if (!month || Number(month) < 1 || Number(month) > 12) return year;
  const text = `${year}-${month.padStart(2, '0')}`;
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return day && Number(day) >= 1 && Number(day) <= last ? `${text}-${day.padStart(2, '0')}` : text;
}

const starts = (bytes: Uint8Array, text: string, at = 0) => [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));
/** 用檔案開頭判斷真正的錄音格式；不是錄音就回 null。副檔名寫錯（m4a 改名成 mp3）也認得出來。 */
export function sniffAudio(bytes: Uint8Array): AudioKind | null {
  if (starts(bytes, 'ID3')) return 'mp3';
  if (starts(bytes, 'ftyp', 4) && !starts(bytes, 'qt', 8) && !starts(bytes, 'hei', 8) && !starts(bytes, 'mif', 8) && !starts(bytes, 'avif', 8)) return 'm4a';
  if (starts(bytes, 'RIFF') && starts(bytes, 'WAVE', 8)) return 'wav';
  if (starts(bytes, 'OggS')) return [...bytes.slice(0, HEAD_BYTES)].map(byte => String.fromCharCode(byte)).join('').includes('OpusHead') ? 'opus' : 'ogg';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return 'aac';
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0) return 'mp3';
  return null;
}
export const fileExtension = (name: string) => name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() || '';

/** 一句話說清楚誰聽得到，讓上傳的人存檔前就能確認。 */
export function audienceText(input: Pick<TrackInput, 'requiredRank' | 'unlockCost' | 'isVip' | 'isHidden'>, audience: number[]): string {
  if (input.isVip) return '只有拿到專屬分享連結的人聽得到。';
  const count = audience[requiredLevel(input.requiredRank)] ?? 0;
  const cost = input.unlockCost > 0 ? `，第一次聽要用 ${input.unlockCost} 顆電池解鎖` : '';
  if (isPublicRank(input.requiredRank)) {
    if (input.isHidden) return `登入的會員（${count} 位）聽得到${cost}；訪客看不到。`;
    return input.unlockCost > 0 ? `所有會員（${count} 位）聽得到${cost}。訪客要先登入。` : '所有人都聽得到，沒登入的訪客也可以。';
  }
  return `${input.requiredRank}以上的 ${count} 位會員聽得到${cost}。${input.isHidden ? '其他人不會看到這場錄音。' : ''}`;
}
export const isKnownRank = (rank: string) => (RANKS as readonly string[]).includes(rank);
