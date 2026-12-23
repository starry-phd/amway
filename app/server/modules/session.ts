import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import type { Me, SessionInfo, SiteSettings } from '../../shared/types';
import { toBatteries } from '../../shared/battery';
import { route, type Module } from '../core/api';
import { GOOGLE_CLIENT_IDS, type Env } from '../core/env';
import { HttpError, isUniqueError } from '../core/http';
import { centralIdFor } from '../core/members';
import { balanceOf } from '../core/ledger';
import { missingProfile } from '../core/profile';
import { getSettings } from '../core/settings';
import { createSession, endSession, viewerFrom, type Viewer } from '../core/viewer';

export type GoogleIdentity = { subject: string; email: string; name: string; picture: string };
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export async function verifyGoogle(credential: string): Promise<GoogleIdentity> {
  const { payload } = await jwtVerify(credential, googleKeys, { audience: GOOGLE_CLIENT_IDS, issuer: ['https://accounts.google.com', 'accounts.google.com'] })
    .catch(error => {
      if (error?.code === 'ERR_JWKS_TIMEOUT' || error instanceof TypeError) throw new HttpError(503, 'Google 登入服務暫時連不上，請稍後再試');
      throw new HttpError(401, 'Google 登入驗證失敗，請重新登入', 'LOGIN_REJECTED');
    });
  const email = String(payload.email || '').trim().toLowerCase();
  if (!payload.sub || !email || payload.email_verified !== true) throw new HttpError(401, 'Google 帳號尚未完成 Email 驗證', 'LOGIN_REJECTED');
  return { subject: payload.sub, email, name: String(payload.name || email.split('@')[0]), picture: String(payload.picture || '') };
}

/** Google 驗證通過後，找到（或建立）對應的會員。同一個 Email 不會悄悄換綁到別的 Google 帳號。 */
export async function memberFor(env: Env, identity: GoogleIdentity): Promise<{ user: any; isNew: boolean }> {
  const find = async () => (await env.DB.prepare('SELECT * FROM users WHERE googleSubject=? OR LOWER(TRIM(email))=? LIMIT 3').bind(identity.subject, identity.email).all()).results;
  const matches = await find();
  if (matches.length > 1) throw new HttpError(409, '會員綁定資料衝突，請聯絡管理員', 'IDENTITY_CONFLICT');
  const now = new Date().toISOString();
  const user = matches[0];
  if (user) {
    if (user.isBlocked) throw new HttpError(403, '這個會員帳號目前已停用，請聯絡管理員', 'BLOCKED');
    if (user.googleSubject && user.googleSubject !== identity.subject || String(user.email).trim().toLowerCase() !== identity.email) {
      throw new HttpError(409, 'Google 帳號與原本綁定的不同，請聯絡管理員', 'IDENTITY_CONFLICT');
    }
    await env.DB.prepare('UPDATE users SET googleSubject=?,googleAvatar=?,lastActive=? WHERE id=?').bind(identity.subject, identity.picture || user.googleAvatar || '', now, user.id).run();
    return { user: { ...user, googleSubject: identity.subject }, isNew: false };
  }
  const id = `u-${crypto.randomUUID()}`;
  try {
    await env.DB.prepare(`INSERT INTO users(id,email,googleSubject,name,avatar,googleAvatar,role,rank,approvedRank,rankApproved,rankAuditStatus,rankAuditType,registerDate,lastActive)
      VALUES(?,?,?,?,?,?,'繁星家人','無','無',0,'pending','new_register',?,?)`).bind(id, identity.email, identity.subject, identity.name, identity.picture, identity.picture, now, now).run();
  } catch (error) {
    if (!isUniqueError(error)) throw error; // 同時按了兩次登入：另一個請求已經建好了
    const [saved] = await find();
    if (saved && !saved.isBlocked) return { user: saved, isNew: false };
    throw error;
  }
  return { user: await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(id).first(), isNew: true };
}

async function rememberIdentity(env: Env, centralId: string, identity: GoogleIdentity) {
  const now = Date.now();
  const db = env.STARRY_ID_DB;
  const owner = await db.prepare("SELECT userId FROM identities WHERE provider='google' AND providerSubject=?").bind(identity.subject).first('userId');
  if (owner && owner !== centralId) throw new HttpError(409, 'Google 身分已綁定其他會員，請聯絡管理員', 'IDENTITY_CONFLICT');
  const denied = await db.prepare("SELECT 1 AS no FROM starry_app_access_decisions WHERE userId=? AND appId='echostars' AND decision='deny'").bind(centralId).first();
  if (denied) throw new HttpError(403, '您尚未開通繁星回聲，請聯絡管理員', 'APP_DENIED');
  await db.batch([
    db.prepare(`INSERT INTO identities(provider,providerSubject,userId,providerEmail,emailVerified,createdAt,lastSeenAt) VALUES('google',?,?,?,1,?,?)
      ON CONFLICT(provider,providerSubject) DO UPDATE SET providerEmail=excluded.providerEmail,emailVerified=1,lastSeenAt=excluded.lastSeenAt`).bind(identity.subject, centralId, identity.email, now, now),
    // 沒有自己上傳過頭像的人，跟著 Google 的新頭像走
    db.prepare(`UPDATE profiles SET avatar=CASE WHEN COALESCE(avatar,'') IN ('','👤') OR avatar=googleAvatar OR avatar LIKE 'https://lh%.googleusercontent.com/%' THEN ?1 ELSE avatar END,googleAvatar=?1
      WHERE userId=?2 AND ?1<>'' AND COALESCE(googleAvatar,'')<>?1`).bind(identity.picture, centralId)
  ]);
}

async function toMe(env: Env, viewer: Viewer): Promise<Me> {
  const [units, unread, missing] = await Promise.all([
    balanceOf(env, viewer.centralId),
    env.DB.prepare('SELECT COUNT(*) AS n FROM member_notifications WHERE userId=? AND readAt IS NULL').bind(viewer.id).first('n'),
    missingProfile(env, viewer.centralId)
  ]);
  return {
    id: viewer.id, name: viewer.name, avatar: viewer.avatar, rank: viewer.rank, email: viewer.email, role: viewer.role, canUpload: viewer.canUpload,
    claimedRank: viewer.claimedRank, rankStatus: viewer.rankApproved ? 'approved' : 'pending', missingProfile: missing, batteries: toBatteries(units), unread: Number(unread || 0)
  };
}

export async function siteSettings(env: Env): Promise<SiteSettings> {
  const settings = await getSettings(env);
  return {
    luckyCost: toBatteries(settings.lucky_cost_units), luckyReward: toBatteries(settings.lucky_complete_units),
    toastSeconds: settings.toast_seconds_units / 10, hintSeconds: settings.profile_hint_seconds_units / 10
  };
}

export const session: Module = {
  name: 'session',
  routes: [
    route('GET', '/api/session', 'public', {}, async ({ env, viewer }): Promise<SessionInfo> => {
      const [me, settings] = await Promise.all([viewer ? toMe(env, viewer) : null, siteSettings(env)]);
      return { me, settings, googleClientId: env.STARRY_ID_GOOGLE_CLIENT_ID || GOOGLE_CLIENT_IDS[0] };
    }),
    route('POST', '/api/session', 'public', { body: z.object({ credential: z.string().min(20).max(8000) }) }, async ({ env, body, headers }) => {
      const identity = await verifyGoogle(body.credential);
      const { user, isNew } = await memberFor(env, identity);
      const centralId = await centralIdFor(env, user);
      await rememberIdentity(env, centralId, identity);
      const viewer = await viewerFrom(env, user);
      if (!viewer) throw new HttpError(403, '這個會員帳號目前已停用，請聯絡管理員', 'BLOCKED');
      await createSession(env, user.id, headers);
      return { me: await toMe(env, viewer), isNew };
    }),
    route('DELETE', '/api/session', 'public', {}, async ({ env, request, headers }) => endSession(request, env, headers).then(() => ({ ok: true }))),
    route('DELETE', '/api/session/all', 'member', {}, async ({ env, viewer, request, headers }) => {
      await env.DB.prepare('DELETE FROM auth_sessions WHERE userId=?').bind(viewer.id).run();
      await endSession(request, env, headers);
    })
  ]
};
