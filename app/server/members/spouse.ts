import { APP_ID, type Env } from '../core/env';
import { rateLimit } from '../core/guest';
import { HttpError, isUniqueError } from '../core/http';
import { people } from '../core/members';
import { notify } from '../core/notify';
import type { Viewer } from '../core/viewer';
import type { Spouse } from '../../shared/members';
import { DAY } from '../../shared/time';
import { audit } from './audit';

/**
 * 夫妻共同經營（同一個直銷商編號）。
 * 邀請時先佔住兩個人的位子（spouse_slots 一人一列），所以一個人同時只會有一段關係；對方在自己的帳號確認後才生效。
 */
export type SpouseLink = { id: string; active: boolean; requestedByMe: boolean; partner: string };

export async function spouseLink(env: Env, centralId: string): Promise<SpouseLink | null> {
  const row = await env.STARRY_ID_DB.prepare(`SELECT * FROM spouse_links WHERE (userA=?1 OR userB=?1) AND status IN ('active','unlink_pending','pending')
    ORDER BY status='pending',updatedAt DESC LIMIT 1`).bind(centralId).first();
  return row && { id: row.id, active: row.status !== 'pending', requestedByMe: row.requestedBy === centralId, partner: row.userA === centralId ? row.userB : row.userA };
}

export const echoIdOf = (env: Env, centralId: string): Promise<string | null> =>
  env.STARRY_ID_DB.prepare('SELECT sourceUserId FROM legacy_links WHERE sourceApp=? AND userId=? ORDER BY importedAt LIMIT 1').bind(APP_ID, centralId).first('sourceUserId');

const dealerIdOf = async (env: Env, centralId: string): Promise<string> =>
  await env.STARRY_ID_DB.prepare('SELECT amwayId FROM profiles WHERE userId=?').bind(centralId).first('amwayId') || '';

export async function mySpouse(env: Env, viewer: Viewer): Promise<Spouse | null> {
  const link = await spouseLink(env, viewer.centralId);
  if (!link) return null;
  if (!link.active && link.requestedByMe) return { status: 'sent', person: null };
  const id = await echoIdOf(env, link.partner);
  return { status: link.active ? 'active' : 'received', person: id && (await people(env, [id])).get(id) || null };
}

async function tell(env: Env, centralId: string, title: string, message: string, sourceId?: string) {
  const userId = await echoIdOf(env, centralId);
  if (userId) await notify(env, { userId, type: 'spouse', title, message, link: '/me/team', sourceId });
}

/** 其他還在使用這個編號的會員。 */
const holders = async (env: Env, dealerId: string, except: string[]): Promise<string[]> =>
  (await env.STARRY_ID_DB.prepare(`SELECT p.userId FROM profiles p JOIN users u ON u.id=p.userId AND u.status='active' WHERE p.amwayId=? AND p.userId NOT IN (SELECT value FROM json_each(?))`)
    .bind(dealerId, JSON.stringify(except)).all()).results.map((row: any) => row.userId);

export async function requestSpouse(env: Env, viewer: Viewer, dealerId: string) {
  if (await spouseLink(env, viewer.centralId)) throw new HttpError(409, '你已經有共同經營者，或有等待確認的邀請');
  await rateLimit(env, `spouse:${viewer.id}`, 5, DAY / 1000, '今天送出的邀請太多，請明天再試');
  const found = await holders(env, dealerId, [viewer.centralId]);
  if (found.length !== 1 || await spouseLink(env, found[0])) throw new HttpError(409, '這個編號目前不能送出邀請，請確認編號，或聯絡管理員');
  const db = env.STARRY_ID_DB;
  const id = crypto.randomUUID();
  const now = Date.now();
  const [userA, userB] = [viewer.centralId, found[0]].sort();
  try {
    await db.batch([
      db.prepare("INSERT INTO spouse_links(id,userA,userB,status,requestedBy,createdAt,updatedAt) VALUES(?,?,?,'pending',?,?,?)").bind(id, userA, userB, viewer.centralId, now, now),
      ...[userA, userB].map(user => db.prepare('INSERT INTO spouse_slots(userId,linkId) VALUES(?,?)').bind(user, id))
    ]);
  } catch (error) {
    if (isUniqueError(error)) throw new HttpError(409, '你或對方已經有等待確認的邀請');
    throw error;
  }
  await tell(env, found[0], '夫妻共同經營邀請', `${viewer.name}想和你共同經營同一個直銷商編號，請確認。`, `spouse-request:${id}`);
}

const removeLink = (env: Env, viewer: Viewer, { id, partner }: SpouseLink) => [
  env.STARRY_ID_DB.prepare('DELETE FROM spouse_slots WHERE userId IN (?,?) AND linkId=?').bind(viewer.centralId, partner, id),
  env.STARRY_ID_DB.prepare('DELETE FROM spouse_links WHERE id=?').bind(id)
];

/** 對方同意或拒絕；邀請的人不能自己按同意。 */
export async function answerSpouse(env: Env, viewer: Viewer, accept: boolean) {
  const link = await spouseLink(env, viewer.centralId);
  if (!link || link.active || link.requestedByMe) throw new HttpError(404, '沒有等你確認的邀請');
  if (!accept) {
    await env.STARRY_ID_DB.batch(removeLink(env, viewer, link));
    return tell(env, link.partner, '夫妻共同經營邀請沒有成立', '對方沒有同意這次的邀請。', `spouse-answer:${link.id}`);
  }
  const dealerId = await dealerIdOf(env, viewer.centralId);
  if (!/^\d+$/.test(dealerId)) throw new HttpError(409, '你的資料裡沒有直銷商編號，不能確認共同經營');
  if ((await holders(env, dealerId, [viewer.centralId, link.partner])).length) throw new HttpError(409, '這個編號還有第三位會員使用，請聯絡管理員');
  const db = env.STARRY_ID_DB;
  const before = await dealerIdOf(env, link.partner);
  const stillActive = "EXISTS(SELECT 1 FROM spouse_links WHERE id=? AND status='active')";
  const [changed] = await db.batch([
    db.prepare("UPDATE spouse_links SET status='active',updatedAt=? WHERE id=? AND status='pending'").bind(Date.now(), link.id),
    db.prepare(`UPDATE profiles SET amwayId=?,updatedAt=? WHERE userId=? AND ${stillActive}`).bind(dealerId, Date.now(), link.partner, link.id),
    db.prepare(`DELETE FROM non_distributor_ids WHERE userId=? AND ${stillActive}`).bind(link.partner, link.id)
  ]);
  if (!changed.meta.changes) throw new HttpError(404, '這個邀請已經取消或處理過了');
  await audit(env, link.partner, viewer.centralId, 'amwayId', before, dealerId).run();
  await tell(env, link.partner, '夫妻共同經營已成立', `${viewer.name}已經確認，你們現在共用同一個直銷商編號。`, `spouse-answer:${link.id}`);
}

export async function cancelSpouse(env: Env, viewer: Viewer) {
  const link = await spouseLink(env, viewer.centralId);
  if (!link || link.active || !link.requestedByMe) throw new HttpError(404, '沒有可以取消的邀請');
  await env.STARRY_ID_DB.batch(removeLink(env, viewer, link));
}

/** 沒有直銷商編號的人用 n 開頭的代號，其他繁星網站的名片也靠它。 */
async function freeNumber(env: Env): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const number = `n${String(crypto.getRandomValues(new Uint32Array(1))[0] % 10_000_000).padStart(7, '0')}`;
    const taken = await env.STARRY_ID_DB.prepare(`SELECT 1 AS ok FROM profiles WHERE amwayId=?1 UNION SELECT 1 FROM non_distributor_ids WHERE number=?1
      UNION SELECT 1 FROM public_cards WHERE slug=?1 OR cardNumber=?1`).bind(number).first();
    if (!taken) return number;
  }
  throw new HttpError(503, '暫時不能產生代號，請稍後再試');
}

/** 任一方都可以解除，立刻生效；沒有保留編號的那一位換成新編號，沒有新編號就給 n 開頭的代號。 */
export async function unlinkSpouse(env: Env, viewer: Viewer, keep: 'me' | 'partner', newNumber: string) {
  const link = await spouseLink(env, viewer.centralId);
  if (!link?.active) throw new HttpError(404, '目前沒有共同經營者');
  const loser = keep === 'me' ? link.partner : viewer.centralId;
  if (keep === 'partner' && newNumber && (await holders(env, newNumber, [viewer.centralId])).length) throw new HttpError(409, '新的編號已經有人使用');
  const number = keep === 'partner' && newNumber || await freeNumber(env);
  const db = env.STARRY_ID_DB;
  const now = Date.now();
  const before = await dealerIdOf(env, loser);
  // 兩個人同時按解除時，只有先到的那一次會改編號
  const linked = 'EXISTS(SELECT 1 FROM spouse_links WHERE id=?)';
  const [changed] = await db.batch([
    db.prepare(`UPDATE profiles SET amwayId=?,updatedAt=? WHERE userId=? AND ${linked}`).bind(number, now, loser, link.id),
    db.prepare(`DELETE FROM non_distributor_ids WHERE userId=? AND ${linked}`).bind(loser, link.id),
    ...(number.startsWith('n') ? [
      db.prepare(`INSERT INTO non_distributor_ids(userId,number,createdAt) SELECT ?,?,? WHERE ${linked}`).bind(loser, number, now, link.id),
      db.prepare(`INSERT INTO non_distributor_history(userId,lastNumber,updatedAt) SELECT ?,?,? WHERE ${linked}
        ON CONFLICT(userId) DO UPDATE SET lastNumber=excluded.lastNumber,updatedAt=excluded.updatedAt`).bind(loser, number, now, link.id)
    ] : []),
    ...removeLink(env, viewer, link)
  ]);
  if (!changed.meta.changes) throw new HttpError(404, '目前沒有共同經營者');
  await audit(env, loser, viewer.centralId, 'amwayId', before, number).run();
  const partnerEcho = await echoIdOf(env, link.partner);
  const loserEcho = loser === link.partner ? partnerEcho : viewer.id;
  // 舊的組織名單也要一起拿掉，不然邀請來的人還會算在他底下
  if (loserEcho) await env.DB.prepare('DELETE FROM organization_members WHERE userId=?').bind(loserEcho).run();
  await tell(env, link.partner, '夫妻共同經營已解除', keep === 'me' ? `${viewer.name}解除了共同經營並保留原本的編號，你的編號已改成 ${number}。` : `${viewer.name}解除了共同經營，原本的編號由你保留。`);
}
