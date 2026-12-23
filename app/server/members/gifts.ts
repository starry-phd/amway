import { formatBatteries, toBatteries, toUnits } from '../../shared/battery';
import { isPlatinumOrAbove } from '../../shared/ranks';
import type { Person } from '../../shared/types';
import type { Env } from '../core/env';
import { HttpError, forbidden } from '../core/http';
import { record } from '../core/ledger';
import { centralIdFor, people } from '../core/members';
import { notify } from '../core/notify';
import type { Viewer } from '../core/viewer';
import { downlines } from './uplines';

export const canGift = (viewer: Viewer) => viewer.role === 'owner' || viewer.rankApproved && isPlatinumOrAbove(viewer.rank);

export async function giftTargets(env: Env, viewer: Viewer): Promise<Person[]> {
  if (!canGift(viewer)) throw forbidden('白金以上並且審核通過，才能送電池給下線');
  if (viewer.role !== 'owner') return (await downlines(env, viewer.centralId)).map(({ person }) => person);
  const { results } = await env.DB.prepare('SELECT id FROM users WHERE COALESCE(isBlocked,0)=0 AND id<>?').bind(viewer.id).all();
  return [...(await people(env, results.map((row: any) => row.id))).values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

/** 確認這一位可不可以送，不用讀出整份名單。 */
async function giftTarget(env: Env, viewer: Viewer, id: string): Promise<{ person: Person; account: string }> {
  const denied = forbidden(viewer.role === 'owner' ? '找不到這位會員' : '只能送給自己的下線');
  const user = canGift(viewer) && id !== viewer.id && await env.DB.prepare('SELECT * FROM users WHERE id=? AND COALESCE(isBlocked,0)=0').bind(id).first();
  if (!user) throw denied;
  const account = await centralIdFor(env, user);
  const person = viewer.role === 'owner' ? (await people(env, [id])).get(id) : (await downlines(env, viewer.centralId, account)).find(line => line.person.id === id)?.person;
  if (!person) throw denied;
  return { person, account };
}

type Gift = { to: string; amount: number; reason: string; operationId: string };

/** 扣自己、給對方在同一個交易裡；同一個 operationId 重送只會送一次。 */
export async function sendGift(env: Env, viewer: Viewer, { to, amount, reason, operationId }: Gift): Promise<{ balance: number }> {
  const { person: target, account } = await giftTarget(env, viewer, to);
  const units = toUnits(amount);
  const shared = { sourceId: operationId, actor: viewer.centralId };
  const credit = { ...shared, account, units, type: 'manual_grant', key: `manual-grant:${viewer.id}:${operationId}`, related: viewer.centralId, description: `${viewer.name}送給你：${reason}` };
  const debit = { ...shared, account: viewer.centralId, units: -units, type: 'manual_grant_debit', key: `manual-grant-debit:${viewer.id}:${operationId}`, related: account, description: `送給${target.name}：${reason}` };
  const free = viewer.role === 'owner';
  const result = await record(env, ...free ? [credit] : [debit, credit]);
  if (result.status === 'insufficient') throw new HttpError(402, `電池不夠，你目前有 ${formatBatteries(toBatteries(result.balance))} 顆`, 'NOT_ENOUGH_BATTERIES');
  if (result.status === 'duplicate') {
    const saved = await env.STARRY_ID_DB.prepare('SELECT userId,relatedUserId,deltaUnits FROM battery_transactions WHERE id=?').bind(result.id).first();
    if (Math.abs(saved.deltaUnits) !== units || (free ? saved.userId : saved.relatedUserId) !== account) throw new HttpError(409, '這次送出的內容和剛才不同，請關閉視窗後重新操作');
  }
  await notify(env, {
    userId: to, type: 'battery_grant', title: '收到電池', message: `${viewer.name}送你 ${formatBatteries(amount)} 顆電池：${reason}`, link: '/battery', sourceId: `gift:${viewer.id}:${operationId}`
  });
  return { balance: free ? 0 : toBatteries(result.balance) };
}
