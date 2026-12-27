/** 四種登入方式。一位會員可以全部連結，不論用哪一種登入，都是同一個帳號、同一份紀錄。 */
export const WAYS = ['google', 'line', 'apple', 'hglobal'] as const;
export type Way = typeof WAYS[number];
export const WAY_NAMES: Record<Way, string> = { google: 'Google', line: 'LINE', apple: 'Apple', hglobal: '寰宇帳號' };

/** 只有 Google 會給信箱，但會員資料表的信箱必填又不能重複，所以其他方式放每人不同的代用值。.invalid 是保留給假網址的，永遠寄不到。 */
export const standInEmail = (way: Way, subject: string) => `${subject}@${way}.invalid`;
/** 給人看或給別的程式用的信箱：代用值一律當作沒有信箱。 */
export const realEmail = (email: unknown) => { const text = String(email || ''); return text.trim().toLowerCase().endsWith('.invalid') ? '' : text; };

/** 對方沒有給名字時先用這個，之後有名字了再補上。 */
export const NAMELESS: Record<Way, string> = { google: 'Google 會員', line: 'LINE 會員', apple: 'Apple 會員', hglobal: '寰宇會員' };

/** 兩個帳號都登入證明過是同一個人，問他要不要合併時給他看的內容。 */
export type MergeSide = { name: string; avatar: string; batteries: number; listens: number; logins: Way[] };
export type MergeOffer = { way: Way; /** 會員中心說的：以前用過的另一個編號 */ confirmed: boolean; keep: MergeSide; gone: MergeSide; /** 會搬過去幾顆電池：不含新會員送的、填資料送的，那些一個人只能拿一次 */ moving: number };
