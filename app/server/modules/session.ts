import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import type { Me, SessionInfo, SiteSettings } from '../../shared/types';
import { toBatteries } from '../../shared/battery';
import { WAYS } from '../../shared/logins';
import { route, type Module } from '../core/api';
import { GOOGLE_CLIENT_IDS, type Env } from '../core/env';
import { HttpError, isUniqueError, readCookie, sha256 } from '../core/http';
import { centralIdFor } from '../core/members';
import { balanceOf } from '../core/ledger';
import { missingProfile } from '../core/profile';
import { getSettings } from '../core/settings';
import { openWays } from '../core/oidc';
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

/** 這個 Google 帳號或 Email 是哪位會員的。googleSubject<>'' 不能省：索引有這個條件，少寫會把所有會員讀一遍。 */
export const GOOGLE_OWNERS = "SELECT * FROM users WHERE (googleSubject=?1 AND googleSubject<>'') OR LOWER(TRIM(email))=?2 LIMIT 3";

/** Google 驗證通過後，找到（或建立）對應的會員。同一個 Email 不會悄悄換綁到別的 Google 帳號。 */
export async function memberFor(env: Env, identity: GoogleIdentity): Promise<{ user: any; isNew: boolean }> {
  const find = async () => (await env.DB.prepare(GOOGLE_OWNERS).bind(identity.subject, identity.email).all()).results;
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

/** 管理員關閉了這個人的繁星回聲，就不能登入。 */
export async function checkAccess(env: Env, centralId: string) {
  const denied = await env.STARRY_ID_DB.prepare("SELECT 1 AS no FROM starry_app_access_decisions WHERE userId=? AND appId='echostars' AND decision='deny'").bind(centralId).first();
  if (denied) throw new HttpError(403, '您尚未開通繁星回聲，請聯絡管理員', 'APP_DENIED');
}

export async function rememberIdentity(env: Env, centralId: string, identity: GoogleIdentity) {
  const now = Date.now();
  const db = env.STARRY_ID_DB;
  const owner = await db.prepare("SELECT userId FROM identities WHERE provider='google' AND providerSubject=?").bind(identity.subject).first('userId');
  if (owner && owner !== centralId) throw new HttpError(409, 'Google 身分已綁定其他會員，請聯絡管理員', 'IDENTITY_CONFLICT');
  await checkAccess(env, centralId);
  await db.batch([
    db.prepare(`INSERT INTO identities(provider,providerSubject,userId,providerEmail,emailVerified,createdAt,lastSeenAt) VALUES('google',?,?,?,1,?,?)
      ON CONFLICT(provider,providerSubject) DO UPDATE SET providerEmail=excluded.providerEmail,emailVerified=1,lastSeenAt=excluded.lastSeenAt`).bind(identity.subject, centralId, identity.email, now, now),
    // 沒有自己上傳過頭像的人，跟著 Google 的新頭像走
    db.prepare(`UPDATE profiles SET avatar=CASE WHEN COALESCE(avatar,'') IN ('','👤') OR avatar=googleAvatar OR avatar LIKE 'https://lh%.googleusercontent.com/%' THEN ?1 ELSE avatar END,googleAvatar=?1
      WHERE userId=?2 AND ?1<>'' AND COALESCE(googleAvatar,'')<>?1`).bind(identity.picture, centralId)
  ]);
}

export async function signIn(env: Env, credential: string, headers: Headers) {
  const identity = await verifyGoogle(credential);
  const { user, isNew } = await memberFor(env, identity);
  const centralId = await centralIdFor(env, user);
  await rememberIdentity(env, centralId, identity);
  const viewer = await viewerFrom(env, user);
  if (!viewer) throw new HttpError(403, '這個會員帳號目前已停用，請聯絡管理員', 'BLOCKED');
  await createSession(env, user.id, headers);
  return { viewer, isNew };
}

/** 用繁星通行證的一次性登入碼登入（在別的繁星 App 登入過，來回聲就不用再登入）。 */
async function signInWithTicket(env: Env, code: string, headers: Headers): Promise<Viewer> {
  const centralId = await env.STARRY_ID_DB.prepare("DELETE FROM starry_app_auth_codes WHERE codeHash=? AND appId='echostars' AND expiresAt>? RETURNING userId")
    .bind(await sha256(code), Date.now()).first('userId');
  if (!centralId) throw new HttpError(401, '登入憑證已失效，請重新登入', 'LOGIN_REQUIRED');
  const viewer = await viewerOf(env, centralId);
  await createSession(env, viewer.id, headers);
  return viewer;
}

/** 中央會員 → 回聲會員；在回聲還沒有資料的，用中央的資料建立。停用的會員會被擋下。 */
export async function viewerOf(env: Env, centralId: string): Promise<Viewer> {
  const central = await env.STARRY_ID_DB.prepare(`SELECT u.id,LOWER(TRIM(u.primaryEmail)) AS email,p.*,(SELECT sourceUserId FROM legacy_links WHERE sourceApp='echostars' AND userId=u.id LIMIT 1) AS localId
    FROM users u JOIN profiles p ON p.userId=u.id WHERE u.id=? AND u.status='active'`).bind(centralId).first();
  if (!central) throw new HttpError(403, '會員狀態不可用，請聯絡管理員', 'BLOCKED');
  const find = () => env.DB.prepare('SELECT * FROM users WHERE id IN (?1,?2) OR (?3<>\'\' AND LOWER(TRIM(email))=?3) ORDER BY id=?1 DESC LIMIT 1').bind(central.localId || central.id, central.id, central.email || '').first();
  let user = await find();
  if (!user) {
    const now = new Date().toISOString();
    await env.DB.prepare(`INSERT INTO users(id,email,name,avatar,googleAvatar,role,rank,approvedRank,rankApproved,registerDate,lastActive) VALUES(?,?,?,?,?,'繁星家人',?,?,?,?,?) ON CONFLICT DO NOTHING`)
      .bind(central.id, central.email, central.name, central.avatar || '', central.googleAvatar || '', central.rank || '無', central.approvedRank || '', central.rankApproved ? 1 : 0, now, now).run();
    user = await find();
  }
  const viewer = user && !user.isBlocked ? await viewerFrom(env, user) : null;
  if (!viewer) throw new HttpError(403, '這個會員帳號目前已停用，請聯絡管理員', 'BLOCKED');
  return viewer;
}

/** 從 id.starry.phd/auth/echostars 登入後回來的網址：/auth/callback?code=… */
export async function ticketReturn(env: Env, url: URL): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const result = await signInWithTicket(env, url.searchParams.get('code') || '', headers).then(() => 'ok', error => {
    if (!(error instanceof HttpError)) throw error;
    return error.message;
  });
  headers.set('Location', `/?login=${encodeURIComponent(result)}`);
  return new Response(null, { status: 303, headers });
}

/**
 * iPhone／iPad 的 Google 登入會整頁跳去 Google 再用 POST / 帶憑證回來（已在 Google 後台登記的回程網址）。
 * 這個請求來自 Google，所以不檢查同源，改用 Google 的雙重 Cookie（g_csrf_token）確認是使用者自己發起的。
 */
export async function googleReturn(request: Request, env: Env): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const go = (result: string) => { headers.set('Location', `/?login=${encodeURIComponent(result)}`); return new Response(null, { status: 303, headers }); };
  try {
    const form = await request.formData();
    const token = String(form.get('g_csrf_token') || '');
    if (!token || token !== decodeURIComponent(readCookie(request, 'g_csrf_token'))) return go('登入逾時，請再試一次');
    if (readCookie(request, GOOGLE_LINK)) {
      // 這個請求從 Google 來，看不到是誰登入著；先轉回自己的網址再連結
      const credential = String(form.get('credential') || '');
      headers.append('Set-Cookie', oneTimeCookie(GOOGLE_LINK, '', 0, 'None'));
      headers.append('Set-Cookie', oneTimeCookie(GOOGLE_PENDING, /^[\w.-]{20,3500}$/.test(credential) ? credential : '', 60));
      headers.set('Location', '/auth/google');
      return new Response(null, { status: 303, headers });
    }
    const { isNew } = await signIn(env, String(form.get('credential') || ''), headers);
    return go(isNew ? 'new' : 'ok');
  } catch (error) {
    if (!(error instanceof HttpError)) console.error('google return failed', error);
    return go(error instanceof HttpError ? error.message : '登入服務暫時忙碌，請稍後再試');
  }
}

/** iPhone 要連結 Google 時的記號，和暫放一下的憑證。 */
export const GOOGLE_LINK = '__Host-echo_link', GOOGLE_PENDING = '__Host-echo_google';
export const oneTimeCookie = (name: string, value: string, seconds: number, sameSite: 'Lax' | 'None' = 'Lax') => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=${sameSite}`;

async function toMe(env: Env, viewer: Viewer): Promise<Me> {
  const [units, unread, missing, { results: identities }] = await Promise.all([
    balanceOf(env, viewer.centralId),
    env.DB.prepare('SELECT COUNT(*) AS n FROM member_notifications WHERE userId=? AND readAt IS NULL').bind(viewer.id).first('n'),
    missingProfile(env, viewer.centralId),
    env.STARRY_ID_DB.prepare('SELECT provider FROM identities WHERE userId=?').bind(viewer.centralId).all()
  ]);
  return {
    id: viewer.id, name: viewer.name, avatar: viewer.avatar, rank: viewer.rank, email: viewer.email, role: viewer.role, canUpload: viewer.canUpload,
    claimedRank: viewer.claimedRank, rankStatus: viewer.rankApproved ? 'approved' : 'pending', missingProfile: missing, batteries: toBatteries(units), unread: Number(unread || 0),
    homeApps: viewer.homeApps, canEditTranscripts: viewer.canEditTranscripts, logins: WAYS.filter(way => identities.some((row: any) => row.provider === way))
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
      return { me, settings, googleClientId: env.STARRY_ID_GOOGLE_CLIENT_ID || GOOGLE_CLIENT_IDS[0], loginWays: openWays(env) };
    }),
    route('POST', '/api/session', 'public', { body: z.object({ credential: z.string().min(20).max(8000) }) }, async ({ env, body, headers }) => {
      const { viewer, isNew } = await signIn(env, body.credential, headers);
      return { me: await toMe(env, viewer), isNew };
    }),
    route('POST', '/api/session/ticket', 'public', { body: z.object({ code: z.string().min(30).max(200) }) }, async ({ env, body, headers }) => ({ me: await toMe(env, await signInWithTicket(env, body.code, headers)) })),
    route('DELETE', '/api/session', 'public', {}, async ({ env, request, headers }) => endSession(request, env, headers).then(() => ({ ok: true }))),
    route('DELETE', '/api/session/all', 'member', {}, async ({ env, viewer, request, headers }) => {
      await env.DB.prepare('DELETE FROM auth_sessions WHERE userId=?').bind(viewer.id).run();
      await endSession(request, env, headers);
    })
  ]
};
