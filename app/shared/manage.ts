import type { Role } from './access';
import type { Person } from './types';

/** 後台：伺服器與網頁之間往來的資料。 */

export type Overview = {
  members: number;
  /** 最近七天有聽錄音的會員。 */
  active: number;
  newcomers: number;
  pendingRanks: number;
  tracks: number;
  hours: number;
  weekHours: number;
  weekComments: number;
  transcripts: { ready: number; working: number; failed: number; waiting: number };
  /** 只有超級管理員拿得到；還沒備份過是 null。 */
  backup?: Backup | null;
};
/** left 是還沒備份的檔案數；full 是免費空間快用完，新的錄音暫停備份；at 是最後一次檢查。 */
export type Backup = { left: number; full: boolean; at: number };

export type RankRequest = {
  person: Person;
  /** 會員自己填的獎銜。 */
  claimed: string;
  /** 目前核定的獎銜；第一次申請是空字串。 */
  current: string;
  requestedAt: string;
  center: string;
  uplines: string;
  /** 自己的申請，要請別人審核。 */
  mine: boolean;
};

export type MemberRow = {
  person: Person;
  claimedRank: string;
  rankApproved: boolean;
  role: Role;
  canUpload: boolean;
  /** 指定可以看和修改逐字稿的會員；超級管理員本來就可以，不算在這裡。 */
  canEditTranscripts: boolean;
  blocked: boolean;
  center: string;
  joined: string;
  lastActive: string;
  finished: number;
  /** 以下只給超級管理員；審核員拿到的是空字串或 0。 */
  email: string;
  phone: string;
  amwayId: string;
  residence: string;
  diamondUpline: string;
  platinumUpline: string;
  sponsor: string;
  lifeNumber: number;
  batteries: number;
};

export type BatteryLine = { id: string; at: number; title: string; amount: number };
export type MemberDetail = MemberRow & {
  birthday: string;
  joinReason: string;
  stayReason: string;
  motto: string;
  missing: string[];
  earned: number;
  spent: number;
  battery: BatteryLine[];
  history: { at: number; field: string; before: string; after: string }[];
};

/** 後台可以替會員修改的基本資料。 */
export const EDITABLE_FIELDS = { name: '姓名', amwayId: '直銷商編號', phone: '手機', residence: '居住地', center: '直銷商中心', birthday: '生日' } as const;
export type EditableField = keyof typeof EDITABLE_FIELDS;
/** 修改紀錄裡的欄位名稱，包含會員自己改的。 */
export const FIELD_NAMES: Record<string, string> = {
  ...EDITABLE_FIELDS, rank: '自己填的獎銜', approvedRank: '核定獎銜', joinReason: '加入原因', stayReason: '留下來的原因', motto: '座右銘', email: 'Email',
  sponsor: '推薦人', platinumUpline: '上手白金', diamondUpline: '上手鑽石', spouse: '共同經營', zodiac: '星座', talentNumber: '天賦數', lifeNumber: '命數'
};
export type MemberChange = { role?: 'member' | 'auditor'; canUpload?: boolean; canEditTranscripts?: boolean; blocked?: boolean; rank?: string; profile?: Partial<Record<EditableField, string>> };

/** 刪除會員前給管理員確認：哪些會刪掉、哪些會留下。 */
export type Removal = { deletes: { label: string; count: number }[]; keeps: { label: string; count: number }[] };

export type KeywordRow = { name: string; count: number };
export type AdminLog = { id: string; actor: string; action: string; target: string; detail: string; at: number };
export type AdminLogPage = { logs: AdminLog[]; /** 下一頁從這個時間往前；0 是沒有了。 */ next: number };

export const REPORTS = { tracks: '錄音成效', members: '會員學習', comments: '心得', keywords: '關鍵字', shares: '分享' } as const;
export type ReportName = keyof typeof REPORTS;
export type Cell = string | number;
/** 一張可以直接看、直接匯出的表。 */
export type Report = { columns: string[]; rows: Cell[][]; /** 還有更早的紀錄時，拿這個值要下一頁。 */ next?: string };

const escapeCell = (value: Cell) => {
  if (typeof value === 'number') return String(value);
  // =、+、-、@ 開頭的內容會被 Excel 當成公式執行；全是數字的（電話、編號）會被吃掉開頭的 0
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /^0\d+$/.test(value) ? `"=""${value}"""` : `"${safe.replace(/"/g, '""')}"`;
};
/** 開頭的 BOM 讓 Excel 用正確的編碼開啟中文。 */
export const toCsv = ({ columns, rows }: Report) => `\uFEFF${[columns, ...rows].map(row => row.map(escapeCell).join(',')).join('\r\n')}`;
