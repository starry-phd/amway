import { useQuery } from '@tanstack/react-query';
import type { Learning } from '../../../shared/listening';
import { DAY, taiwanDay } from '../../../shared/time';
import { api, url } from '../../core/api';
import { useMe } from '../../core/query';

/** 學習紀錄；member 是審核員以上查看別人時才給。 */
export const useLearning = (member = '') => {
  const me = useMe();
  return useQuery({ queryKey: ['listening', member || me?.id || ''], queryFn: () => api.get<Learning>(member ? url`/api/listening?member=${member}` : '/api/listening'), enabled: Boolean(me) });
};

/** 3 小時 20 分、45 分鐘 */
export function spent(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  return hours ? `${hours} 小時${rest ? ` ${rest} 分` : ''}` : `${minutes} 分鐘`;
}

const WEEKDAYS = '日一二三四五六';
export const weekday = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
/** 今天、昨天、12 月 3 日 週四 */
export function dayLabel(at: number, now = Date.now()): string {
  const day = taiwanDay(at);
  if (day === taiwanDay(now)) return '今天';
  if (day === taiwanDay(now - DAY)) return '昨天';
  const [year, month, date] = day.split('-').map(Number);
  return `${year === Number(taiwanDay(now).slice(0, 4)) ? '' : `${year} 年 `}${month} 月 ${date} 日　週${weekday(day)}`;
}
