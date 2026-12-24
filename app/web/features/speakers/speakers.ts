import { plain } from '../../../shared/catalog';
import { SPEAKER_RANKS } from '../../../shared/ranks';
import type { Track } from '../../../shared/types';

/** 拿掉「GAR」加註，才對得到獎章與獎銜順序。 */
export const plainRank = (rank: string) => rank.replace(/^\s*GAR\s*|\s*(GAR)?全球獎銜\s*$/gi, '').trim();
const order = (rank: string) => (SPEAKER_RANKS as readonly string[]).indexOf(plainRank(rank));

export const hours = (seconds: number) => seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} 分鐘` : `${(seconds / 3600).toFixed(1).replace('.0', '')} 小時`;

export type Speaker = {
  name: string;
  rank: string;
  /** 照片取自他的錄音，優先用只有他一個人的那場。 */
  photo: Track;
  tracks: Track[];
  seconds: number;
  rating: number;
  ratingCount: number;
  partners: string[];
};

/** 從錄音清單整理出講師。tracks 是最新的在前。 */
export function groupSpeakers(tracks: Track[]): Speaker[] {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) for (const name of track.speakers) {
    const group = groups.get(name);
    if (group) group.push(track); else groups.set(name, [track]);
  }
  return [...groups].map(([name, own]) => {
    const ratingCount = own.reduce((sum, track) => sum + track.ratingCount, 0);
    return {
      name, tracks: own, ratingCount,
      rank: own.reduce((best, track) => order(track.speakerRank) > order(best) ? track.speakerRank : best, ''),
      photo: own.find(track => track.cover && track.speakers.length === 1) || own.find(track => track.cover) || own[0],
      seconds: own.reduce((sum, track) => sum + track.duration, 0),
      rating: ratingCount ? Math.round(own.reduce((sum, track) => sum + track.rating * track.ratingCount, 0) / ratingCount * 10) / 10 : 0,
      partners: [...new Set(own.flatMap(track => track.speakers))].filter(other => other !== name)
    };
  });
}

export const SPEAKER_SORTS: { value: string; label: string; compare: (a: Speaker, b: Speaker) => number }[] = [
  { value: '', label: '場數最多', compare: (a, b) => b.tracks.length - a.tracks.length || order(b.rank) - order(a.rank) || a.name.localeCompare(b.name, 'zh-Hant') },
  { value: 'rank', label: '獎銜最高', compare: (a, b) => order(b.rank) - order(a.rank) || b.tracks.length - a.tracks.length || a.name.localeCompare(b.name, 'zh-Hant') },
  { value: 'name', label: '照姓名', compare: (a, b) => a.name.localeCompare(b.name, 'zh-Hant') }
];

export function searchSpeakers(speakers: Speaker[], q: string, sort: string): Speaker[] {
  const words = q.split(/\s+/).map(plain);
  return speakers.filter(({ name, rank }) => words.every(word => plain(`${name}\n${rank}`).includes(word)))
    .sort((SPEAKER_SORTS.find(item => item.value === sort) || SPEAKER_SORTS[0]).compare);
}
