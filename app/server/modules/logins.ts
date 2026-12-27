import { z } from 'zod';
import { NAMELESS, WAYS, realEmail, standInEmail, type MergeOffer, type Way } from '../../shared/logins';
import { route, type Module } from '../core/api';
import type { Env } from '../core/env';
import { HttpError, isUniqueError, randomToken, readCookie, sha256 } from '../core/http';
import { centralIdFor } from '../core/members';
import { PROVIDERS, begin, expired, identify, isRedirectWay, label, unavailable, type Attempt, type Identity, type RedirectWay } from '../core/oidc';
import { createSession, loadViewer, type Viewer } from '../core/viewer';
import { mergeMembers, planMerge } from '../members/merge';
import { GOOGLE_LINK, GOOGLE_OWNERS, GOOGLE_PENDING, checkAccess, memberFor, oneTimeCookie, rememberIdentity, signIn as signInGoogle, verifyGoogle, viewerOf } from './session';

/**
 * 四種登入方式怎麼對應到會員，規則都一樣：
 * - 認人只看對方給的固定編號，記在中央會員資料庫的 identities，主鍵保證一個編號只屬於一位會員。
 * - 絕不用名字或信箱合併帳號；原本就有帳號的人，登入後自己到「我的」連結。
 * - 要連結的編號已經是另一個帳號的：這時兩個帳號他都剛登入過，證明是同一個人，就問他要不要合併，他按了才合併。
 * - 寰宇的會員可能換過編號：會員中心給的「以前的編號」確認過是同一個人，照那些編號找到他的帳號。
 * - 對方給的信箱只存著聯絡用，絕不拿來認人。
 * - 登入成功就用回聲自己的登入狀態，不存對方的任何憑證，所以對方連不上也不會有人被登出。
 */
const COOKIE = '__Host-echo_login';
const CANCELLED = ['access_denied', 'user_cancelled_authorize'];

function attemptOf(request: Request, way: RedirectWay, state: string | null): Attempt {
  let attempt: Partial<Attempt> = {};
  try { attempt = JSON.parse(decodeURIComponent(readCookie(request, COOKIE))) || {}; } catch { /* 沒有或壞掉，當作逾時 */ }
  if (!state || !attempt.nonce || !attempt.verifier || attempt.state !== state || attempt.way !== way) throw expired();
  return attempt as Attempt;
}

const ownerOf = (env: Env, way: Way, subject: string): Promise<string | null> =>
  env.STARRY_ID_DB.prepare('SELECT userId FROM identities WHERE provider=? AND providerSubject=?').bind(way, subject).first('userId');

/** 這位會員有沒有連結某一種。「+provider」是要資料庫用會員代碼的索引；不加的話會把用那種方式的會員全部讀一遍。 */
export const HAS_WAY = 'SELECT 1 FROM identities WHERE userId=?1 AND +provider=?2';

/** 這幾個編號分別是哪些會員的，照編號的順序，不重複。 */
async function ownersOf(env: Env, way: Way, subjects: string[]): Promise<string[]> {
  const { results } = await env.STARRY_ID_DB.prepare('SELECT providerSubject AS subject,userId FROM identities WHERE provider=? AND providerSubject IN (SELECT value FROM json_each(?))').bind(way, JSON.stringify(subjects)).all();
  return [...new Set(subjects.flatMap(subject => results.find((row: any) => row.subject === subject)?.userId ?? []))] as string[];
}

/** 把編號記到這位會員。同時有兩個請求也不會錯：編號已經有主人，或會員已經有同一種的別的編號，就不寫入。previous 是同一個人以前的編號，不算別的。 */
async function claim(env: Env, way: Way, subject: string, centralId: string, previous: string[] = []): Promise<boolean> {
  await env.STARRY_ID_DB.prepare(`INSERT INTO identities(provider,providerSubject,userId,providerEmail,emailVerified,createdAt,lastSeenAt)
    SELECT ?2,?3,?1,NULL,0,?4,?4 WHERE NOT EXISTS(${HAS_WAY} AND providerSubject NOT IN (SELECT value FROM json_each(?5))) ON CONFLICT DO NOTHING`).bind(centralId, way, subject, Date.now(), JSON.stringify(previous)).run();
  return await ownerOf(env, way, subject) === centralId;
}

const taken = (way: Way) => new HttpError(409, `這個${label(way)}${way === 'hglobal' ? '' : '帳號'}已經連到另一位會員，不能再連到這裡`, 'IDENTITY_CONFLICT');
const another = (way: Way) => new HttpError(409, `你的帳號已經連結了另一個${label(way)}${way === 'hglobal' ? '' : '帳號'}，不能再連第二個`, 'IDENTITY_CONFLICT');
async function claimFor(env: Env, way: Way, subject: string, viewer: Viewer, previous: string[] = []) {
  if (!await claim(env, way, subject, viewer.centralId, previous)) throw await ownerOf(env, way, subject) ? taken(way) : another(way);
}

// ── 合併兩個帳號 ─────────────────────────────────────────────────────────────

const MERGE = '__Host-echo_merge', MERGE_SECONDS = 600;
/** 會員中心確認過兩個帳號是同一個人。寫在代碼最前面，代碼整個雜湊過才存，所以改不了。 */
const CONFIRMED = 'same~';
/** 記住「他剛才也登入了另一個帳號」：代碼雜湊後存進登入狀態，十分鐘內有效，而且只認現在登入的這個人。 */
async function offerMerge(env: Env, viewer: Viewer, other: string, way: Way, headers: Headers, confirmed = false): Promise<'merge'> {
  await checkAccess(env, other);
  const owner = await viewerOf(env, other); // 停用的會員在這裡擋下
  await planMerge(env, viewer, owner, confirmed ? way : undefined); // 不能合併的，現在就說清楚
  const token = `${confirmed ? CONFIRMED : ''}${randomToken()}`, now = Date.now();
  await env.DB.prepare('INSERT INTO auth_sessions(tokenHash,userId,expiresAt,createdAt) VALUES(?,?,?,?)').bind(await sha256(token), owner.id, now + MERGE_SECONDS * 1000, now).run();
  headers.append('Set-Cookie', oneTimeCookie(MERGE, `${token}.${way}.${viewer.id}`, MERGE_SECONDS));
  return 'merge';
}

async function pendingMerge(request: Request, env: Env, viewer: Viewer) {
  const [token, way, forWhom] = readCookie(request, MERGE).split('.'), kind = WAYS.find(item => item === way);
  if (!token || !kind || forWhom !== viewer.id) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare('SELECT u.centralId FROM auth_sessions s JOIN users u ON u.id=s.userId WHERE s.tokenHash=? AND s.expiresAt>?').bind(hash, Date.now()).first();
  if (!row?.centralId) return null;
  const confirmed = token.startsWith(CONFIRMED);
  return { hash, way: kind, confirmed, plan: await planMerge(env, viewer, await viewerOf(env, row.centralId), confirmed ? kind : undefined) };
}

async function endMerge(env: Env, hash: string | undefined, headers: Headers) {
  if (hash) await env.DB.prepare('DELETE FROM auth_sessions WHERE tokenHash=?').bind(hash).run();
  headers.append('Set-Cookie', oneTimeCookie(MERGE, '', 0));
}

/** 名字只補「還沒有名字」的；大頭照只換沒有設定過、或本來就是同一家的，自己上傳的不動。 */
async function refresh(env: Env, way: RedirectWay, centralId: string, { subject, name, picture, email, emailVerified }: Identity) {
  const now = Date.now(), db = env.STARRY_ID_DB;
  await db.batch([
    db.prepare('UPDATE identities SET lastSeenAt=? WHERE provider=? AND providerSubject=?').bind(now, way, subject),
    ...(email ? [db.prepare('UPDATE identities SET providerEmail=?,emailVerified=? WHERE provider=? AND providerSubject=?').bind(email, Number(emailVerified), way, subject)] : []),
    db.prepare("UPDATE profiles SET name=?1,updatedAt=?2 WHERE userId=?3 AND ?1<>'' AND COALESCE(name,'') IN ('',?4,?5,?6)").bind(name, now, centralId, NAMELESS.hglobal, NAMELESS.line, NAMELESS.apple),
    db.prepare(`UPDATE profiles SET avatar=?1,updatedAt=?2 WHERE userId=?3 AND ?1<>'' AND COALESCE(avatar,'')<>?1
      AND (COALESCE(avatar,'') IN ('','👤') OR avatar LIKE ?4)`).bind(picture, now, centralId, `${PROVIDERS[way].pictures}%`)
  ]);
}

/** 第一次來的人：建立一位新會員。信箱欄位必填又不能重複，所以放每人不同的代用值。 */
async function register(env: Env, way: RedirectWay, { subject, name, picture }: Identity): Promise<string> {
  const email = standInEmail(way, subject), now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO users(id,email,name,avatar,role,rank,approvedRank,rankApproved,rankAuditStatus,rankAuditType,registerDate,lastActive)
    VALUES(?,?,?,?,'繁星家人','無','無',0,'pending','new_register',?,?) ON CONFLICT DO NOTHING`).bind(`u-${crypto.randomUUID()}`, email, name || NAMELESS[way], picture, now, now).run();
  // 同時按兩次，或上次做到一半斷線：接著用已經建好的那一筆
  const user = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
  const centralId = user && await centralIdFor(env, user);
  if (!centralId || !await claim(env, way, subject, centralId)) throw new HttpError(409, '會員資料重複，請聯絡管理員', 'IDENTITY_CONFLICT');
  return centralId;
}

async function signIn(env: Env, way: RedirectWay, identity: Identity, headers: Headers): Promise<string> {
  const { subject, previous } = identity, [known, other] = await ownersOf(env, way, [subject, ...previous]);
  const centralId = known || await register(env, way, identity);
  await checkAccess(env, centralId);
  const viewer = await viewerOf(env, centralId); // 停用的會員在這裡擋下
  // 只有以前的編號有帳號：直接用那個帳號，現在的編號也連上去
  if (known && previous.length) await claim(env, way, subject, known, previous);
  await refresh(env, way, centralId, identity);
  // 兩個編號各有帳號：先登入現在這個，再問要不要合併。不能合併也不影響登入，說明原因就好
  const result = other ? await offerMerge(env, viewer, other, way, headers, true).then(() => 'ok:merge', error => {
    if (!(error instanceof HttpError)) throw error;
    return error.code === 'IDENTITY_CONFLICT' ? `ok:${error.message}` : 'ok';
  }) : known ? 'ok' : 'new';
  await createSession(env, viewer.id, headers);
  return result;
}

/**
 * 把 Google 連到現在的帳號。Google 登入會同時核對 Email，所以沒有信箱的會員在這裡補上真的 Email；
 * 用這個 Google 本來就會登入另一個帳號的，問要不要合併；對不起來的就拒絕。
 */
async function linkGoogle(env: Env, viewer: Viewer, credential: string, headers: Headers): Promise<'merge' | 'linked'> {
  const identity = await verifyGoogle(credential), { subject, email } = identity;
  const user = await env.DB.prepare('SELECT email,googleSubject FROM users WHERE id=?').bind(viewer.id).first();
  if (user.googleSubject && user.googleSubject !== subject) throw another('google');
  const [local, central] = await Promise.all([
    env.DB.prepare(GOOGLE_OWNERS).bind(subject, email).all(),
    env.STARRY_ID_DB.prepare('SELECT 1 AS yes FROM users WHERE LOWER(TRIM(primaryEmail))=?1 AND id<>?2').bind(email, viewer.centralId).first()
  ]);
  if (local.results.length === 1 && local.results[0].id !== viewer.id) {
    // 照平常用 Google 登入的規則確認是那個帳號（會擋掉停用的、綁了別的 Google 的）
    const { user: owner } = await memberFor(env, identity), other = await centralIdFor(env, owner);
    await rememberIdentity(env, other, identity);
    return offerMerge(env, viewer, other, 'google', headers);
  }
  if (central || local.results.some((row: any) => row.id !== viewer.id)) throw taken('google');
  const own = realEmail(user.email).trim().toLowerCase();
  if (own && own !== email) throw new HttpError(409, '你的帳號登記的是另一個 Email，請選那個 Email 的 Google 帳號', 'IDENTITY_CONFLICT');
  await claimFor(env, 'google', subject, viewer);
  try {
    if (!own) await env.STARRY_ID_DB.prepare('UPDATE users SET primaryEmail=?,updatedAt=? WHERE id=?').bind(email, Date.now(), viewer.centralId).run();
    await env.DB.prepare('UPDATE users SET email=?,googleSubject=? WHERE id=?').bind(email, subject, viewer.id).run();
  } catch (error) { throw isUniqueError(error) ? taken('google') : error; }
  await rememberIdentity(env, viewer.centralId, identity);
  return 'linked';
}

const go = (headers: Headers, result: string) => { headers.set('Location', `/?login=${encodeURIComponent(result)}`); return new Response(null, { status: 303, headers }); };
const explain = (way: Way, error: unknown) => {
  if (error instanceof HttpError) return error.message;
  console.error('login return failed', way, error);
  return '登入服務暫時忙碌，請稍後再試';
};

/** 對方轉回來的網址：/auth/<方式>?code=…&state=… */
export async function loginReturn(request: Request, env: Env, url: URL, way: Way): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (request.method === 'POST') {
    // Apple 從它的網站 POST 過來，瀏覽器不會帶上我們的 Cookie；轉成自己的 GET 就會帶。這一步不改任何資料。
    const form = await request.formData().catch(() => null), query = new URLSearchParams();
    for (const key of ['code', 'state', 'error', 'user']) { const value = form?.get(key); if (typeof value === 'string') query.set(key, value.slice(0, 2000)); }
    headers.set('Location', `${url.pathname}?${query}`);
    return new Response(null, { status: 303, headers });
  }
  if (!isRedirectWay(way)) return googleReturnLink(request, env, headers);
  headers.append('Set-Cookie', oneTimeCookie(COOKIE, '', 0));
  const query = url.searchParams;
  try {
    const attempt = attemptOf(request, way, query.get('state')), problem = query.get('error')?.toLowerCase();
    if ((query.get('iss') ?? PROVIDERS[way].issuer) !== PROVIDERS[way].issuer) throw expired();
    if (problem && CANCELLED.includes(problem)) return go(headers, attempt.link ? `已經取消，沒有連結${label(way)}`.trim() : '已經取消，沒有登入');
    if (problem === 'server_error' || problem === 'temporarily_unavailable') throw unavailable(way);
    if (problem || !query.get('code')) throw expired();
    const identity = await identify(env, attempt, query.get('code')!, query.get('user'));
    if (!attempt.link) return go(headers, await signIn(env, way, identity, headers));
    const viewer = await loadViewer(request, env, new Headers());
    if (viewer?.id !== attempt.link) throw new HttpError(401, '請先用原本的方式登入，再連結', 'LOGIN_REQUIRED');
    const { subject, previous } = identity, owners = await ownersOf(env, way, [subject, ...previous]), owner = owners.find(id => id !== viewer.centralId);
    if (owner) return go(headers, await offerMerge(env, viewer, owner, way, headers, owners.includes(viewer.centralId)));
    await claimFor(env, way, subject, viewer, previous);
    await refresh(env, way, viewer.centralId, identity);
    return go(headers, `linked:${way}`);
  } catch (error) { return go(headers, explain(way, error)); }
}

/** iPhone 連結 Google：憑證由 googleReturn 暫放在 Cookie，在這裡才看得到是誰登入著。沒有人登入，就當作一般登入。 */
async function googleReturnLink(request: Request, env: Env, headers: Headers): Promise<Response> {
  headers.append('Set-Cookie', oneTimeCookie(GOOGLE_PENDING, '', 0));
  try {
    const credential = readCookie(request, GOOGLE_PENDING);
    if (!credential) throw expired();
    const viewer = await loadViewer(request, env, new Headers());
    if (!viewer) return go(headers, (await signInGoogle(env, credential, headers)).isNew ? 'new' : 'ok');
    return go(headers, await linkGoogle(env, viewer, credential, headers) === 'merge' ? 'merge' : 'linked:google');
  } catch (error) { return go(headers, explain('google', error)); }
}

export const logins: Module = {
  name: 'logins',
  routes: [
    route('POST', '/api/session/google', 'member', { body: z.object({ credential: z.string().min(20).max(8000) }) }, async ({ env, viewer, body, headers }) => ({ merge: await linkGoogle(env, viewer, body.credential, headers) === 'merge' })),
    // 連結時發現那是自己的另一個帳號：看內容、合併、先不要
    route('GET', '/api/session/merge', 'member', {}, async ({ env, viewer, request }): Promise<{ offer: MergeOffer | null }> => {
      const pending = await pendingMerge(request, env, viewer);
      return { offer: pending && { way: pending.way, confirmed: pending.confirmed, ...pending.plan.offer } };
    }),
    route('POST', '/api/session/merge', 'member', {}, async ({ env, viewer, request, headers }) => {
      const pending = await pendingMerge(request, env, viewer);
      if (!pending) throw new HttpError(409, '等太久了，請再按一次連結', 'LOGIN_REQUIRED');
      await mergeMembers(env, pending.plan);
      await endMerge(env, pending.hash, headers);
    }),
    route('DELETE', '/api/session/merge', 'member', {}, async ({ env, viewer, request, headers }) => endMerge(env, (await pendingMerge(request, env, viewer).catch(() => null))?.hash, headers)),
    // iPhone 的 Google 登入會整頁跳走，先記下「這次是要連結」
    route('POST', '/api/session/google/start', 'member', {}, async ({ headers }) => { headers.append('Set-Cookie', oneTimeCookie(GOOGLE_LINK, '1', 600, 'None')); }),
    // 拿到要前往的網址；link 是登入中的會員要連結自己的帳號
    route('POST', '/api/session/:way{hglobal|line|apple}', 'public', { body: z.object({ link: z.boolean(), stay: z.boolean().optional() }) }, async ({ env, params, body, viewer, headers }) => {
      if (body.link && !viewer) throw new HttpError(401, '請先用原本的方式登入，再連結', 'LOGIN_REQUIRED');
      const { url, attempt } = await begin(env, params.way as RedirectWay, body.link ? viewer!.id : '', body.stay);
      headers.append('Set-Cookie', oneTimeCookie(COOKIE, encodeURIComponent(JSON.stringify(attempt)), 600));
      return { url };
    })
  ]
};
