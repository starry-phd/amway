import type { MemberScore, Rankings, RankPeriod, TrackScore } from '../../../shared/members';
import type { Person, Track } from '../../../shared/types';
import { formatBatteries } from '../../../shared/battery';
import { to } from '../../core/links';
import { groupSpeakers } from '../speakers/speakers';

/** 排行榜上的一列。face 是會員，track 是錄音或講師的照片。 */
export type Row = { id: string; name: string; note: string; value: number; label: string; href?: string; person?: Person; photo?: Track };
export type Board = 'tracks' | 'speakers' | 'members' | 'stats';
type Metric<T> = { key: string; label: string; /** 只有累計、沒有分期間的資料。 */ total?: boolean; value: (item: T) => number; show?: (value: number) => string };

const times = (unit: string) => (value: number) => `${value.toLocaleString()} ${unit}`;
export const hours = (seconds: number) => seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} 分鐘` : `${(Math.round(seconds / 360) / 10).toLocaleString()} 小時`;
const batteries = (value: number) => `${formatBatteries(value)} 顆`;

/** 評分人數太少的不排，不然只有一個人給五星就會是第一名。 */
const MIN_RATINGS = 3;
type Scored = TrackScore & { plays: number; rating: number; ratingCount: number };
const REACTIONS: Metric<Scored>[] = [
  { key: 'plays', label: '播放', total: true, value: item => item.plays, show: times('次') },
  { key: 'rating', label: '評價', total: true, value: item => item.ratingCount >= MIN_RATINGS ? item.rating : 0, show: value => `${value.toFixed(1)} 分` },
  { key: 'likes', label: '讚', value: item => item.likes, show: times('個') },
  { key: 'comments', label: '留言', value: item => item.comments, show: times('則') },
  { key: 'favorites', label: '收藏', value: item => item.favorites, show: times('人') },
  { key: 'finished', label: '聽完', value: item => item.finished, show: times('人') }
];
const MEMBERS: Metric<MemberScore>[] = [
  { key: 'seconds', label: '聽的時間', value: item => item.seconds, show: hours },
  { key: 'finished', label: '聽完', value: item => item.finished, show: times('場') },
  { key: 'comments', label: '心得', value: item => item.comments, show: times('則') },
  { key: 'likes', label: '按讚', value: item => item.likes, show: times('個') },
  { key: 'spent', label: '用掉電池', value: item => item.spent, show: batteries },
  { key: 'earned', label: '拿到電池', value: item => item.earned, show: batteries },
  { key: 'balance', label: '目前電池', total: true, value: item => item.balance, show: batteries }
];

export const metricsOf = (board: Board, period: RankPeriod): { key: string; label: string }[] =>
  (board === 'members' ? MEMBERS : board === 'stats' ? [] : REACTIONS).filter(metric => period === 'all' || !metric.total);

function rank<T>(items: T[], metrics: Metric<T>[], key: string, row: (item: T) => Omit<Row, 'value' | 'label'>): Row[] {
  const metric = metrics.find(item => item.key === key);
  if (!metric) return [];
  return items.map(item => ({ ...row(item), value: metric.value(item), label: (metric.show || String)(metric.value(item)) }))
    .filter(({ value }) => value > 0).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'zh-Hant'));
}

export function rowsFor(board: Board, key: string, { tracks: scores, members }: Rankings, tracks: Track[]): Row[] {
  if (board === 'members') return rank(members, MEMBERS, key, ({ person }) => ({ id: person.id, name: person.name, note: person.rank === '無' ? '' : person.rank, person }));
  const byId = new Map(scores.map(score => [score.id, score]));
  const scored = (track: Track): Scored => ({ ...(byId.get(track.id) || { id: track.id, likes: 0, favorites: 0, comments: 0, finished: 0 }), plays: track.plays, rating: track.rating, ratingCount: track.ratingCount });
  if (board === 'tracks') {
    const all = new Map(tracks.map(track => [track.id, track]));
    return rank(tracks.map(scored), REACTIONS, key, ({ id }) => { const track = all.get(id)!; return { id, name: track.title, note: track.speakers.join('、'), href: to.track(id), photo: track }; });
  }
  const speakers = new Map(groupSpeakers(tracks).map(speaker => [speaker.name, speaker]));
  const totals = [...speakers.values()].map((speaker): Scored => speaker.tracks.map(scored).reduce((sum, item) => ({
    ...sum, plays: sum.plays + item.plays, likes: sum.likes + item.likes, comments: sum.comments + item.comments, favorites: sum.favorites + item.favorites, finished: sum.finished + item.finished
  }), { id: speaker.name, plays: 0, likes: 0, comments: 0, favorites: 0, finished: 0, rating: speaker.rating, ratingCount: speaker.ratingCount }));
  return rank(totals, REACTIONS, key, ({ id }) => { const speaker = speakers.get(id)!; return { id, name: id, note: speaker.rank, href: to.speaker(id), photo: speaker.photo }; });
}

/** 名次：分數相同就同名次。 */
export const placeOf = (rows: Row[], row: Row) => rows.findIndex(({ value }) => value === row.value) + 1;

/** 每個名稱出現幾次，由多到少。 */
export function tally(names: string[]) {
  const counts = new Map<string, number>();
  names.filter(Boolean).forEach(name => counts.set(name, (counts.get(name) || 0) + 1));
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hant'));
}
