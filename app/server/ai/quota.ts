import { taiwanDay } from '../../shared/time';
import type { Env } from '../core/env';

/** 每天的 AI 次數，存在 qa_daily（identity 是會員、訪客、全站或某項背景工作）。 */
export const GLOBAL = '__global__';

/** 用掉一次，回傳今天第幾次；額滿就回 null。檢查和加一是同一句，同時送出很多次也不會超過。 */
export const take = (env: Env, identity: string, day: string, limit: number): Promise<number | null> =>
  env.DB.prepare('INSERT INTO qa_daily(identity,day,used) SELECT ?1,?2,1 WHERE ?3>0 ON CONFLICT(identity,day) DO UPDATE SET used=used+1 WHERE used<?3 RETURNING used').bind(identity, day, limit).first('used');
export const giveBack = (env: Env, day: string, ...identities: string[]) =>
  env.DB.prepare('UPDATE qa_daily SET used=MAX(0,used-1) WHERE day=? AND identity IN (SELECT value FROM json_each(?))').bind(day, JSON.stringify(identities)).run();

/** 背景會付費的工作每天最多幾次，額滿就等明天；程式出錯一直重做時，費用也不會失控。 */
const DAILY_JOBS = { __transcripts__: 50, __biographies__: 20, __summaries__: 40 };
type Job = keyof typeof DAILY_JOBS;
export const jobAllowed = async (env: Env, job: Job): Promise<boolean> =>
  Number(await env.DB.prepare('SELECT used FROM qa_daily WHERE identity=? AND day=?').bind(job, taiwanDay()).first('used') || 0) < DAILY_JOBS[job];
export const countJob = (env: Env, job: Job) => take(env, job, taiwanDay(), DAILY_JOBS[job]);
