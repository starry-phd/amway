import type { AccessViewer, Role } from '../../shared/access';
import { HOME_APPS, type HomeApp } from '../../shared/types';
import type { Env } from './env';
import { randomToken, readCookie, sha256 } from './http';
import { DAY } from '../../shared/time';
import { realEmail } from '../../shared/hglobal';
import { avatarColumn, avatarUrl, centralIdFor } from './members';

export type Viewer = AccessViewer & {
  /** 中央會員資料庫（電池、基本資料）的代碼；多數人和 id 相同。 */
  centralId: string;
  email: string;
  name: string;
  avatar: string;
  claimedRank: string;
  rankApproved: boolean;
  sessionHash: string;
  homeApps: HomeApp[];
  /** 看得到逐字稿、可以一起修改：超級管理員，和他指定的會員。 */
  canEditTranscripts: boolean;
};

const COOKIE = 'echostars_session';
const LIFETIME = 90 * DAY;
/** 剩不到 60 天就順手延長，所以常來的人不會被登出，90 天沒來才需要重新登入。 */
const RENEW_BELOW = 60 * DAY;

export const roleOf = (user: { role?: string; isAdminUser?: unknown }): Role =>
  user.role === '超級管理員' ? 'owner' : user.isAdminUser || user.role === '獎銜審核員' || user.role === '管理員' ? 'auditor' : 'member';

export function sessionToken(request: Request): string {
  const token = readCookie(request, COOKIE);
  return /^[A-Za-z0-9_-]{30,200}$/.test(token) ? token : '';
}

const cookie = (token: string, seconds: number) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}; Priority=High`;

export async function createSession(env: Env, userId: string, headers: Headers): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_sessions WHERE expiresAt<=?').bind(now),
    env.DB.prepare('INSERT INTO auth_sessions(tokenHash,userId,expiresAt,createdAt) VALUES(?,?,?,?)').bind(await sha256(token), userId, now + LIFETIME, now)
  ]);
  headers.append('Set-Cookie', cookie(token, LIFETIME / 1000));
  return token;
}

export async function endSession(request: Request, env: Env, headers: Headers) {
  const token = sessionToken(request);
  if (token) await env.DB.prepare('DELETE FROM auth_sessions WHERE tokenHash=?').bind(await sha256(token)).run();
  headers.append('Set-Cookie', cookie('', 0));
}

export async function loadViewer(request: Request, env: Env, headers: Headers): Promise<Viewer | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const sessionHash = await sha256(token);
  const now = Date.now();
  const user = await env.DB.prepare(`SELECT u.*, s.expiresAt AS sessionExpiresAt FROM auth_sessions s JOIN users u ON u.id=s.userId
    WHERE s.tokenHash=? AND s.expiresAt>? AND COALESCE(u.isBlocked,0)=0`).bind(sessionHash, now).first();
  if (!user) return null;
  if (user.sessionExpiresAt - now < RENEW_BELOW) {
    await env.DB.prepare('UPDATE auth_sessions SET expiresAt=? WHERE tokenHash=?').bind(now + LIFETIME, sessionHash).run();
    headers.append('Set-Cookie', cookie(token, LIFETIME / 1000));
  }
  return viewerFrom(env, user, sessionHash);
}

export async function viewerFrom(env: Env, user: any, sessionHash = ''): Promise<Viewer | null> {
  const centralId = await centralIdFor(env, user);
  const profile = await env.STARRY_ID_DB.prepare(`SELECT u.status,p.name,p.rank,p.approvedRank,p.rankApproved,p.updatedAt,${avatarColumn('p')} AS avatar
    FROM users u JOIN profiles p ON p.userId=u.id WHERE u.id=?`).bind(centralId).first();
  if (!profile || profile.status !== 'active') return null;
  const role = roleOf(user);
  const rankApproved = Boolean(profile.rankApproved);
  return {
    id: user.id, centralId, sessionHash, role, rankApproved,
    email: realEmail(user.email),
    name: profile.name || user.name || '會員',
    avatar: avatarUrl(user.id, profile.avatar, profile.updatedAt),
    rank: rankApproved ? profile.approvedRank || profile.rank || '無' : '無',
    claimedRank: profile.rank || '無',
    homeApps: HOME_APPS.filter(app => String(user.homeApps || '').includes(app)),
    canUpload: role === 'owner' || Boolean(user.canUpload || user.isContributor),
    canEditTranscripts: role === 'owner' || Boolean(user.canEditTranscripts)
  };
}
