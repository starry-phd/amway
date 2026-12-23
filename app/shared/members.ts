import type { Person } from './types';

// ── 基本資料 ────────────────────────────────────────────────────────────────

export type ProfileField = {
  key: string;
  label: string;
  type: 'text' | 'tel' | 'date' | 'select' | 'textarea' | 'relation';
  required: boolean;
  maxLength: number | null;
  options: string[];
  placeholder: string;
};
export type MyProfile = {
  fields: ProfileField[];
  values: Record<string, string>;
  /** 這個月還能改幾次；null 是不限次數。 */
  editsLeft: number | null;
  avatarsLeft: number | null;
  /** 目前用的是自己上傳的照片，可以改回 Google 頭像。 */
  canResetAvatar: boolean;
  /** 夫妻共同經營中（或邀請等待確認）時，編號不能自己改。 */
  dealerLocked: boolean;
};
export type ProfileSaved = { reward: number; missing: string[]; rankPending: boolean };
export const MONTHLY_EDITS = 5;
export const AVATAR_MAX_BYTES = 2_000_000;
/** 直銷商編號重複時的錯誤代碼：網頁改問「是不是夫妻共同經營」。 */
export const SPOUSE_CONFIRM = 'SPOUSE_CONFIRM';

// ── 組織 ────────────────────────────────────────────────────────────────────

export type UplineKind = 'platinum' | 'diamond';
export const UPLINE_LABELS: Record<UplineKind, string> = { platinum: '上手白金', diamond: '上手鑽石' };

/**
 * active 已經是共同經營／sent 我邀請了，等對方確認／received 對方邀請我，等我確認。
 * sent 時不告訴邀請的人對方是誰，否則輸入編號就能查出別人的姓名。
 */
export type Spouse = { status: 'active' | 'sent' | 'received'; person: Person | null };
export type Downline = { person: Person; kinds: UplineKind[] };
export type Team = {
  dealerId: string;
  spouse: Spouse | null;
  uplines: Record<UplineKind | 'sponsor', string>;
  /** 白金以上（本人或共同經營的另一半審核通過）才有；其他人是 null。 */
  leader: { kind: UplineKind; inviteUrl: string; downlines: Downline[] } | null;
};
export type Invite = { inviter: string; avatar: string; rank: string; kind: UplineKind; current: string };
export type UplineRow = { kind: UplineKind; name: string; members: number };

// ── 排行榜 ──────────────────────────────────────────────────────────────────

export type RankPeriod = 'all' | 'month' | 'week';
export type TrackScore = { id: string; likes: number; favorites: number; comments: number; finished: number };
export type MemberScore = {
  person: Person;
  seconds: number;
  finished: number;
  comments: number;
  likes: number;
  spent: number;
  earned: number;
  balance: number;
};
export type Rankings = { tracks: TrackScore[]; members: MemberScore[] };
/** at 是這份排行榜什麼時候算的。 */
export type RankingsPage = Rankings & { at: number };
export type Tally = { name: string; count: number };
export type PeopleStats = { total: number; groups: { title: string; items: Tally[] }[] };
