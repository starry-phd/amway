import { answerCostUsd, callUsd, canBeFree, FREE_LIMIT, mostUsd, pointsUsd, routeFor, routes, toPoints, type QaConfig, type Route, type Today } from '../../shared/ai';
import type { Env } from '../core/env';

/**
 * AI 的花費帳（ai_spend）：每五分鐘一列，記用了幾點 Cloudflare 免費額度、問答花了多少錢。
 * 問答預設 0 元，只用免費額度；擁有者打開花錢並設好一天的上限才會花（擁有者 2026-12-24 指定）。
 * 每一題都先用最高金額佔位，問完再換成實際用量，所以同時問很多題也不會超過。
 */
const SLOT = 5 * 60_000, DAY = 86400_000;
/** 一天從台灣早上八點（UTC 零點）算起，和 Cloudflare 的免費額度一樣。 */
const dayStart = (now: number) => now - now % DAY;
const slotOf = (time: number) => time - time % SLOT;
export const SPENT_OUT = '今天的 AI 額度用完了，早上 8 點以後再來', UNKNOWN = '暫時查不到今天的免費額度，請稍後再試';

/** 用量保全最多多久沒更新就不相信它，寧可先不回答。 */
const STALE = 30 * 60_000;
/** Cloudflare 的統計會晚幾分鐘，這段時間改看自己記的帳。 */
const LAG = 10 * 60_000;

/**
 * 整個 Cloudflare 帳號今天用了幾點。用量保全（projects/starry-guard）每五分鐘查一次，存在中央資料庫，這裡只讀。
 * 其他網站也用同一份免費額度，只看自己的帳不夠。since 之後的要再加上自己記的。
 */
async function accountPoints(env: Env, now: number): Promise<{ points: number; since: number } | null> {
  try {
    const { okAt, items } = JSON.parse(await env.STARRY_ID_DB.prepare("SELECT value FROM starryguard_state WHERE name='status'").first('value'));
    const ai = items.find((item: any) => item.id === 'ai');
    if (!(now - okAt < STALE) || ai.unknown || !Number.isFinite(ai.used)) return null;
    return { points: okAt < dayStart(now) ? 0 : ai.used, since: Math.max(dayStart(now), slotOf(okAt - LAG)) };
  } catch (error) {
    console.warn('查不到帳號的 AI 用量', String(error).slice(0, 160));
    return null;
  }
}

export async function spentToday(env: Env, now = Date.now()): Promise<Today> {
  const account = await accountPoints(env, now);
  const own = await env.DB.prepare('SELECT COALESCE(SUM(micros),0) AS micros,COALESCE(SUM(CASE WHEN slot>=?2 THEN points END),0) AS points FROM ai_spend WHERE slot>=?1').bind(dayStart(now), account?.since ?? now).first();
  return { points: account && account.points + own.points, usd: own.micros / 1e6 };
}

/** 這個模型現在能不能用：ChatGPT 要有金鑰，其他的要有 Workers AI。 */
export const modelReady = (env: Env) => (model: string) => Boolean(canBeFree(model) ? env.AI : env.OPENAI_API_KEY?.trim());
export const nextRoute = (env: Env, config: Pick<QaConfig, 'model' | 'dailyUsd'>, today: Today) => routeFor(config, today, modelReady(env));

// ── 佔位與結帳 ──────────────────────────────────────────────────────────────

export type Booking = Route & { slot: number; points: number; micros: number };
/** 檢查和佔位是同一句，同時問很多題也不會超過。 */
const hold = (column: 'points' | 'micros') => `INSERT INTO ai_spend(slot,points,micros) SELECT ?1,?2,?3 WHERE (SELECT COALESCE(SUM(${column}),0) FROM ai_spend WHERE slot>=?4)+${column === 'points' ? '?2' : '?3'}<=?5
  ON CONFLICT(slot) DO UPDATE SET points=points+excluded.points,micros=micros+excluded.micros RETURNING slot`;

/** 替一題佔位，回傳要用哪個模型、花不花錢；今天的額度都用完了就回 null。paying 是 false 時只走免費的。 */
export async function book(env: Env, config: Pick<QaConfig, 'model' | 'dailyUsd'>, paying = true): Promise<Booking | null> {
  const now = Date.now(), slot = slotOf(now), ready = modelReady(env);
  const account = await accountPoints(env, now);
  for (const route of routes(config)) {
    if (!ready(route.model) || (route.free ? !account : !paying)) continue;
    const points = canBeFree(route.model) ? toPoints(mostUsd(route.model)) : 0, micros = route.free ? 0 : Math.round(answerCostUsd(route.model) * 1e6);
    const held = route.free ? env.DB.prepare(hold('points')).bind(slot, points, micros, account!.since, FREE_LIMIT - account!.points)
      : env.DB.prepare(hold('micros')).bind(slot, points, micros, dayStart(now), Math.round(config.dailyUsd * 1e6));
    if (await held.first('slot') !== null) return { ...route, slot, points, micros };
  }
  return null;
}

/** 一題實際用了多少。呼叫之前先記最高的，有回報用量才換成實際的；逾時的呼叫也可能要付錢，就照最高的算。 */
export type Tab = { usd: number; points: number };
export const newTab = (): Tab => ({ usd: 0, points: 0 });
export function charge(tab: Tab, model: string, usd: number) {
  tab.usd += usd;
  if (canBeFree(model)) tab.points += toPoints(usd);
}

/** 把佔位換成實際用量。記不進去就留著佔位，只會少問幾題，不會多花錢。 */
export const settle = (env: Env, { slot, points, micros, free }: Booking, tab: Tab): Promise<unknown> =>
  env.DB.prepare('UPDATE ai_spend SET points=MAX(0,points+?),micros=MAX(0,micros+?) WHERE slot=?').bind(tab.points - points, free ? 0 : Math.ceil(tab.usd * 1e6) - micros, slot).run()
    .catch((error: unknown) => console.warn('AI 用量沒有記到', String(error).slice(0, 160)));

// ── 呼叫 Workers AI ─────────────────────────────────────────────────────────

/** 模型回報的用量換算成美元；沒有回報就是 null。Workers AI 會直接說用了幾點，那就是帳單上的數字。 */
export function usageUsd(model: string, reply: any): number | null {
  if (reply?.usage?.neurons > 0) return pointsUsd(reply.usage.neurons);
  const read = reply?.usage?.prompt_tokens ?? reply?.usage?.input_tokens, write = reply?.usage?.completion_tokens ?? reply?.usage?.output_tokens;
  return Number.isFinite(read) && Number.isFinite(write) ? callUsd(model, read, write) : null;
}

/** 問答以外的工作（轉錄、整理、介紹）用同一份免費額度，也要記帳，問答才知道還剩多少。most 是沒有回報用量時的估計。 */
export async function runWorkersAi(env: Env, model: string, input: any, most: number): Promise<any> {
  let usd = most;
  try {
    const reply = await env.AI.run(model, input);
    usd = usageUsd(model, reply) ?? most;
    return reply;
  } finally {
    try {
      await env.DB.prepare('INSERT INTO ai_spend(slot,points) VALUES(?,?) ON CONFLICT(slot) DO UPDATE SET points=points+excluded.points').bind(slotOf(Date.now()), toPoints(usd)).run();
    } catch (error) { console.warn('AI 用量沒有記到', String(error).slice(0, 160)); }
  }
}
export const messagesUsd = (model: string, messages: { content: string }[], maxTokens: number) => callUsd(model, messages.reduce((sum, message) => sum + message.content.length, 0) * 1.1, maxTokens);
