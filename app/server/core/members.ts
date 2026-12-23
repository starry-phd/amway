import type { Person } from '../../shared/types';
import { APP_ID, type Env } from './env';
import { HttpError } from './http';

/**
 * 會員資料的唯一來源是中央會員資料庫（STARRY_ID_DB.profiles）。
 * 回聲自己的 users 表只負責：登入對應、站內角色（審核員、上傳權限）與停用狀態。
 */

/** 舊頭像直接把圖存在資料庫（data:…），清單只取標記，圖片另外走 /media/avatar。 */
export const avatarColumn = (table: string) =>
  `CASE WHEN ${table}.avatar LIKE 'data:image/%' THEN 'data' WHEN ${table}.avatar LIKE 'https://%' THEN ${table}.avatar ELSE '' END`;

export const avatarUrl = (id: string, avatar: string, updatedAt: number) =>
  avatar === 'data' ? `/media/avatar/${encodeURIComponent(id)}?v=${updatedAt || 0}` : avatar || '';

/** CROSS JOIN 是固定先讀名單、再逐一查會員；用一般的 JOIN，資料庫會改成把全部會員讀一遍。 */
export async function people(env: Env, ids: Iterable<string>): Promise<Map<string, Person>> {
  const list = [...new Set([...ids].filter(Boolean))];
  if (!list.length) return new Map();
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT l.sourceUserId AS id,p.name,p.updatedAt,${avatarColumn('p')} AS avatar,
      CASE WHEN p.rankApproved=1 THEN COALESCE(NULLIF(p.approvedRank,''),p.rank,'無') ELSE '無' END AS rank
    FROM json_each(?) j CROSS JOIN legacy_links l ON l.sourceApp='${APP_ID}' AND l.sourceUserId=j.value JOIN profiles p ON p.userId=l.userId`)
    .bind(JSON.stringify(list)).all();
  return new Map(results.map((row: any) => [row.id, { id: row.id, name: row.name || '會員', avatar: avatarUrl(row.id, row.avatar, row.updatedAt), rank: row.rank || '無' }]));
}

export const unknownPerson = (id = '', name = '已離開的會員'): Person => ({ id, name, avatar: '', rank: '無' });

/** 回聲會員 → 中央會員代碼；第一次會建立對應並記在 users.centralId，之後不再查。 */
export async function centralIdFor(env: Env, user: any): Promise<string> {
  if (user.centralId) return user.centralId;
  const central = env.STARRY_ID_DB;
  const email = String(user.email || '').trim().toLowerCase();
  let id = await central.prepare('SELECT userId FROM legacy_links WHERE sourceApp=? AND sourceUserId=?').bind(APP_ID, user.id).first('userId')
    || await central.prepare('SELECT id FROM users WHERE id=?').bind(user.id).first('id')
    || (user.googleSubject && await central.prepare("SELECT userId FROM identities WHERE provider='google' AND providerSubject=?").bind(user.googleSubject).first('userId'));
  if (!id && email) {
    const { results } = await central.prepare('SELECT id FROM users WHERE LOWER(TRIM(primaryEmail))=? LIMIT 2').bind(email).all();
    if (results.length > 1) throw new HttpError(409, '會員資料重複，請聯絡管理員', 'IDENTITY_CONFLICT');
    id = results[0]?.id;
  }
  const now = Date.now();
  if (!id) {
    id = user.id;
    await central.batch([
      central.prepare("INSERT OR IGNORE INTO users(id,primaryEmail,status,createdAt,updatedAt) VALUES(?,?,'active',?,?)").bind(id, email, now, now),
      central.prepare(`INSERT OR IGNORE INTO profiles(userId,name,avatar,googleAvatar,rank,approvedRank,rankApproved,rankAuditStatus,rankAuditType,registerDate,createdAt,updatedAt)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, user.name || '會員', user.avatar || '', user.googleAvatar || '', user.rank || '無', user.approvedRank || '',
        user.rankApproved && user.approvedRank ? 1 : 0, user.rankApproved ? 'approved' : 'pending', 'new_register', user.registerDate || new Date(now).toISOString(), now, now)
    ]);
  }
  await central.batch([
    central.prepare(`INSERT INTO legacy_links(sourceApp,sourceUserId,userId,sourceEmail,importedAt) VALUES(?,?,?,?,?)
      ON CONFLICT(sourceApp,sourceUserId) DO NOTHING`).bind(APP_ID, user.id, id, email, now),
    central.prepare(`INSERT INTO app_memberships(userId,appId,status,role,isAdminUser,isContributor,canUpload,joinedAt,updatedAt)
      VALUES(?,?,'active',?,?,?,?,?,?) ON CONFLICT(userId,appId) DO NOTHING`)
      .bind(id, APP_ID, user.role || '', user.isAdminUser ? 1 : 0, user.isContributor ? 1 : 0, user.canUpload ? 1 : 0, now, now)
  ]);
  await env.DB.prepare('UPDATE users SET centralId=? WHERE id=?').bind(id, user.id).run();
  user.centralId = id;
  return id;
}

/** 其他會員（不是目前登入者）的中央代碼，例如送電池給別人、退回獎勵。 */
export async function centralIdOf(env: Env, userId: string): Promise<string> {
  const user = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(userId).first();
  if (!user) throw new HttpError(404, '找不到會員', 'NOT_FOUND');
  return centralIdFor(env, user);
}
