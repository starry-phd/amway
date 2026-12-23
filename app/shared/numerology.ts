/** 生日推算：星座、天賦數、命數與九宮格。計算方式沿用既有會員資料，不能更改。 */
export type Numerology = {
  zodiac: string;
  /** 生日八個數字的總和，例如 33。 */
  talentNumber: number;
  /** 天賦數再相加到個位數。 */
  lifeNumber: number;
  /** 出生「日」相加到個位數。 */
  birthdayNumber: number;
  /** 星座在黃道上的順序（牡羊座 1）相加到個位數。 */
  zodiacNumber: number;
  /** 1–9 各出現幾次。 */
  counts: Record<number, number>;
};

// [結束月, 結束日, 星座]，依一年的順序排列
const SIGNS: [number, number, string][] = [
  [1, 19, '摩羯座'], [2, 18, '水瓶座'], [3, 20, '雙魚座'], [4, 19, '牡羊座'], [5, 20, '金牛座'], [6, 21, '雙子座'],
  [7, 22, '巨蟹座'], [8, 22, '獅子座'], [9, 22, '處女座'], [10, 23, '天秤座'], [11, 22, '天蠍座'], [12, 21, '射手座'], [12, 31, '摩羯座']
];
const ORDER = ['牡羊座', '金牛座', '雙子座', '巨蟹座', '獅子座', '處女座', '天秤座', '天蠍座', '射手座', '摩羯座', '水瓶座', '雙魚座'];

const digits = (value: number) => String(value).split('').map(Number);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const single = (value: number): number => value < 10 ? value : single(sum(digits(value)));

/** 接受 2000-01-31、2000/1/31；不存在的日期回 null。 */
export function parseBirthday(value: string | null | undefined): string | null {
  const match = /^(\d{4})[-/]?(\d{1,2})[-/]?(\d{1,2})$/.exec(String(value || '').trim());
  if (!match) return null;
  const iso = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function numerology(birthday: string | null | undefined): Numerology | null {
  const iso = parseBirthday(birthday);
  if (!iso) return null;
  const [, month, day] = iso.split('-').map(Number);
  const all = iso.replace(/-/g, '').split('').map(Number);
  const zodiac = SIGNS.find(([m, d]) => month < m || month === m && day <= d)![2];
  const talentNumber = sum(all);
  return {
    zodiac, talentNumber, lifeNumber: single(talentNumber), birthdayNumber: single(day), zodiacNumber: single(ORDER.indexOf(zodiac) + 1),
    counts: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, all.filter(value => value === i + 1).length]))
  };
}
