import type { Track } from '../../../shared/types';

/** 「第 3 集」「EP12」「第三集」都讀得出順序；讀不出來回 0。 */
const CHINESE = '零一二三四五六七八九';
export function episode(text: string): number {
  const digits = text.match(/\d+/);
  if (digits) return Number(digits[0]);
  const [, tens, ones] = text.match(/([一二三四五六七八九]?十)?([一二三四五六七八九])?(?=[集場章回堂講]|$)/) || [];
  return (tens ? (CHINESE.indexOf(tens[0]) > 0 ? CHINESE.indexOf(tens[0]) : 1) * 10 : 0) + (ones ? CHINESE.indexOf(ones) : 0);
}

/** 同系列照集數排；沒有填集數的照演講日期，再照上架日期。 */
export function seriesOf(tracks: Track[], track: Track): Track[] {
  if (!track.series) return [];
  const when = (item: Track) => item.speechDate || item.uploadDate;
  return tracks.filter(item => item.series === track.series).sort((a, b) =>
    (episode(a.seriesOrder) || 1e6) - (episode(b.seriesOrder) || 1e6) || when(a).localeCompare(when(b)) || a.id.localeCompare(b.id));
}
