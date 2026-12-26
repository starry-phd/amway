import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { z } from 'zod';
import { HGLOBAL_NAME, hglobalEmail } from '../../shared/hglobal';
import { route, type Module } from '../core/api';
import { SITE, type Env } from '../core/env';
import { HttpError, base64Url, randomToken, readCookie } from '../core/http';
import { centralIdFor } from '../core/members';
import { createSession, loadViewer } from '../core/viewer';
import { checkAccess, viewerOf } from './session';

/**
 * 用寰宇帳號登入（OpenID Connect：授權碼＋PKCE）。串接說明：https://id.hglobal1985.com/handoff/echo
 * - 認人只看 sub，記在中央會員資料庫的 identities（provider='hglobal'），主鍵保證一個編號只屬於一位會員。
 * - 絕不用名字或信箱合併帳號；原本就有帳號的人，登入後自己到「我的」連結。
 * - 登入成功就用回聲自己的登入狀態，不存會員中心的任何憑證，所以會員中心連不上也不會有人被登出。
 */
export const ISSUER = 'https://id.hglobal1985.com';
export const RETURN_PATH = '/auth/hglobal';
const CLIENT = 'echo';
const RETURN_URL = `${SITE}${RETURN_PATH}`; // 和會員中心登記的一字不差
const COOKIE = '__Host-echo_hglobal';
const MINUTES = 10;
const keys = createRemoteJWKSet(new URL(`${ISSUER}/oauth/jwks`), { timeoutDuration: 6000 });

type Identity = { subject: string; name: string; picture: string };
/** 按下登入時產生，只放在那個瀏覽器的 Cookie，回來就清掉，所以只能用一次。link 是正在連結的會員代碼。 */
type Attempt = { state: string; nonce: string; verifier: string; link: string };

const unavailable = () => new HttpError(503, '暫時不能用寰宇帳號登入，請等一下再試', 'HGLOBAL_UNAVAILABLE');
const expired = () => new HttpError(401, '登入逾時，請再試一次', 'LOGIN_REJECTED');
const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;

/** 連不上、太久沒回應、429、5xx 都是「暫時不能用」；其他狀況交給呼叫的地方判斷。 */
async function ask(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`${ISSUER}${path}`, { ...init, signal: AbortSignal.timeout(8000) }).catch(() => { throw unavailable(); });
  if (response.status === 429 || response.status >= 500) throw unavailable();
  return response;
}

async function start(link: string, headers: Headers): Promise<string> {
  // 先確認會員中心連得上，不要把人帶去打不開的網頁
  if (!(await ask('/.well-known/openid-configuration')).ok) throw unavailable();
  const attempt: Attempt = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), link };
  const challenge = base64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(attempt.verifier)));
  headers.append('Set-Cookie', cookie(encodeURIComponent(JSON.stringify(attempt)), MINUTES * 60));
  return `${ISSUER}/oauth/authorize?${new URLSearchParams({
    response_type: 'code', client_id: CLIENT, redirect_uri: RETURN_URL, scope: 'openid profile',
    state: attempt.state, nonce: attempt.nonce, code_challenge: challenge, code_challenge_method: 'S256'
  })}`;
}

function attemptOf(request: Request, state: string | null): Attempt {
  let attempt: Partial<Attempt> = {};
  try { attempt = JSON.parse(decodeURIComponent(readCookie(request, COOKIE))) || {}; } catch { /* 沒有或壞掉，當作逾時 */ }
  if (!state || !attempt.nonce || !attempt.verifier || attempt.state !== state) throw expired();
  return attempt as Attempt;
}

async function identityFrom(code: string, attempt: Attempt): Promise<Identity> {
  const response = await ask('/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: RETURN_URL, client_id: CLIENT, code_verifier: attempt.verifier }) });
  const tokens: any = await response.json().catch(() => null);
  if (!response.ok || !tokens?.id_token) throw expired();
  const { payload } = await jwtVerify(tokens.id_token, keys, { issuer: ISSUER, audience: CLIENT, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'nonce'] }).catch(error => {
    // 拿不到公鑰是會員中心暫時連不上；其餘是憑證本身不對
    const unreachable = !(error instanceof errors.JOSEError) || ['ERR_JWKS_TIMEOUT', 'ERR_JOSE_GENERIC', 'ERR_JWKS_INVALID'].includes(error.code);
    throw unreachable ? unavailable() : new HttpError(401, '寰宇帳號驗證失敗，請重新登入', 'LOGIN_REJECTED');
  });
  if (payload.nonce !== attempt.nonce || !/^[\w.:|-]{1,150}$/.test(payload.sub!)) throw new HttpError(401, '寰宇帳號驗證失敗，請重新登入', 'LOGIN_REJECTED');
  let profile: Record<string, unknown> = payload;
  if ((!payload.name || !payload.picture) && tokens.access_token) {
    // 名字和大頭照沒有也能登入，所以這一步失敗不擋人
    const more: any = await ask('/oauth/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } }).then(answer => answer.ok ? answer.json() : null).catch(() => null);
    if (more?.sub === payload.sub) profile = { ...more, ...payload };
  }
  const picture = String(profile.picture || '');
  return { subject: payload.sub!, name: String(profile.name || '').trim().slice(0, 60), picture: /^https:\/\/\S{1,2000}$/.test(picture) ? picture : '' };
}

const ownerOf = (env: Env, subject: string): Promise<string | null> =>
  env.STARRY_ID_DB.prepare("SELECT userId FROM identities WHERE provider='hglobal' AND providerSubject=?").bind(subject).first('userId');

/** 把編號記到這位會員。同時有兩個請求也不會錯：編號已經有主人，或會員已經有別的編號，就不寫入。 */
async function claim(env: Env, subject: string, centralId: string): Promise<boolean> {
  await env.STARRY_ID_DB.prepare(`INSERT INTO identities(provider,providerSubject,userId,providerEmail,emailVerified,createdAt,lastSeenAt)
    SELECT 'hglobal',?1,?2,NULL,0,?3,?3 WHERE NOT EXISTS(SELECT 1 FROM identities WHERE userId=?2 AND provider='hglobal') ON CONFLICT DO NOTHING`).bind(subject, centralId, Date.now()).run();
  return await ownerOf(env, subject) === centralId;
}

/** 名字只補「還沒有名字」的；大頭照只換沒有設定過、或本來就是寰宇的，自己上傳的不動。 */
async function refresh(env: Env, centralId: string, { subject, name, picture }: Identity) {
  const now = Date.now();
  await env.STARRY_ID_DB.batch([
    env.STARRY_ID_DB.prepare("UPDATE identities SET lastSeenAt=? WHERE provider='hglobal' AND providerSubject=?").bind(now, subject),
    env.STARRY_ID_DB.prepare("UPDATE profiles SET name=?1,updatedAt=?2 WHERE userId=?3 AND ?1<>'' AND COALESCE(name,'') IN ('',?4)").bind(name, now, centralId, HGLOBAL_NAME),
    env.STARRY_ID_DB.prepare(`UPDATE profiles SET avatar=?1,updatedAt=?2 WHERE userId=?3 AND ?1<>'' AND COALESCE(avatar,'')<>?1
      AND (COALESCE(avatar,'') IN ('','👤') OR avatar LIKE '${ISSUER}/%')`).bind(picture, now, centralId)
  ]);
}

/** 第一次來的人：建立一位新會員。信箱欄位必填又不能重複，所以放每人不同的代用值（hglobalEmail）。 */
async function register(env: Env, { subject, name, picture }: Identity): Promise<string> {
  const email = hglobalEmail(subject), now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO users(id,email,name,avatar,role,rank,approvedRank,rankApproved,rankAuditStatus,rankAuditType,registerDate,lastActive)
    VALUES(?,?,?,?,'繁星家人','無','無',0,'pending','new_register',?,?) ON CONFLICT DO NOTHING`).bind(`u-${crypto.randomUUID()}`, email, name || HGLOBAL_NAME, picture, now, now).run();
  // 同時按兩次，或上次做到一半斷線：接著用已經建好的那一筆
  const user = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
  if (!user) throw new HttpError(409, '會員資料重複，請聯絡管理員', 'IDENTITY_CONFLICT');
  const centralId = await centralIdFor(env, user);
  if (!await claim(env, subject, centralId)) throw new HttpError(409, '會員資料重複，請聯絡管理員', 'IDENTITY_CONFLICT');
  return centralId;
}

async function link(request: Request, env: Env, identity: Identity, member: string) {
  const viewer = await loadViewer(request, env, new Headers());
  if (viewer?.id !== member) throw new HttpError(401, '請先用原本的方式登入，再連結寰宇帳號', 'LOGIN_REQUIRED');
  if (!await claim(env, identity.subject, viewer.centralId)) {
    throw new HttpError(409, await ownerOf(env, identity.subject)
      ? '這個寰宇帳號已經連到另一位會員，不能再連到這裡'
      : '你的帳號已經連結了另一個寰宇帳號，不能再連第二個', 'IDENTITY_CONFLICT');
  }
  await refresh(env, viewer.centralId, identity);
}

async function signIn(env: Env, identity: Identity, headers: Headers): Promise<boolean> {
  const known = await ownerOf(env, identity.subject);
  const centralId = known || await register(env, identity);
  await checkAccess(env, centralId);
  const viewer = await viewerOf(env, centralId); // 停用的會員在這裡擋下
  await refresh(env, centralId, identity);
  await createSession(env, viewer.id, headers);
  return !known;
}

/** 會員中心轉回來的網址：/auth/hglobal?code=…&state=… */
export async function hglobalReturn(request: Request, env: Env, url: URL): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', cookie('', 0));
  const query = url.searchParams;
  let result: string;
  try {
    const attempt = attemptOf(request, query.get('state'));
    if ((query.get('iss') ?? ISSUER) !== ISSUER) throw expired();
    const problem = query.get('error');
    if (problem === 'access_denied') throw new HttpError(400, attempt.link ? '已經取消，沒有連結寰宇帳號' : '已經取消，沒有登入', 'CANCELLED');
    if (problem === 'server_error' || problem === 'temporarily_unavailable') throw unavailable();
    if (problem || !query.get('code')) throw expired();
    const identity = await identityFrom(query.get('code')!, attempt);
    if (attempt.link) { await link(request, env, identity, attempt.link); result = 'linked'; }
    else result = await signIn(env, identity, headers) ? 'new' : 'ok';
  } catch (error) {
    if (!(error instanceof HttpError)) console.error('hglobal return failed', error);
    result = error instanceof HttpError ? error.message : '登入服務暫時忙碌，請稍後再試';
  }
  headers.set('Location', `/?login=${encodeURIComponent(result)}`);
  return new Response(null, { status: 303, headers });
}

export const hglobal: Module = {
  name: 'hglobal',
  routes: [
    // 拿到要前往的網址；link 是登入中的會員要連結自己的帳號
    route('POST', '/api/session/hglobal', 'public', { body: z.object({ link: z.boolean() }) }, async ({ body, viewer, headers }) => {
      if (body.link && !viewer) throw new HttpError(401, '請先用原本的方式登入，再連結寰宇帳號', 'LOGIN_REQUIRED');
      return { url: await start(body.link ? viewer!.id : '', headers) };
    })
  ]
};
