import { INITIAL_UNITS } from '../../shared/battery';
import { isPlatinumOrAbove } from '../../shared/ranks';
import { APP_ID, type Env } from './env';
import { getSettings } from './settings';
import type { Viewer } from './viewer';

/**
 * 電池帳本：所有增減都從這裡進出。
 * - 扣款、給獎、上限檢查與餘額更新在同一個交易裡完成，不會超扣，也不會重複發放。
 * - uniqueKey 相同只會記一次，重試是安全的。
 */
export type LedgerEntry = {
  /** 中央會員代碼（viewer.centralId）。 */
  account: string;
  units: number;
  type: string;
  /** 同一件事永遠用同一把鑰匙，例如 `track-unlock:<會員>:<錄音>`。 */
  key: string;
  description: string;
  sourceId?: string;
  trackId?: string;
  commentId?: string;
  label?: string;
  actor?: string;
  related?: string;
  /** 同一場錄音、這些類型合計最多給多少；超過只補到上限。 */
  cap?: { units: number; types: string[] };
  /** 其他繁星 App 代為記帳時填它的代碼；鑰匙就不加回聲的前綴。 */
  app?: string;
  /** 同類型一天最多幾筆。 */
  daily?: { count: number; since: number };
  /** 收回已經發出去的獎勵時用：就算花掉了也要扣，餘額會變成負的。 */
  overdraw?: boolean;
};
export type LedgerResult = { status: 'applied' | 'duplicate' | 'insufficient' | 'capped'; units: number; balance: number; id: string };

const fullKey = ({ key, app }: LedgerEntry) => app || key.startsWith('global:') ? key : `${APP_ID}:${key}`;

const refresh = (db: any, account: string) => db.prepare(`INSERT INTO battery_accounts(userId,balanceUnits,updatedAt)
  SELECT ?1,COALESCE(SUM(deltaUnits),0),?2 FROM battery_transactions WHERE userId=?1
  ON CONFLICT(userId) DO UPDATE SET balanceUnits=excluded.balanceUnits,updatedAt=excluded.updatedAt`).bind(account, Date.now());

const openAccount = (db: any, account: string) => db.prepare(`INSERT INTO battery_transactions(id,userId,deltaUnits,balanceAfterUnits,type,sourceApp,sourceId,description,actorUserId,uniqueKey,createdAt)
  SELECT ?1,?2,?3,?3+COALESCE((SELECT SUM(deltaUnits) FROM battery_transactions WHERE userId=?2),0),'initial','starry-id',?2,'會員初始電池','system',?4,?5
  WHERE NOT EXISTS(SELECT 1 FROM battery_transactions WHERE uniqueKey=?4) ON CONFLICT(uniqueKey) DO NOTHING`).bind(`battery-${crypto.randomUUID()}`, account, INITIAL_UNITS, `global:initial:${account}`, Date.now());

/** 一個人只能拿一次的電池，合併帳號時不能變成兩份。 */
const ONCE = "('initial','profile_reward','rank_approval_reward')";
type Owner = { id: string; centralId: string };
/** 明細的鑰匙裡有會員代碼，跟著換成留下的帳號；這樣同一場錄音、同一則心得，合併後也不會再發一次。 */
const RENAMED = 'REPLACE(REPLACE(uniqueKey,?1,?2),?3,?4)';

/** 合併帳號會多出幾單位：不含只能拿一次的，也不含兩邊都有的。花掉的比賺的多就是負的。 */
export const mergeable = async (env: Env, from: Owner, into: Owner): Promise<number> =>
  Number(await env.STARRY_ID_DB.prepare(`SELECT COALESCE(SUM(deltaUnits),0) AS units FROM battery_transactions b WHERE userId=?3 AND type NOT IN ${ONCE}
    AND NOT EXISTS(SELECT 1 FROM battery_transactions o WHERE o.uniqueKey=${RENAMED.replace('uniqueKey', 'b.uniqueKey')})`).bind(from.id, into.id, from.centralId, into.centralId).first('units'));

/** 把電池明細搬到另一個帳號，和其他合併步驟放在同一個交易裡。units 是 mergeable() 的結果。 */
export function moveBatteries(env: Env, from: Owner, into: Owner, units: number) {
  const db = env.STARRY_ID_DB, now = Date.now();
  return [
    db.prepare(`UPDATE OR IGNORE battery_transactions SET uniqueKey=${RENAMED},userId=?4 WHERE userId=?3 AND type NOT IN ${ONCE}`).bind(from.id, into.id, from.centralId, into.centralId),
    // 那個帳號把新會員送的也花掉了：差額補平，留下的帳號不會因為合併變少
    ...(units < 0 ? [db.prepare(`INSERT INTO battery_transactions(id,userId,deltaUnits,balanceAfterUnits,type,sourceApp,description,actorUserId,uniqueKey,createdAt) VALUES(?,?,?,0,'account_merge',?,'合併帳號，補平花掉的電池',?,?,?) ON CONFLICT(uniqueKey) DO NOTHING`)
      .bind(`battery-${crypto.randomUUID()}`, into.centralId, -units, APP_ID, into.centralId, `${APP_ID}:account-merge:${from.centralId}`, now)] : []),
    db.prepare(`UPDATE battery_transactions SET balanceAfterUnits=r.total FROM (SELECT id,SUM(deltaUnits) OVER (ORDER BY createdAt,id) AS total FROM battery_transactions WHERE userId=?) r WHERE battery_transactions.id=r.id`).bind(into.centralId),
    refresh(db, from.centralId), refresh(db, into.centralId)
  ];
}

/** 一次記多筆時，後面的必須等第一筆成功才會記（例如「我扣 5 顆」成功，對方才會加 5 顆）。 */
export async function record(env: Env, ...entries: LedgerEntry[]): Promise<LedgerResult> {
  const db = env.STARRY_ID_DB;
  const now = Date.now();
  const [first] = entries;
  const firstId = `battery-${crypto.randomUUID()}`;
  const accounts = [...new Set(entries.map(entry => entry.account))];
  const statements = accounts.map(account => openAccount(db, account));
  entries.forEach((entry, index) => {
    const capTypes = JSON.stringify(entry.cap?.types || []);
    statements.push(db.prepare(`INSERT INTO battery_transactions(id,userId,deltaUnits,balanceAfterUnits,type,sourceApp,sourceId,description,actorUserId,uniqueKey,createdAt,trackId,commentId,relatedUserId,sourceLabel)
      SELECT ?1,?2,q.amount,q.balance+q.amount,?3,?20,?4,?5,?6,?7,?8,?9,?10,?11,?12 FROM (SELECT
        COALESCE((SELECT SUM(deltaUnits) FROM battery_transactions WHERE userId=?2),0) AS balance,
        CASE WHEN ?14<0 THEN ?13 ELSE MIN(?13,?14-COALESCE((SELECT SUM(deltaUnits) FROM battery_transactions
          WHERE userId=?2 AND trackId=?9 AND deltaUnits>0 AND type IN (SELECT value FROM json_each(?15))),0)) END AS amount) q
      WHERE (?13<0 OR q.amount>0) AND (?13>0 OR ?19 OR q.balance+q.amount>=0)
        AND (?16<0 OR (SELECT COUNT(*) FROM battery_transactions WHERE userId=?2 AND type=?3 AND createdAt>=?17)<?16)
        AND (?18='' OR EXISTS(SELECT 1 FROM battery_transactions WHERE id=?18))
      ON CONFLICT(uniqueKey) DO NOTHING`).bind(
      index ? `battery-${crypto.randomUUID()}` : firstId, entry.account, entry.type, entry.sourceId ?? entry.trackId ?? null, entry.description,
      entry.actor ?? null, fullKey(entry), now + index, entry.trackId ?? null, entry.commentId ?? null, entry.related ?? null, entry.label ?? null,
      Math.round(entry.units), entry.cap ? Math.max(0, entry.cap.units) : -1, capTypes, entry.daily?.count ?? -1, entry.daily?.since ?? 0, index ? firstId : '', entry.overdraw ? 1 : 0, entry.app || APP_ID));
  });
  accounts.forEach(account => statements.push(refresh(db, account)));
  statements.push(
    db.prepare('SELECT id,deltaUnits FROM battery_transactions WHERE uniqueKey=?').bind(fullKey(first)),
    db.prepare('SELECT balanceUnits FROM battery_accounts WHERE userId=?').bind(first.account)
  );
  const results = await db.batch(statements);
  const saved = results.at(-2).results[0];
  const balance = Number(results.at(-1).results[0]?.balanceUnits || 0);
  if (saved?.id === firstId) return { status: 'applied', units: saved.deltaUnits, balance, id: firstId };
  if (saved) return { status: 'duplicate', units: saved.deltaUnits, balance, id: saved.id };
  return { status: first.units < 0 ? 'insufficient' : 'capped', units: 0, balance, id: '' };
}

export async function balanceOf(env: Env, account: string): Promise<number> {
  const units = await env.STARRY_ID_DB.prepare('SELECT balanceUnits FROM battery_accounts WHERE userId=?').bind(account).first('balanceUnits');
  if (units !== null && units !== undefined) return Number(units);
  const results = await env.STARRY_ID_DB.batch([openAccount(env.STARRY_ID_DB, account), refresh(env.STARRY_ID_DB, account),
    env.STARRY_ID_DB.prepare('SELECT balanceUnits FROM battery_accounts WHERE userId=?').bind(account)]);
  return Number(results[2].results[0]?.balanceUnits || 0);
}

/** 互動獎勵。白金以上的會員有加倍，上限也一起加倍。 */
export async function reward(env: Env, viewer: Viewer, entry: Omit<LedgerEntry, 'account'>): Promise<LedgerResult | null> {
  const settings = await getSettings(env);
  const boosted = viewer.rankApproved && isPlatinumOrAbove(viewer.rank);
  const boost = (units: number) => boosted ? Math.round(units * settings.platinum_rank_multiplier_tenths / 10) : units;
  if (boost(entry.units) <= 0) return null;
  return record(env, { ...entry, units: boost(entry.units), cap: entry.cap && { ...entry.cap, units: boost(entry.cap.units) }, account: viewer.centralId });
}
