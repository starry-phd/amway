/** 獎銜由低到高。順序就是瀏覽權限的高低，改動會影響所有人能聽哪些錄音。 */
export const RANKS = [
  '無', '3%', '6%', '9%', '12%', '12%初階', '15%', '15%銅章', '18%', '21%', '銀章', '金章', '白金', '紅寶石',
  '創辦人白金', '創辦人紅寶石', '藍寶石', '創辦人藍寶石', '明珠', '翡翠', '創辦人翡翠', '鑽石級以上'
] as const;

/** 講師獎銜的選項（比會員獎銜細）。 */
export const SPEAKER_RANKS = [
  '無', '銅章', '銀章', '金章', '白金', '紅寶石', '創辦人白金', '創辦人紅寶石', '藍寶石', '創辦人藍寶石', '明珠', '翡翠',
  '創辦人翡翠', '鑽石', '創辦人鑽石', '執行專才鑽石', '創辦人執行專才鑽石', '雙鑽石', '創辦人雙鑽石', '參鑽石', '創辦人參鑽石',
  '皇冠', '創辦人皇冠', '皇冠大使', '創辦人皇冠大使'
] as const;

/** 可以加註「GAR全球獎銜」的講師獎銜。 */
export const GAR_RANKS: readonly string[] = SPEAKER_RANKS.slice(SPEAKER_RANKS.indexOf('執行專才鑽石'));

const TOP = RANKS.length - 1;
const text = (value: unknown) => String(value ?? '').trim();

/** 換算成等級數字；鑽石、皇冠、大使都算最高級；看不懂的獎銜當作 0。 */
export function rankLevel(rank: unknown): number {
  const name = text(rank);
  if (/鑽石|皇冠|大使/.test(name)) return TOP;
  return Math.max(0, (RANKS as readonly string[]).indexOf(name));
}

/** 錄音要求的獎銜；看不懂的要求當作最高級，寧可擋下也不要誤放。 */
export function requiredLevel(rank: unknown): number {
  const name = text(rank);
  if (!name || name === '公開') return 0;
  if (/鑽石|皇冠|大使/.test(name)) return TOP;
  const level = (RANKS as readonly string[]).indexOf(name);
  return level < 0 ? TOP : level;
}

export const isPublicRank = (rank: unknown) => requiredLevel(rank) === 0;
export const isPlatinumOrAbove = (rank: unknown) => rankLevel(rank) >= RANKS.indexOf('白金');

export type RewardTier = 'platinum' | 'emerald' | 'diamond';
export function rewardTier(rank: unknown): RewardTier | null {
  const level = rankLevel(rank);
  if (level === TOP) return 'diamond';
  if (level >= RANKS.indexOf('翡翠')) return 'emerald';
  return level >= RANKS.indexOf('白金') ? 'platinum' : null;
}
