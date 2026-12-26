import type { Env } from '../core/env';

/**
 * 把一個人的收聽紀錄加到另一個人身上，原本那份刪掉。第一條會回傳動到的錄音。
 * finished：對方「聽完」的紀錄算不算。會員合併要算；訪客沒領過獎勵，所以不算，併入後重新判斷才會發。
 */
export const moveListens = (env: Env, from: string, into: string, finished: boolean) => [
  env.DB.prepare(`INSERT INTO listens(trackId,listener,position,duration,heard,progress,opens,firstAt,lastAt,furthest,completedAt)
    SELECT trackId,?2,position,duration,heard,progress,opens,firstAt,lastAt,furthest,${finished ? 'completedAt' : 'NULL'} FROM listens WHERE listener=?1
    ON CONFLICT(trackId,listener) DO UPDATE SET
      position=CASE WHEN excluded.lastAt>lastAt THEN excluded.position ELSE position END,
      progress=CASE WHEN completedAt IS NOT NULL OR excluded.completedAt IS NOT NULL THEN 100 WHEN excluded.lastAt>lastAt THEN excluded.progress ELSE progress END,
      completedAt=CASE WHEN completedAt IS NULL OR excluded.completedAt<completedAt THEN excluded.completedAt ELSE completedAt END,
      heard=heard+excluded.heard,opens=opens+excluded.opens,firstAt=MIN(firstAt,excluded.firstAt),lastAt=MAX(lastAt,excluded.lastAt),furthest=MAX(furthest,excluded.furthest)
    RETURNING trackId`).bind(from, into),
  env.DB.prepare(`INSERT INTO listen_days(listener,day,seconds) SELECT ?2,day,seconds FROM listen_days WHERE listener=?1
    ON CONFLICT(listener,day) DO UPDATE SET seconds=seconds+excluded.seconds`).bind(from, into),
  env.DB.prepare('DELETE FROM listens WHERE listener=?').bind(from),
  env.DB.prepare('DELETE FROM listen_days WHERE listener=?').bind(from)
];
