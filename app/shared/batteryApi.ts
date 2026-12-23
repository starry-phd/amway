import type { Person } from './types';

/** 電池規則，單位都是「顆」。GET /api/batteries/rules 公開，教學頁也用它顯示數字。 */
export type BatteryRules = {
  /** 加入會員時的電池。 */
  initial: number;
  /** 基本資料全部填完，一次。 */
  profile: number;
  rating: number;
  like: number;
  keyword: number;
  /** 每人每場新增關鍵字最多拿到幾顆。 */
  keywordCap: number;
  reply: number;
  /** 每人每場留言加回覆最多拿到幾顆。 */
  commentCap: number;
  luckyCost: number;
  luckyReward: number;
  /** 召喚繁星完聽獎勵，一天最多幾次。 */
  luckyDaily: number;
  vipCost: number;
};

export type BatteryOverview = {
  balance: number;
  /** 白金以上且審核通過的倍數；其他人是 1。 */
  multiplier: number;
  /** 目前獎銜級距的審核獎勵；沒有就是 null。 */
  rankReward: { label: string; amount: number } | null;
  canGift: boolean;
  /** 超級管理員送電池不扣自己的。 */
  freeGift: boolean;
};

export type BatteryFilter = 'all' | 'in' | 'out' | 'gift';
export type BatteryEntry = {
  id: string;
  amount: number;
  balance: number;
  at: number;
  title: string;
  note: string;
  /** 還存在的錄音才有，可以點過去。 */
  trackId: string;
};
export type BatteryHistory = { entries: BatteryEntry[]; next: string };

export type GiftResult = { balance: number };
export type UnlockResult = { charged: number; balance: number };

/** 後台調整紀錄：誰、給誰、幾顆、為什麼。 */
export type Adjustment = { id: string; amount: number; at: number; to: string; by: string; note: string };
export type AdjustmentPage = { entries: Adjustment[]; next: string };
/** 填了白金以上、但審核還沒通過，所以暫時不能送電池和邀請下線的會員。 */
export type LockedMember = { person: Person; claimedRank: string; pending: boolean };

/**
 * 後台設定。單位照畫面顯示：顆、次、倍、秒，最多一位小數。
 * owner 為 true 的只有超級管理員能改。
 */
export const BATTERY_SETTINGS = [
  { title: '聽眾獎勵', items: [
    { key: 'rating_reward_units', label: '評價錄音', unit: '顆' },
    { key: 'like_reward_units', label: '按讚錄音', unit: '顆' },
    { key: 'keyword_reward_units', label: '新增關鍵字，每個', unit: '顆' },
    { key: 'keyword_reward_cap_units', label: '關鍵字，每人每場最多', unit: '顆' },
    { key: 'reply_reward_units', label: '回覆他人心得', unit: '顆' },
    { key: 'comment_thread_cap_units', label: '心得與回覆，每人每場最多', unit: '顆' },
    { key: 'profile_reward_units', label: '填完基本資料', unit: '顆' }
  ] },
  { title: '召喚繁星', items: [
    { key: 'lucky_cost_units', label: '召喚一次', unit: '顆' },
    { key: 'lucky_complete_units', label: '聽完召喚到的錄音', unit: '顆' },
    { key: 'lucky_daily_limit_units', label: '聽完獎勵，一天最多', unit: '次' }
  ] },
  { title: '上傳', items: [{ key: 'vip_upload_cost_units', label: '建立一場私密錄音', unit: '顆' }] },
  { title: '獎銜獎勵', owner: true, items: [
    { key: 'platinum_rank_reward_units', label: '白金以上審核通過', unit: '顆' },
    { key: 'emerald_rank_reward_units', label: '翡翠以上審核通過', unit: '顆' },
    { key: 'diamond_rank_reward_units', label: '鑽石以上審核通過', unit: '顆' },
    { key: 'platinum_rank_multiplier_tenths', label: '白金以上，互動獎勵加成', unit: '倍' }
  ] },
  { title: '畫面提示', items: [
    { key: 'toast_seconds_units', label: '提示訊息停留，至少 2 秒', unit: '秒' },
    { key: 'profile_hint_seconds_units', label: '首頁補資料提醒停留，至少 10 秒', unit: '秒' }
  ] }
] as const;
export type BatterySettings = Record<(typeof BATTERY_SETTINGS)[number]['items'][number]['key'], number>;
