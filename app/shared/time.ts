/** 全站的「今天」「這個月」一律用台灣時間（UTC+8，沒有日光節約）。 */
const OFFSET = 8 * 3600_000;
export const DAY = 86400_000;

export const taiwanDay = (at = Date.now()) => new Date(at + OFFSET).toISOString().slice(0, 10);
export const taiwanMonth = (at = Date.now()) => taiwanDay(at).slice(0, 7);
export const taiwanDayStart = (at = Date.now()) => Date.parse(`${taiwanDay(at)}T00:00:00+08:00`);

/** 錄音長度、播放進度：1:02:03 或 5:07。 */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export const minutesLabel = (seconds: number) => `約 ${Math.max(1, Math.round((Number(seconds) || 0) / 60))} 分鐘`;

/** 剛剛、5 分鐘前、昨天 14:20、3 月 2 日、2025 年 3 月 2 日 */
export function relativeTime(at: number, now = Date.now()): string {
  if (!at) return '';
  const gap = now - at;
  if (gap < 60_000) return '剛剛';
  if (gap < 3600_000) return `${Math.floor(gap / 60_000)} 分鐘前`;
  const time = new Date(at + OFFSET).toISOString();
  const days = Math.round((taiwanDayStart(now) - taiwanDayStart(at)) / DAY);
  if (days === 0) return `${Math.floor(gap / 3600_000)} 小時前`;
  if (days === 1) return `昨天 ${time.slice(11, 16)}`;
  const label = `${Number(time.slice(5, 7))} 月 ${Number(time.slice(8, 10))} 日`;
  return time.slice(0, 4) === taiwanDay(now).slice(0, 4) ? label : `${time.slice(0, 4)} 年 ${label}`;
}

/** 各種舊格式的日期（2026/3/1、2026-03-01T…、毫秒）整理成 2026-03-01；看不懂回空字串。 */
export function normalizeDate(value: unknown): string {
  if (typeof value === 'number' && value > 0) return taiwanDay(value);
  const raw = String(value ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) { const at = Date.parse(raw); return Number.isNaN(at) ? '' : taiwanDay(at); }
  const match = raw.match(/^(\d{4})[-/.年](\d{1,2})(?:[-/.月](\d{1,2}))?/);
  if (!match) return '';
  const [, year, month, day = '1'] = match;
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const at = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== date ? '' : date;
}
