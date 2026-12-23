import type { Env } from '../core/env';
import { HttpError } from '../core/http';
import { taiwanDayStart } from '../../shared/time';

/**
 * 繁星主站的隕石遊戲。獎勵以 0.01 顆計，累積滿 0.1 顆才會進電池帳本。
 * 隕石的大小由遊戲畫面回報，無法查證，所以用「每日上限」擋住灌水；目前玩家一天最多拿過 31.78 顆。
 */
const REWARDS = [100, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const DAILY_CAP = 5000;
const MIN_INTERVAL = 160;
const APP = 'starryphd';

export async function meteorBalance(env: Env, userId: string) {
  const row = await env.STARRY_ID_DB.prepare(`SELECT (SELECT COALESCE(SUM(deltaUnits),0) FROM battery_transactions WHERE userId=?1) AS units,
    (SELECT COALESCE(SUM(deltaHundredths),0) FROM battery_hundredth_transactions WHERE userId=?1 AND sourceApp='${APP}') AS hundredths`).bind(userId).first();
  const remainder = row.hundredths % 10;
  return { balanceUnits: row.units, remainderHundredths: remainder, lifetimeHundredths: row.hundredths, balance: (row.units * 10 + remainder) / 100 };
}

export async function meteorHit(env: Env, userId: string, targetId: string, sizeLevel: number) {
  const reward = REWARDS[sizeLevel - 1];
  if (!/^[A-Za-z0-9:_-]{8,128}$/.test(targetId)) throw new HttpError(400, '無效的隕石編號');
  if (!reward) throw new HttpError(400, '無效的隕石大小等級');
  const db = env.STARRY_ID_DB;
  const now = Date.now();
  const { today, latest, known } = await db.prepare(`SELECT COALESCE(SUM(CASE WHEN createdAt>=?1 THEN deltaHundredths END),0) AS today,MAX(createdAt) AS latest,
    MAX(uniqueKey=?2) AS known FROM battery_hundredth_transactions WHERE userId=?3 AND sourceApp='${APP}'`).bind(taiwanDayStart(now), `starryphd:meteor:${userId}:${targetId}`, userId).first();
  if (known) return { duplicate: true, added: 0, rewardHundredths: 0 };
  if (now - Number(latest || 0) < MIN_INTERVAL) throw new HttpError(429, '點擊速度太快，請再試一次');
  const amount = Math.min(reward, DAILY_CAP - today);
  if (amount <= 0) return { duplicate: false, capped: true, added: 0, rewardHundredths: 0 };
  const total = `(SELECT COALESCE(SUM(deltaHundredths),0)/10 FROM battery_hundredth_transactions WHERE userId=?1 AND sourceApp='${APP}')
    -(SELECT COALESCE(SUM(deltaUnits),0) FROM battery_transactions WHERE userId=?1 AND type='starry_meteor_reward')`;
  await db.batch([
    db.prepare(`INSERT INTO battery_hundredth_transactions(id,userId,deltaHundredths,sourceApp,sourceId,description,uniqueKey,createdAt) VALUES(?,?,?,'${APP}',?,?,?,?) ON CONFLICT(uniqueKey) DO NOTHING`)
      .bind(crypto.randomUUID(), userId, amount, targetId, `繁星主站・成功爆破隕石 +${(amount / 100).toFixed(2)} 電池`, `starryphd:meteor:${userId}:${targetId}`, now),
    // 累積滿 0.1 顆的部分一次補進正式帳本；差額是從兩邊總和算出來的，重跑也不會多給
    db.prepare(`INSERT INTO battery_transactions(id,userId,deltaUnits,balanceAfterUnits,type,sourceApp,sourceId,description,actorUserId,uniqueKey,createdAt,sourceLabel)
      SELECT ?2,?1,${total},(SELECT COALESCE(SUM(deltaUnits),0) FROM battery_transactions WHERE userId=?1)+${total},'starry_meteor_reward','${APP}',?3,'繁星主站・隕石爆破獎勵',?1,?4,?5,'繁星主站' WHERE ${total}>0`)
      .bind(userId, `meteor-${crypto.randomUUID()}`, targetId, `starryphd:meteor-credit:${userId}:${targetId}`, now),
    db.prepare(`INSERT INTO battery_accounts(userId,balanceUnits,updatedAt) SELECT ?1,COALESCE(SUM(deltaUnits),0),?2 FROM battery_transactions WHERE userId=?1
      ON CONFLICT(userId) DO UPDATE SET balanceUnits=excluded.balanceUnits,updatedAt=excluded.updatedAt`).bind(userId, now)
  ]);
  return { duplicate: false, added: amount / 100, rewardHundredths: amount };
}
