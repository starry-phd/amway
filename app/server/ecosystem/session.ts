import { realEmail } from '../../shared/hglobal';
import { DAY } from '../../shared/time';
import type { Env } from '../core/env';
import { HttpError, randomToken, readCookie, sha256 } from '../core/http';
import { verifyGoogle, type GoogleIdentity } from '../modules/session';

/**
 * 繁星通行證（id.starry.phd）的登入狀態，給任意門、捕手、視界、共振、副官、感恩日記、心鏡和繁星主站共用。
 * 會員資料在中央會員資料庫；回聲自己的登入（echostars_session）和這裡是分開的兩張票。
 */
export type CentralMember = { id: string; email: string; name: string; avatar: string; rank: string; rankApproved: boolean };

const COOKIE = 'starry_id_session';
const LIFETIME = 30 * DAY;
/** 這天之後才註冊的會員，每個 App 都要由超級管理員開通；之前的老會員照舊可用，除非被明確關閉。 */
const GRANT_REQUIRED_SINCE = Date.parse('2026-10-18T16:30:14.903Z');

const cookie = (token: string, seconds: number) => `${COOKIE}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
const denied = () => new HttpError(403, '您沒有使用權限，請聯絡管理員開通', 'APP_ACCESS_DENIED');

export async function centralMember(env: Env, userId: string): Promise<CentralMember | null> {
  const row = await env.STARRY_ID_DB.prepare(`SELECT u.id,u.primaryEmail,p.name,COALESCE(NULLIF(p.avatar,''),p.googleAvatar,'') AS avatar,p.rank,p.approvedRank,p.rankApproved
    FROM users u LEFT JOIN profiles p ON p.userId=u.id WHERE u.id=? AND u.status='active'`).bind(userId).first();
  return row && {
    id: row.id, email: realEmail(row.primaryEmail), name: row.name || realEmail(row.primaryEmail).split('@')[0] || '繁星會員',
    avatar: row.avatar, rank: row.approvedRank || row.rank || '3%', rankApproved: Boolean(row.rankApproved)
  };
}

export async function currentMember(request: Request, env: Env): Promise<CentralMember | null> {
  const token = readCookie(request, COOKIE);
  if (!/^[A-Za-z0-9_-]{30,200}$/.test(token)) return null;
  const userId = await env.STARRY_ID_DB.prepare('SELECT userId FROM auth_sessions WHERE tokenHash=? AND expiresAt>?').bind(await sha256(token), Date.now()).first('userId');
  return userId ? centralMember(env, userId) : null;
}

/** 會員 u 能不能用 App j（SQL 條件）：明確關閉或會籍停用就不行，其餘看有沒有開通、是不是老會員。 */
const MAY_USE = `COALESCE((SELECT decision FROM starry_app_access_decisions WHERE userId=u.id AND appId=j.value),CASE WHEN u.createdAt>=${GRANT_REQUIRED_SINCE} THEN 'deny' ELSE 'allow' END)='allow'
  AND COALESCE((SELECT status FROM app_memberships WHERE userId=u.id AND appId=j.value),'active')='active'`;

export async function mayUse(env: Env, userId: string, appId: string): Promise<boolean> {
  return Boolean(await env.STARRY_ID_DB.prepare(`SELECT 1 AS yes FROM users u,json_each(?) j WHERE u.id=? AND u.status='active' AND ${MAY_USE}`).bind(JSON.stringify([appId]), userId).first());
}

/** 每位會員目前可以用哪些 App（後台用）。 */
export async function accessList(env: Env, appIds: string[]) {
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT u.id,p.name,(SELECT json_group_array(j.value) FROM json_each(?) j WHERE ${MAY_USE}) AS apps
    FROM users u JOIN profiles p ON p.userId=u.id WHERE u.status='active' ORDER BY p.name`).bind(JSON.stringify(appIds)).all();
  return results.map((row: any) => ({ id: row.id as string, name: row.name || '會員', apps: JSON.parse(row.apps) as string[] }));
}

export async function setAccess(env: Env, member: string, app: string, allowed: boolean, actor: string) {
  const now = Date.now();
  const operation = crypto.randomUUID();
  const decision = allowed ? 'allow' : 'deny';
  await env.STARRY_ID_DB.batch([
    env.STARRY_ID_DB.prepare('INSERT INTO starry_app_access_operations(id,actorUserId,kind,createdAt) VALUES(?,?,?,?)').bind(operation, actor, allowed ? 'grant' : 'revoke', now),
    env.STARRY_ID_DB.prepare(`INSERT INTO starry_app_access_changes(operationId,userId,appId,beforeDecision,afterDecision)
      SELECT ?1,?2,?3,(SELECT decision FROM starry_app_access_decisions WHERE userId=?2 AND appId=?3),?4`).bind(operation, member, app, decision),
    env.STARRY_ID_DB.prepare(`INSERT INTO starry_app_access_decisions(userId,appId,decision,updatedAt,updatedBy) VALUES(?,?,?,?,?)
      ON CONFLICT(userId,appId) DO UPDATE SET decision=excluded.decision,updatedAt=excluded.updatedAt,updatedBy=excluded.updatedBy`).bind(member, app, decision, now, actor)
  ]);
}

/** 確認可以使用這個 App，並記下「用過」。 */
export async function enterApp(env: Env, userId: string, appId: string) {
  if (!await mayUse(env, userId, appId)) throw denied();
  const now = Date.now();
  await env.STARRY_ID_DB.prepare(`INSERT INTO app_memberships(userId,appId,status,role,isAdminUser,isContributor,canUpload,joinedAt,updatedAt)
    VALUES(?,?,'active','member',0,0,0,?,?) ON CONFLICT(userId,appId) DO NOTHING`).bind(userId, appId, now, now).run();
}

async function memberFor(env: Env, identity: GoogleIdentity): Promise<string> {
  const { results } = await env.STARRY_ID_DB.prepare(`SELECT u.id,u.status,LOWER(TRIM(u.primaryEmail)) AS email,EXISTS(SELECT 1 FROM identities i WHERE i.userId=u.id AND i.provider='google' AND i.providerSubject=?1) AS linked,
      (SELECT i.providerSubject FROM identities i WHERE i.userId=u.id AND i.provider='google' LIMIT 1) AS subject
    FROM users u WHERE LOWER(TRIM(u.primaryEmail))=?2 OR u.id=(SELECT userId FROM identities WHERE provider='google' AND providerSubject=?1) LIMIT 3`).bind(identity.subject, identity.email).all();
  if (!results.length) throw denied(); // 中央會員要先在繁星通行證或繁星回聲註冊，不會在這裡自動產生
  const [member] = results;
  if (results.length > 1 || member.email !== identity.email || member.subject && !member.linked) throw new HttpError(409, '會員身分資料發生衝突，請聯絡管理員', 'IDENTITY_CONFLICT');
  if (member.status !== 'active') throw new HttpError(403, '這個會員目前無法使用這個服務', 'ACCOUNT_RESTRICTED');
  const now = Date.now();
  await env.STARRY_ID_DB.batch([
    env.STARRY_ID_DB.prepare(`INSERT INTO identities(provider,providerSubject,userId,providerEmail,emailVerified,createdAt,lastSeenAt) VALUES('google',?,?,?,1,?,?)
      ON CONFLICT(provider,providerSubject) DO UPDATE SET providerEmail=excluded.providerEmail,emailVerified=1,lastSeenAt=excluded.lastSeenAt`).bind(identity.subject, member.id, identity.email, now, now),
    env.STARRY_ID_DB.prepare('INSERT INTO profiles(userId,name,avatar,googleAvatar,createdAt,updatedAt) VALUES(?,?,?,?,?,?) ON CONFLICT(userId) DO UPDATE SET googleAvatar=excluded.googleAvatar')
      .bind(member.id, identity.name, identity.picture, identity.picture, now, now)
  ]);
  return member.id;
}

export async function signIn(env: Env, credential: string, appId: string, headers: Headers) {
  const userId = await memberFor(env, await verifyGoogle(credential));
  await enterApp(env, userId, appId);
  const token = randomToken();
  const now = Date.now();
  await env.STARRY_ID_DB.batch([
    env.STARRY_ID_DB.prepare('DELETE FROM auth_sessions WHERE expiresAt<=?').bind(now),
    env.STARRY_ID_DB.prepare('INSERT INTO auth_sessions(tokenHash,userId,appId,expiresAt,createdAt) VALUES(?,?,?,?,?)').bind(await sha256(token), userId, appId, now + LIFETIME, now)
  ]);
  headers.append('Set-Cookie', cookie(token, LIFETIME / 1000));
  return { user: await centralMember(env, userId), sessionExpiresAt: now + LIFETIME };
}

export async function signOut(request: Request, env: Env, headers: Headers) {
  const token = readCookie(request, COOKIE);
  if (token) await env.STARRY_ID_DB.prepare('DELETE FROM auth_sessions WHERE tokenHash=?').bind(await sha256(token)).run();
  headers.append('Set-Cookie', cookie('', 0));
}

/** 一次性登入碼：5 分鐘內有效，各 App 的伺服器拿去換成自己的登入狀態。 */
export async function issueTicket(env: Env, userId: string, appId: string): Promise<string> {
  const code = randomToken();
  const now = Date.now();
  await env.STARRY_ID_DB.batch([
    env.STARRY_ID_DB.prepare('DELETE FROM starry_app_auth_codes WHERE expiresAt<=?').bind(now),
    env.STARRY_ID_DB.prepare('INSERT INTO starry_app_auth_codes(codeHash,appId,userId,expiresAt,createdAt) VALUES(?,?,?,?,?)').bind(await sha256(code), appId, userId, now + 5 * 60_000, now)
  ]);
  return code;
}
