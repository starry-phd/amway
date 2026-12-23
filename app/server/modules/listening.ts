import { z } from 'zod';
import { isStaff } from '../../shared/access';
import { COMPLETE_HEARD, COMPLETE_POSITION, RATES, type HistoryEntry, type Learning, type LearningSummary, type ListenResult } from '../../shared/listening';
import { DEFAULT_CATEGORY } from '../../shared/options';
import { DAY, normalizeDate, taiwanDay } from '../../shared/time';
import { route, type Module } from '../core/api';
import type { Env } from '../core/env';
import { currentGuest } from '../core/guest';
import { forbidden, notFound } from '../core/http';
import { people, unknownPerson } from '../core/members';
import { coverUrls, openPlayable, parseJson } from '../core/tracks';
import { settleRewards } from '../rewards';

const seconds = z.number('播放位置不正確').finite().min(0).max(7 * 86400);
const reportSchema = z.object({ position: seconds, duration: seconds, rate: z.number().positive().max(16), playing: z.boolean(), ago: seconds.default(0) });
type Last = { position: number; duration: number; lastAt: number; playing: number };

const MAX_RATE = Math.max(...RATES);
/** 網路快慢會讓兩次回報的間隔有點誤差，放寬一成。 */
const SLACK = 1.1;
/** 連續播放中的回報不必每次重查權限（要讀很多列）；中斷超過這麼久、或剛好聽完時才再查。 */
const SAME_SITTING = 10 * 60_000;
/** 聽夠了、也播到過結尾，而且還沒記成聽完。 */
const FINISHED = `completedAt IS NULL AND duration>0 AND heard>=duration*${COMPLETE_HEARD} AND furthest>=duration*${COMPLETE_POSITION}`;

/**
 * 兩次回報之間真的聽了幾秒：「經過的時間 × 速度」和「位置前進量」取小的。
 * 拖曳、快轉跳得再遠，時間沒過就不會累計；上次回報時沒在播放，中間也不算。
 */
export function heardBetween(last: Omit<Last, 'duration'> | null, now: { position: number; rate: number; at: number }): number {
  if (!last?.playing) return 0;
  const possible = (now.at - last.lastAt) / 1000 * Math.min(now.rate, MAX_RATE) * SLACK;
  return Math.max(0, Math.min(possible, now.position - last.position));
}

/** 把達到條件的記成聽完，回傳這次才剛聽完的錄音。同時送來兩次也只有一次會成功。 */
async function complete(env: Env, listener: string, at: number, trackIds: string[]): Promise<string[]> {
  const { results } = await env.DB.prepare(`UPDATE listens SET completedAt=?1,progress=100 WHERE listener=?2 AND trackId IN (SELECT value FROM json_each(?3)) AND ${FINISHED} RETURNING trackId`)
    .bind(at, listener, JSON.stringify(trackIds)).all();
  return results.map((row: any) => row.trackId);
}

const result = (row: any): ListenResult => ({ position: row.position, progress: Math.round(row.progress), completed: Boolean(row.completedAt), lastAt: row.lastAt });

const listen = route('POST', '/api/tracks/:id/listen', 'public', { body: reportSchema }, async (context): Promise<ListenResult> => {
  const { env, viewer, body, params } = context;
  const listener = await context.actor();
  const read = () => env.DB.prepare('SELECT position,duration,progress,lastAt,playing,completedAt FROM listens WHERE trackId=? AND listener=?').bind(params.id, listener).first();
  const last = await read();
  const now = Date.now();
  const sentAt = last ? now - body.ago * 1000 : now;
  const ongoing = Boolean(last?.duration) && sentAt - last.lastAt < SAME_SITTING;
  const known = ongoing ? last.duration : Number((await openPlayable(context, params.id)).row.durationSeconds) || 0;
  // 補送的舊回報比已知的還早：不能把進度往回蓋
  if (last && sentAt < last.lastAt - 2000) return result(last);
  const at = Math.max(sentAt, last?.lastAt || 0);

  // 長度以資料庫為準；檔案實際長度差一點沒關係，差很多就不採信
  const duration = ongoing || known && Math.abs(body.duration - known) > known * 0.1 ? known : body.duration || known;
  const position = Math.min(body.position, Math.max(duration, body.duration));
  const heard = heardBetween(last, { position, rate: body.rate, at });

  const saved = await env.DB.prepare(`INSERT INTO listens(trackId,listener,position,duration,progress,opens,firstAt,lastAt,playing,furthest) VALUES(?1,?2,?3,?4,?5,?7,?6,?6,?7,?3)
    ON CONFLICT(trackId,listener) DO UPDATE SET position=?3,duration=?4,progress=CASE WHEN completedAt IS NULL THEN ?5 ELSE 100 END,heard=heard+?8,
      opens=opens+(?7 AND ?6-lastAt>1800000),lastAt=?6,playing=?7,furthest=MAX(furthest,?3) WHERE lastAt=?9
    RETURNING position,progress,lastAt,completedAt,(${FINISHED}) AS finished`)
    .bind(params.id, listener, position, duration, duration ? Math.min(100, position / duration * 100) : 0, at, Number(body.playing), heard, last?.lastAt ?? -1).first();
  // 兩個回報同時到：先到的算，另一個略過，才不會重複累計
  if (!saved) return result(await read());
  if (heard) {
    await env.DB.prepare('INSERT INTO listen_days(listener,day,seconds) VALUES(?,?,?) ON CONFLICT(listener,day) DO UPDATE SET seconds=seconds+excluded.seconds')
      .bind(listener, taiwanDay(at), heard).run();
  }
  if (!saved.finished) return result(saved);
  if (ongoing) await openPlayable(context, params.id);
  if (!(await complete(env, listener, at, [params.id])).length) return result(saved);
  return { ...result({ ...saved, progress: 100, completedAt: at }), reward: viewer ? await settle(env, viewer, [params.id]) : 0 };
});

/** 發獎勵途中出錯，就退回「還沒聽完」，播放器會再送一次，獎勵才不會憑空消失。 */
async function settle(env: Env, viewer: Parameters<typeof settleRewards>[1], trackIds: string[]): Promise<number> {
  try {
    return await settleRewards(env, viewer, trackIds.length === 1 ? trackIds[0] : undefined);
  } catch (error) {
    await env.DB.prepare('UPDATE listens SET completedAt=NULL WHERE listener=? AND trackId IN (SELECT value FROM json_each(?))').bind(viewer.id, JSON.stringify(trackIds)).run();
    throw error;
  }
}

/** 登入後，把這台裝置還是訪客時的收聽紀錄併進會員，訪客那份就刪掉。 */
const claim = route('POST', '/api/listening/claim', 'member', { body: z.object({}) }, async ({ env, request, viewer }) => {
  const guest = await currentGuest(request, env);
  if (!guest) return { merged: 0, reward: 0 };
  const [merged] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO listens(trackId,listener,position,duration,heard,progress,opens,firstAt,lastAt,furthest)
      SELECT trackId,?2,position,duration,heard,progress,opens,firstAt,lastAt,furthest FROM listens WHERE listener=?1
      ON CONFLICT(trackId,listener) DO UPDATE SET
        position=CASE WHEN excluded.lastAt>lastAt THEN excluded.position ELSE position END,
        progress=CASE WHEN completedAt IS NOT NULL THEN 100 WHEN excluded.lastAt>lastAt THEN excluded.progress ELSE progress END,
        heard=heard+excluded.heard,opens=opens+excluded.opens,firstAt=MIN(firstAt,excluded.firstAt),lastAt=MAX(lastAt,excluded.lastAt),furthest=MAX(furthest,excluded.furthest)
      RETURNING trackId`).bind(guest, viewer.id),
    env.DB.prepare(`INSERT INTO listen_days(listener,day,seconds) SELECT ?2,day,seconds FROM listen_days WHERE listener=?1
      ON CONFLICT(listener,day) DO UPDATE SET seconds=seconds+excluded.seconds`).bind(guest, viewer.id),
    env.DB.prepare('DELETE FROM listens WHERE listener=?').bind(guest),
    env.DB.prepare('DELETE FROM listen_days WHERE listener=?').bind(guest)
  ]);
  const completed = merged.results.length ? await complete(env, viewer.id, Date.now(), merged.results.map((row: any) => row.trackId)) : [];
  return { merged: merged.results.length, reward: completed.length ? await settle(env, viewer, completed) : 0 };
});

function summarize(entries: HistoryEntry[], days: { day: string; seconds: number }[], now = Date.now()): Omit<LearningSummary, 'comments' | 'shares'> {
  const secondsOn = new Map(days.map(({ day, seconds }) => [day, seconds]));
  const dayAgo = (n: number) => taiwanDay(now - n * DAY);
  let streak = 0;
  for (let n = secondsOn.has(dayAgo(0)) ? 0 : 1; secondsOn.has(dayAgo(n)); n += 1) streak += 1;
  const counts = new Map<string, number>();
  for (const name of entries.flatMap(entry => entry.categories)) if (name !== DEFAULT_CATEGORY) counts.set(name, (counts.get(name) || 0) + 1);
  const completed = entries.filter(entry => entry.completed).length;
  return {
    completed, unfinished: entries.length - completed, seconds: Math.round(entries.reduce((total, entry) => total + entry.heard, 0)),
    streak, days: days.length, week: [6, 5, 4, 3, 2, 1, 0].map(n => Math.round(secondsOn.get(dayAgo(n)) || 0)),
    topCategories: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 3)
  };
}

async function learningOf(env: Env, id: string): Promise<Learning> {
  const user = await env.DB.prepare('SELECT registerDate,(SELECT COUNT(*) FROM share_events WHERE userId=users.id) AS shares FROM users WHERE id=?').bind(id).first();
  if (!user) throw notFound('這位會員');
  const [person, rows, days, comments] = await Promise.all([
    people(env, [id]),
    env.DB.prepare(`SELECT l.*,t.title,t.speaker,t.speakerRank,t.speakerAvatar,t.categories,
      (SELECT json_group_array(speakerName) FROM (SELECT speakerName FROM track_speakers WHERE trackId=t.id ORDER BY position)) AS speakersJson,
      (SELECT score FROM track_ratings WHERE trackId=t.id AND actor=?1) AS rating
      FROM listens l JOIN tracks t ON t.id=l.trackId WHERE l.listener=?1 AND (l.furthest>=10 OR l.completedAt IS NOT NULL) ORDER BY l.lastAt DESC`).bind(id).all(),
    env.DB.prepare('SELECT day,seconds FROM listen_days WHERE listener=? ORDER BY day DESC').bind(id).all(),
    env.DB.prepare('SELECT trackId,content,replyToId FROM comments WHERE authorId=? ORDER BY createdAt').bind(id).all()
  ]);
  // 每場取最新的一則心得；一次讀完再配對，不必每場都去翻一遍
  const reviews = new Map<string, string>(comments.results.filter((row: any) => !row.replyToId).map((row: any) => [row.trackId, row.content]));
  const entries = rows.results.map((row: any): HistoryEntry => {
    const speakers = parseJson<string[]>(row.speakersJson, []);
    return {
      id: row.trackId, title: String(row.title || '').trim(), speakers: speakers.length ? speakers : [String(row.speaker || '').trim()].filter(Boolean),
      speakerRank: row.speakerRank && row.speakerRank !== '無' ? row.speakerRank : '', ...coverUrls(row.speakerAvatar), categories: parseJson<string[]>(row.categories, []),
      duration: row.duration, position: row.position, progress: Math.round(row.progress), heard: Math.round(row.heard), completed: Boolean(row.completedAt),
      firstAt: row.firstAt, lastAt: row.lastAt, completedAt: row.completedAt || 0, rating: row.rating || 0, comment: reviews.get(row.trackId) || ''
    };
  });
  return {
    person: person.get(id) || unknownPerson(id), joinedOn: normalizeDate(user.registerDate), entries,
    summary: { ...summarize(entries, days.results), comments: comments.results.length, shares: user.shares }
  };
}

export const listening: Module = {
  name: 'listening',
  routes: [
    listen,
    claim,
    /** 自己的學習紀錄；審核員以上可以看其他會員的（匯出學習卡、關心進度用）。 */
    route('GET', '/api/listening', 'member', { query: z.object({ member: z.string().optional() }) }, ({ env, viewer, query }) => {
      const id = query.member || viewer.id;
      if (id !== viewer.id && !isStaff(viewer)) throw forbidden('只能看自己的學習紀錄');
      return learningOf(env, id);
    }),
    /** 清除紀錄只影響自己的進度與統計，已經拿到的電池不會收回，重聽也不會再發一次。 */
    route('DELETE', '/api/listening', 'member', {}, async ({ env, viewer }) => {
      await env.DB.batch(['listens', 'listen_days'].map(table => env.DB.prepare(`DELETE FROM ${table} WHERE listener=?`).bind(viewer.id)));
    }),
    route('DELETE', '/api/listening/:id', 'member', {}, async ({ env, viewer, params }) => {
      await env.DB.prepare('DELETE FROM listens WHERE listener=? AND trackId=?').bind(viewer.id, params.id).run();
    })
  ]
};
