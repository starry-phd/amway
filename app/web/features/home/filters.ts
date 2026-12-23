import { plain } from '../../../shared/catalog';
import { RANKS, SPEAKER_RANKS } from '../../../shared/ranks';
import type { Track } from '../../../shared/types';
import { plainRank } from '../speakers/speakers';

/** 首頁的搜尋、分類、篩選、排序。全部存在網址裡，空字串代表沒有限制。 */
export type Filters = {
  q: string; cat: string; sort: string;
  speaker: string; badge: string; rank: string; series: string; battery: string; length: string; heard: string; playable: string; fav: string;
  kw: string[];
};
const NONE: Filters = { q: '', cat: '', sort: '', speaker: '', badge: '', rank: '', series: '', battery: '', length: '', heard: '', playable: '', fav: '', kw: [] };
export type FilterKey = keyof Filters;

export function readFilters(params: URLSearchParams): Filters {
  const read = Object.fromEntries((Object.keys(NONE) as FilterKey[]).map(key => [key, key === 'kw' ? params.getAll(key) : params.get(key) || '']));
  return read as Filters;
}
export function writeFilters(filters: Partial<Filters>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) for (const item of [value].flat()) if (item) params.append(key, item);
  return params;
}
/** 帶條件的首頁網址，例如 homeLink({ kw: ['夢想'] })、homeLink({ badge: '鑽石' })。 */
export const homeLink = (filters: Partial<Filters>) => `/?${writeFilters(filters)}`;

type Option = { value: string; label: string; test: (track: Track) => boolean };
const minutes = (from: number, to = Infinity) => (track: Track) => track.duration > from * 60 && track.duration <= to * 60;
export const LENGTHS: Option[] = [
  { value: '30', label: '30 分鐘內', test: track => track.duration <= 1800 },
  { value: '60', label: '30–60 分鐘', test: minutes(30, 60) },
  { value: '90', label: '60–90 分鐘', test: minutes(60, 90) },
  { value: 'long', label: '90 分鐘以上', test: minutes(90) }
];
export const HEARD: Option[] = [
  { value: 'new', label: '還沒聽過', test: track => !track.listen },
  { value: 'part', label: '聽到一半', test: track => Boolean(track.listen && !track.listen.completed) },
  { value: 'done', label: '聽完了', test: track => Boolean(track.listen?.completed) }
];
export const BATTERY: Option[] = [
  { value: 'free', label: '不用電池', test: track => !track.unlockCost },
  { value: 'locked', label: '要用電池解鎖', test: track => track.unlockCost > 0 && track.access !== 'play' },
  { value: 'unlocked', label: '已解鎖', test: track => track.unlockCost > 0 && track.access === 'play' }
];

export const SORTS: { value: string; label: string; compare?: (a: Track, b: Track) => number }[] = [
  { value: '', label: '最新上架' },
  // 播放數很快就拉開差距，讚比較少見，所以一個讚抵五次播放
  { value: 'hot', label: '最熱門', compare: (a, b) => b.plays + b.likes * 5 - a.plays - a.likes * 5 },
  { value: 'rating', label: '評價最高', compare: (a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount },
  { value: 'comments', label: '心得最多', compare: (a, b) => b.comments - a.comments },
  { value: 'speaker', label: '講師姓名', compare: (a, b) => a.speakers.join().localeCompare(b.speakers.join(), 'zh-Hant') },
  { value: 'old', label: '最早上架' }
];

const texts = new WeakMap<Track, string>();
function searchText(track: Track) {
  let text = texts.get(track);
  if (text === undefined) texts.set(track, text = [track.title, ...track.speakers, track.speakerRank, track.series, ...track.keywords, ...track.categories].map(plain).join('\n'));
  return text;
}

const chosen = (options: Option[], value: string, track: Track) => options.find(option => option.value === value)?.test(track) ?? true;

export function matches(track: Track, filters: Filters): boolean {
  return filters.q.split(/\s+/).every(word => searchText(track).includes(plain(word)))
    && (!filters.cat || track.categories.includes(filters.cat))
    && (!filters.speaker || track.speakers.includes(filters.speaker))
    && (!filters.badge || plainRank(track.speakerRank) === filters.badge)
    && (!filters.rank || track.requiredRank === filters.rank)
    && (!filters.series || track.series === filters.series)
    && chosen(BATTERY, filters.battery, track) && chosen(LENGTHS, filters.length, track) && chosen(HEARD, filters.heard, track)
    && (!filters.playable || track.access === 'play')
    && (!filters.fav || track.favorited)
    && filters.kw.every(keyword => track.keywords.includes(keyword));
}

/** tracks 是伺服器給的順序（最新的在前）。 */
export function searchTracks(tracks: Track[], filters: Filters): Track[] {
  const found = tracks.filter(track => matches(track, filters));
  const compare = SORTS.find(sort => sort.value === filters.sort)?.compare;
  if (filters.sort === 'old') found.reverse();
  if (compare) found.sort(compare);
  // 私密錄音從清單打不開，一律排在最後
  return [...found.filter(track => track.access !== 'vip'), ...found.filter(track => track.access === 'vip')];
}

type Facet = { value: string; label: string };
function tally(tracks: Track[], values: (track: Track) => string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const track of tracks) for (const value of new Set(values(track))) if (value) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts];
}
const facet = (counts: [string, number][], compare: (a: [string, number], b: [string, number]) => number): Facet[] =>
  counts.sort(compare).map(([value, count]) => ({ value, label: `${value}（${count}）` }));
const byCount = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant');
const byRank = (ranks: readonly string[]) => (a: [string, number], b: [string, number]) => ranks.indexOf(a[0]) - ranks.indexOf(b[0]);

/** 篩選視窗的選項，只列出清單裡真的有的。 */
export const facets = (tracks: Track[]) => ({
  speakers: facet(tally(tracks, track => track.speakers), (a, b) => a[0].localeCompare(b[0], 'zh-Hant')),
  badges: facet(tally(tracks, track => [plainRank(track.speakerRank)]), byRank([...SPEAKER_RANKS].reverse())),
  ranks: facet(tally(tracks, track => [track.requiredRank]), byRank(RANKS)).map(item => item.value === '無' ? { ...item, label: item.label.replace('無', '公開') } : item),
  series: facet(tally(tracks, track => [track.series]), byCount)
});
/** 在目前條件下還選得到的關鍵字；已選的一定留著，才取消得掉。 */
export function keywordChoices(tracks: Track[], filters: Filters): [string, number][] {
  const counts = tally(tracks.filter(track => matches(track, filters)), track => track.keywords).sort(byCount);
  return [...filters.kw.filter(keyword => !counts.some(([name]) => name === keyword)).map((name): [string, number] => [name, 0]), ...counts];
}

/** 顯示成可以單獨取消的標籤。 */
export function activeFilters(filters: Filters): { label: string; clear: Partial<Filters> }[] {
  const label = (options: Option[], value: string) => options.find(option => option.value === value)?.label || '';
  const list: [FilterKey, string][] = [
    ['speaker', filters.speaker], ['badge', filters.badge && `${filters.badge}講師`], ['rank', filters.rank && (filters.rank === '無' ? '公開錄音' : `${filters.rank}以上可聽`)], ['series', filters.series],
    ['battery', label(BATTERY, filters.battery)], ['length', label(LENGTHS, filters.length)], ['heard', label(HEARD, filters.heard)], ['playable', filters.playable && '現在能聽'], ['fav', filters.fav && '我的收藏']
  ];
  return [
    ...list.filter(([, text]) => text).map(([key, text]) => ({ label: text, clear: { [key]: '' } })),
    ...filters.kw.map(keyword => ({ label: `#${keyword}`, clear: { kw: filters.kw.filter(item => item !== keyword) } }))
  ];
}
