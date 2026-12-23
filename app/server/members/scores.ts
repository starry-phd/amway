import { toBatteries } from '../../shared/battery';
import type { MemberScore, PeopleStats, RankPeriod, Rankings, Tally, TrackScore } from '../../shared/members';
import { RESIDENCES } from '../../shared/options';
import { RANKS } from '../../shared/ranks';
import { DAY, taiwanDay, taiwanDayStart } from '../../shared/time';
import type { Background, Env } from '../core/env';
import { HttpError } from '../core/http';
import { people } from '../core/members';

/**
 * 排行榜要讀完整的按讚、留言、收聽和電池紀錄，而 D1 照讀到的列數收費，所以一次算好三種期間存起來給大家看：
 * 有人打開、而且上次是一小時以前算的，才在背景重算。沒有人看就不會算，再多人看也是一小時一次。
 */
const KEEP = 3600_000;
/** 算失敗也要等五分鐘才能再試，不會一直重來。 */
const RETRY = 5 * 60_000;
const WHOLE = '/* 整表：排行榜，有人看時一小時最多算一次，結果存在 ranking_snapshots */';

const monthStart = (now: number) => Date.parse(`${taiwanDay(now).slice(0, 7)}-01T00:00:00+08:00`);
/** 一週從星期一開始。 */
const weekStart = (now: number) => taiwanDayStart(now) - (new Date(`${taiwanDay(now)}T00:00:00Z`).getUTCDay() + 6) % 7 * DAY;

const PERIODS: RankPeriod[] = ['all', 'month', 'week'];
export const METRICS = ['seconds', 'finished', 'comments', 'likes', 'spent', 'earned', 'balance'] as const;
type Metric = (typeof METRICS)[number];
type Snapshots = Record<RankPeriod, Rankings> & { people: PeopleStats };

/** 每張表讀一次就算出三種期間。by 前面的 + 是照表讀一遍再分組；照索引分組反而每一列要讀兩次。 */
const grouped = (table: string, by: string, at: string) => `SELECT ${by} AS id,COUNT(*) AS "all",SUM(${at}>=?1) AS month,SUM(${at}>=?2) AS week FROM ${table} GROUP BY +${by} ${WHOLE}`;

async function compute(env: Env, now: number): Promise<Snapshots> {
  const since = [monthStart(now), weekStart(now)];
  const [db, central] = [env.DB, env.STARRY_ID_DB];
  const read = (table: string, by: string, at: string) => db.prepare(grouped(table, by, at)).bind(...since);
  const battery = (column: string, sign: string) => [['all', ''], ['month', 'AND createdAt>=?1'], ['week', 'AND createdAt>=?2']]
    .map(([period, when]) => `ABS(SUM(CASE WHEN deltaUnits${sign}0 ${when} THEN deltaUnits END)) AS ${column}_${period}`).join(',');
  const [[users, trackLikes, memberLikes, trackFavorites, trackComments, memberComments, trackListens, memberListens, days], [accounts, batteries, profiles]]: any[][][] = (await Promise.all([
    db.batch([
      db.prepare('SELECT id FROM users WHERE COALESCE(isBlocked,0)=0'),
      read('track_likes', 'trackId', 'createdAt'), read('track_likes', 'actor', 'createdAt'), read('track_favorites', 'trackId', 'createdAt'),
      read('comments', 'trackId', 'createdAt'), read('comments', 'authorId', 'createdAt'), read('listens WHERE completedAt IS NOT NULL', 'trackId', 'completedAt'),
      db.prepare(`SELECT listener AS id,COUNT(completedAt) AS "all",SUM(completedAt>=?1) AS month,SUM(completedAt>=?2) AS week,SUM(heard) AS heard FROM listens GROUP BY +listener ${WHOLE}`).bind(...since),
      db.prepare('SELECT listener AS id,SUM(CASE WHEN day>=?1 THEN seconds END) AS month,SUM(CASE WHEN day>=?2 THEN seconds END) AS week FROM listen_days WHERE day>=MIN(?1,?2) GROUP BY +listener').bind(...since.map(taiwanDay))
    ]),
    central.batch([
      central.prepare("SELECT l.sourceUserId AS id,l.userId,a.balanceUnits FROM legacy_links l LEFT JOIN battery_accounts a ON a.userId=l.userId WHERE l.sourceApp='echostars'"),
      central.prepare(`SELECT userId,${battery('earned', '>')},${battery('spent', '<')} FROM battery_transactions WHERE type NOT IN ('initial','balance_correction') GROUP BY +userId ${WHOLE}`).bind(...since),
      central.prepare(`SELECT CASE WHEN p.rankApproved=1 THEN p.approvedRank ELSE '無' END AS rank,p.center,p.residence,p.joinReason,p.stayReason,p.zodiac,p.lifeNumber
        FROM legacy_links l JOIN users u ON u.id=l.userId AND u.status='active' JOIN profiles p ON p.userId=l.userId WHERE l.sourceApp='echostars'`)
    ])
  ])).map(results => results.map((result: any) => result.results));

  const members = new Map<string, Record<RankPeriod, Omit<MemberScore, 'person'>>>(users.map(({ id }) => {
    const blank = () => ({ seconds: 0, finished: 0, comments: 0, likes: 0, spent: 0, earned: 0, balance: 0 });
    return [id, { all: blank(), month: blank(), week: blank() }];
  }));
  const tracks: Record<RankPeriod, Map<string, TrackScore>> = { all: new Map(), month: new Map(), week: new Map() };
  const each = (rows: any[], add: (period: RankPeriod, id: string, amount: number) => void) => rows.forEach(row => PERIODS.forEach(period => { if (row[period]) add(period, row.id, row[period]); }));
  const forTracks = (metric: keyof Omit<TrackScore, 'id'>, rows: any[]) => each(rows, (period, id, amount) =>
    tracks[period].set(id, { likes: 0, favorites: 0, comments: 0, finished: 0, ...tracks[period].get(id), id, [metric]: amount }));
  const forMembers = (metric: Metric, rows: any[]) => each(rows, (period, id, amount) => { const member = members.get(id); if (member) member[period][metric] = amount; });
  forTracks('likes', trackLikes); forTracks('favorites', trackFavorites); forTracks('comments', trackComments); forTracks('finished', trackListens);
  forMembers('likes', memberLikes); forMembers('comments', memberComments); forMembers('finished', memberListens);
  // 每天聽多久是新版才開始記的，所以「全部」用每場錄音的累計
  forMembers('seconds', memberListens.map(({ id, heard }) => ({ id, all: Math.round(heard) }))); forMembers('seconds', days);
  const unitsOf = new Map(batteries.map(row => [row.userId, row]));
  for (const { id, userId, balanceUnits } of accounts) for (const period of PERIODS) {
    const member = members.get(id);
    const units = unitsOf.get(userId);
    if (member) Object.assign(member[period], { balance: toBatteries(balanceUnits), earned: toBatteries(units?.[`earned_${period}`]), spent: toBatteries(units?.[`spent_${period}`]) });
  }

  const faces = await people(env, members.keys());
  const rankings = (period: RankPeriod): Rankings => ({
    tracks: [...tracks[period].values()],
    members: [...members].flatMap(([id, { [period]: score }]): MemberScore[] => faces.has(id) && METRICS.some(metric => score[metric] > 0) ? [{ person: faces.get(id)!, ...score }] : [])
  });
  return { all: rankings('all'), month: rankings('month'), week: rankings('week'), people: peopleStats(profiles) };
}

/** 只留下人數，不含任何人的資料。 */
function peopleStats(rows: any[]): PeopleStats {
  const tally = (column: string, order: readonly string[] = []): Tally[] => {
    const counts = new Map<string, number>();
    for (const row of rows) { const name = String(row[column] ?? '').trim(); if (name) counts.set(name, (counts.get(name) || 0) + 1); }
    const place = (name: string) => order.indexOf(name) < 0 ? order.length : order.indexOf(name);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => place(a.name) - place(b.name) || b.count - a.count);
  };
  return {
    total: rows.length,
    groups: [
      { title: '獎銜', items: tally('rank', [...RANKS].reverse()) }, { title: '直銷商中心', items: tally('center') }, { title: '居住地', items: tally('residence', RESIDENCES) },
      { title: '初次認識安麗的方式', items: tally('joinReason') }, { title: '留在安麗的原因', items: tally('stayReason') },
      { title: '星座', items: tally('zodiac') }, { title: '命數', items: tally('lifeNumber', ['1', '2', '3', '4', '5', '6', '7', '8', '9']).map(item => ({ ...item, name: `命數 ${item.name}` })) }
    ].filter(({ items }) => items.length)
  };
}

async function refresh(env: Env, now: number) {
  const snapshots = await compute(env, now);
  await env.DB.batch(Object.entries(snapshots).map(([id, data]) => env.DB.prepare(`INSERT INTO ranking_snapshots(id,data,at) VALUES(?,?,?)
    ON CONFLICT(id) DO UPDATE SET data=excluded.data,at=excluded.at`).bind(id, JSON.stringify(data), now)));
}

/** 讀算好的結果。過了一小時先給舊的、同時在背景更新；已經換週、換月或放超過一天，就等新的算好再給。 */
export async function snapshot<K extends keyof Snapshots>(env: Env, background: Background, id: K): Promise<{ data: Snapshots[K]; at: number }> {
  const now = Date.now();
  const read = () => env.DB.prepare('SELECT data,at FROM ranking_snapshots WHERE id=?').bind(id).first();
  let row = await read();
  const usable = row && row.at >= Math.max(now - DAY, monthStart(now), weekStart(now));
  if (!usable || row.at < now - KEEP) {
    // 同時很多人打開也只有一個人負責算
    const mine = await env.DB.prepare("UPDATE ranking_snapshots SET at=?1 WHERE id='claim' AND at<=?1-?2 RETURNING id").bind(now, RETRY).first();
    if (mine && usable) background.waitUntil(refresh(env, now));
    else if (mine) { await refresh(env, now); row = await read(); }
  }
  if (!row) throw new HttpError(503, '排行榜正在計算，請稍等一下再打開');
  return { data: JSON.parse(row.data), at: row.at };
}
