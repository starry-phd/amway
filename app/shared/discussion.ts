/** 心得、通知、分享：伺服器與網頁之間往來的資料。 */
import type { Person } from './types';

export const COMMENT_MAX = 2000;
export const GUEST_NAME_MAX = 20;

export type Comment = {
  id: string;
  /** ai：AI 依演講內容產生的回答，名字是講師。 */
  kind: 'member' | 'guest' | 'ai';
  author: Person;
  content: string;
  createdAt: number;
  editedAt: number | null;
  /** 回覆哪一則；不是回覆就是 null。 */
  replyToId: string | null;
  likes: number;
  liked: boolean;
  mine: boolean;
  canDelete: boolean;
};

/** reward：這次拿到的電池。waiting：聽完這場錄音後會拿到的電池。 */
export type CommentSaved = { comment: Comment; reward: number; waiting: number };

export type NoticeKind = 'reply' | 'mention' | 'like' | 'battery' | 'rank' | 'transcript' | 'other';
export type NoticeItem = { id: string; kind: NoticeKind; title: string; message: string; at: number; unread: boolean; link: string; person: Person | null };
export type NewTrack = { id: string; title: string; speakers: string; cover: string; thumb: string; at: number };
export type Newcomer = { person: Person; joined: string };
export type NotificationFeed = { items: NoticeItem[]; tracks: NewTrack[]; /** 等待審核獎銜的人數，只有管理人員看得到。 */ pendingAudits: number };

export const VIP_DAYS = [3, 7, 14, 30, 0] as const;
/** 私密分享的現況；還沒產生過連結時 url 是空字串。 */
export type VipShare = { url: string; password: string; days: number; expiresAt: number | null };
export type ShareLink = { url: string; text: string };
/** 分享錄音時的那一句話，最前面的字是擁有者指定的（2026-12-24）。 */
export const trackText = (speakers: string, title: string) => `Podcast演講：${speakers}《${title}》`;
/** 傳出去的樣子：文字在前、網址在後，中間一個空格（擁有者 2026-12-24 指定）。所有分享和複製連結都用這個。 */
export const shareText = ({ text, url }: ShareLink) => `${text.replace(/\s+/g, ' ').trim()} ${url}`;
