import type { Env } from './index';
import { RANK_ORDER_FOR_BATTERY } from '../shared/battery';
import { inAppBrowser, isPageVisit, withoutExternalFlag } from '../app/server/gate/inApp';
import { gatePage } from '../app/server/gate/page';

/**
 * 全站最外層的安全閘門。
 *
 * 內層路由是一層包一層長出來的，權限散在各處，漏掉任何一層就會出事。
 * 這裡在請求進去之前先確認身分，在資料出去之前先拿掉不該給的欄位：
 *   1. 會員批次修改、改版紀錄：只有超級管理員能寫。
 *   2. 身分一律以登入憑證為準，不採用請求內容自稱的 Email／會員編號。
 *   3. 音檔依獎銜、隱藏、VIP、電池解鎖逐檔檢查。
 *   4. 回應不帶別人的 Email、裝置代碼與個資。
 */

type Next = (request: Request, env: Env, ctx?: any) => Promise<Response>;
type Viewer = Record<string, any> | null;

const SESSION_COOKIE = 'echostars_session';
const OWNER_EMAIL = 'yukidu@gmail.com';
const RANKS = RANK_ORDER_FOR_BATTERY as readonly string[];
const FILE_PREFIX = '/api/r2/file/';
const TRACK_CACHE_MS = 30_000;

const email = (value: unknown) => String(value || '').trim().toLowerCase();
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

const isOwner = (viewer: Viewer) => Boolean(viewer) && email(viewer!.email) === OWNER_EMAIL;
const isStaff = (viewer: Viewer) => isOwner(viewer) || Boolean(viewer?.isAdminUser) ||
  viewer?.role === '獎銜審核員' || viewer?.role === '管理員';

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function sessionTokens(request: Request) {
  const found: string[] = [];
  const bearer = request.headers.get('Authorization')?.match(/^Bearer\s+([A-Za-z0-9_-]{30,})$/i)?.[1];
  if (bearer) found.push(bearer);
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === SESSION_COOKIE) {
      const value = part.slice(at + 1).trim();
      if (/^[A-Za-z0-9_-]{30,}$/.test(value)) found.push(value);
    }
  }
  return [...new Set(found)];
}

async function currentViewer(request: Request, env: Env): Promise<Viewer> {
  if (!env.DB) return null;
  for (const token of sessionTokens(request)) {
    try {
      const row: any = await env.DB.prepare(`SELECT u.* FROM auth_sessions s JOIN users u ON u.id = s.userId
        WHERE s.tokenHash = ? AND s.expiresAt > ? AND COALESCE(u.isBlocked,0) = 0 LIMIT 1`)
        .bind(await sha256(token), Date.now()).first();
      if (row) return row;
    } catch { return null; }
  }
  return null;
}

// ── 音檔權限 ────────────────────────────────────────────────────────────────

const normalizeRank = (value: unknown) => String(value || '').trim();

export function hasRankAccess(viewer: Viewer, requiredRank: unknown) {
  const required = normalizeRank(requiredRank);
  if (!required || required === '無' || required === '公開') return true;
  if (!viewer) return false;
  if (isStaff(viewer)) return true;
  if (!viewer.rankApproved) return false;
  const rank = normalizeRank(viewer.approvedRank || viewer.rank);
  if (/鑽石|皇冠|大使/.test(rank)) return true;
  const need = RANKS.indexOf(required);
  return need >= 0 && RANKS.indexOf(rank) >= need;
}

const ownsTrack = (viewer: Viewer, track: any) =>
  Boolean(viewer && email(viewer.email) && email(viewer.email) === email(track.uploaderEmail));

let trackIndex: { at: number; map: Map<string, any> } | null = null;

export function resetTrackIndex() { trackIndex = null; }

function fileKey(audioUrl: unknown) {
  const raw = String(audioUrl || '');
  const at = raw.indexOf(FILE_PREFIX);
  if (at < 0) return '';
  try { return decodeURIComponent(raw.slice(at + FILE_PREFIX.length).split(/[?#]/)[0]); } catch { return ''; }
}

async function tracksByFile(env: Env) {
  if (trackIndex && Date.now() - trackIndex.at < TRACK_CACHE_MS) return trackIndex.map;
  const columns = await env.DB.prepare('PRAGMA table_info(tracks)').all();
  const has = (name: string) => (columns.results || []).some((c: any) => c.name === name);
  const settings = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='track_visibility_settings'").first();
  const { results } = await env.DB.prepare(`SELECT t.id,t.audioUrl,t.requiredRank,t.isPrivateVip,t.uploaderEmail,
      ${has('vipExpiresAt') ? 't.vipExpiresAt' : 'NULL AS vipExpiresAt'},
      ${has('stickerUnlockCost') ? 't.stickerUnlockCost' : '0 AS stickerUnlockCost'},
      ${settings ? 'v.authorizedOnlyVisible AS hidden' : '0 AS hidden'}
    FROM tracks t ${settings ? 'LEFT JOIN track_visibility_settings v ON v.trackId = t.id' : ''}`).all();
  const map = new Map<string, any>();
  for (const row of results || []) { const key = fileKey((row as any).audioUrl); if (key) map.set(key, row); }
  trackIndex = { at: Date.now(), map };
  return map;
}

async function vipPasswordMatches(env: Env, track: any, password: string) {
  if (track.vipExpiresAt && Date.now() > Number(track.vipExpiresAt)) return false;
  if (!/^\d{4,12}$/.test(password)) return false;
  const row: any = await env.DB.prepare('SELECT password FROM vip_share_access WHERE trackId = ? LIMIT 1').bind(track.id).first().catch(() => null);
  return Boolean(row && String(row.password) === password);
}

export async function canPlay(env: Env, viewer: Viewer, track: any, vipPassword = '') {
  if (isOwner(viewer) || ownsTrack(viewer, track)) return true;
  if (!hasRankAccess(viewer, track.requiredRank)) return false;
  if (track.isPrivateVip && !await vipPasswordMatches(env, track, vipPassword)) return false;
  // 訪客可以免費聽公開分享的錄音（既有規則），所以只有登入會員需要檢查電池解鎖。
  if (viewer && Number(track.stickerUnlockCost || 0) > 0) {
    const row = await env.DB.prepare('SELECT 1 FROM sticker_unlocks WHERE userId = ? AND trackId = ? LIMIT 1')
      .bind(viewer.id, track.id).first().catch(() => null);
    if (!row) return false;
  }
  return true;
}

async function guardFile(request: Request, env: Env, ctx: any, next: Next) {
  const url = new URL(request.url);
  let key = '';
  try { key = decodeURIComponent(url.pathname.slice(FILE_PREFIX.length)); } catch { return json({ error: '檔案網址錯誤' }, 400); }

  // 封面、獎章、皇冠大使照片本來就公開；錄音與逐字稿一律檢查權限。
  const isPicture = /^(cover|Pin-Level|Success_Crown)\/[^/]+\.(jpe?g|png|webp)$/i.test(key);
  if (!isPicture) {
    if (!env.DB) return json({ error: '資料庫尚未連線' }, 503);
    const track = (await tracksByFile(env)).get(key);
    const viewer = await currentViewer(request, env);
    // 沒有對應音檔的上傳檔（例如剛上傳、尚未建檔）只給有上傳權限的人。
    const allowed = track
      ? await canPlay(env, viewer, track, url.searchParams.get('vip') || '')
      : isOwner(viewer) || Boolean(viewer?.isContributor || viewer?.canUpload);
    if (!allowed) return json({ error: '沒有這個檔案的存取權限' }, viewer ? 403 : 401);
  }

  const response = await next(request, env, ctx);
  const headers = new Headers(response.headers);
  const type = (headers.get('Content-Type') || '').toLowerCase();
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  if (!isPicture) headers.set('Cache-Control', 'private, max-age=3600');
  if (response.ok && !/^audio\//.test(type) && !/^image\/(jpeg|png|webp|gif|avif)/.test(type)) {
    headers.set('Content-Type', 'application/octet-stream');
    headers.set('Content-Disposition', 'attachment');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// ── 回應去識別化 ────────────────────────────────────────────────────────────

async function rewriteJson(response: Response, change: (data: any) => any) {
  if (!response.ok || !(response.headers.get('Content-Type') || '').includes('json')) return response;
  const data = await response.json().catch(() => undefined);
  if (data === undefined) return json({ error: '資料格式錯誤' }, 502);
  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(await change(data)), { status: response.status, headers });
}

function ownKeys(viewer: Viewer) {
  return new Set(viewer ? [email(viewer.email), String(viewer.id)] : []);
}

/** 舊資料有些欄位是「JSON 字串」而不是陣列；字串也要遮，並維持原本的型別回傳。 */
function maskList(value: unknown, mine: Set<string>): unknown {
  if (typeof value === 'string') {
    if (!value.trim()) return value;
    try { return JSON.stringify(maskList(JSON.parse(value), mine)); } catch { return '[]'; }
  }
  return Array.isArray(value) ? value.map((entry, i) => mine.has(String(entry).toLowerCase()) || mine.has(String(entry)) ? entry : `u${i}`) : value;
}

function maskRatings(value: any, mine: Set<string>): any {
  if (typeof value === 'string') {
    if (!value.trim()) return value;
    try { return JSON.stringify(maskRatings(JSON.parse(value), mine)); } catch { return '{}'; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, score], i) => [mine.has(key) || mine.has(key.toLowerCase()) ? key : `u${i}`, score]));
}

function safeTrack(track: any, viewer: Viewer) {
  if (!track || typeof track !== 'object' || isOwner(viewer)) return track;
  const mine = ownKeys(viewer);
  const { uploaderEmail, vipToken: _token, ...rest } = track;
  if (ownsTrack(viewer, track)) rest.uploaderEmail = uploaderEmail;
  if (String(rest.uploadedBy || '').includes('@') && !ownsTrack(viewer, track)) rest.uploadedBy = '';
  rest.likedBy = maskList(track.likedBy, mine);
  if ('favoritedBy' in track) rest.favoritedBy = maskList(track.favoritedBy, mine);
  rest.ratings = maskRatings(track.ratings, mine);
  return rest;
}

/** 隱藏的音檔只留給有權限播放的人；其餘音檔留在清單上，但鎖住的檔案由 guardFile 擋下。 */
const trackListed = (track: any, viewer: Viewer) =>
  !track?.authorizedOnlyVisible || isOwner(viewer) || ownsTrack(viewer, track) || hasRankAccess(viewer, track.requiredRank) && Boolean(viewer);

function safeComment(comment: any, viewer: Viewer) {
  if (!comment || typeof comment !== 'object' || isOwner(viewer)) return comment;
  const mine = ownKeys(viewer);
  const { authorEmail, deviceId: _device, ...rest } = comment;
  if (authorEmail && mine.has(email(authorEmail))) rest.authorEmail = authorEmail;
  // 前端用「有沒有 Email」分辨會員與訪客留言，改給布林值，不給 Email 本身。
  rest.isMember = Boolean(authorEmail);
  if (rest.likedBy) rest.likedBy = maskList(rest.likedBy, mine);
  return rest;
}

const PUBLIC_MEMBER_FIELDS = ['id', 'name', 'avatar', 'googleAvatar', 'rank', 'approvedRank', 'rankApproved', 'center', 'motto', 'zodiac', 'talentNumber', 'lifeNumber'];
function safeMember(member: any, viewer: Viewer) {
  if (!member || typeof member !== 'object' || (viewer && String(member.id) === String(viewer.id))) return member;
  return Object.fromEntries(PUBLIC_MEMBER_FIELDS.filter(key => key in member).map(key => [key, member[key]]));
}

/** 遞迴拿掉所有 Email 類欄位（排行榜等巢狀資料）。 */
function dropEmails(value: any, mine: Set<string>): any {
  if (Array.isArray(value)) return value.map(item => dropEmails(item, mine));
  if (!value || typeof value !== 'object') return value;
  const out: any = {};
  for (const [key, entry] of Object.entries(value)) {
    if (/^(phone|birthday|birthDate|amwayId|deviceId|residence|notes)$/.test(key)) continue;
    if (typeof entry === 'string' && entry.includes('@') && /email|identifier|uploadedBy/i.test(key)) {
      if (mine.has(entry.toLowerCase())) out[key] = entry;
      continue;
    }
    out[key] = dropEmails(entry, mine);
  }
  return out;
}

// ── 寫入身分 ────────────────────────────────────────────────────────────────

const IDENTITY_KEYS = ['userEmail', 'userId', 'actorEmail', 'auditorEmail', 'authorEmail', 'memberId', 'identifier', 'userIdOrDeviceId'];
const COMMUNITY_WRITE = /^\/api\/(tracks\/[^/]+\/(like|rate|play|favorite|unfavorite|keywords|comments)|comments|favorites|playback|keywords|share-events|member-hidden-speakers|member-hidden)/;
const looksLikeDevice = (value: unknown) => /^(dev-[A-Za-z0-9_-]{6,}|[0-9a-f]{8}-[0-9a-f-]{27})$/.test(String(value || ''));

async function withVerifiedIdentity(request: Request, viewer: Viewer) {
  const url = new URL(request.url);
  for (const key of IDENTITY_KEYS) if (url.searchParams.has(key)) {
    if (!viewer) url.searchParams.delete(key);
    else url.searchParams.set(key, /email/i.test(key) ? email(viewer.email) : String(viewer.id));
  }
  const type = request.headers.get('Content-Type') || '';
  const raw = await request.text();
  const headers = new Headers(request.headers);
  headers.delete('Content-Length');
  if (!raw || !type.includes('json')) return new Request(url.toString(), { method: request.method, headers, body: raw || undefined });
  let body: any;
  try { body = JSON.parse(raw); } catch { body = null; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return new Request(url.toString(), { method: request.method, headers, body: raw });
  for (const key of IDENTITY_KEYS) if (key in body) {
    if (viewer) body[key] = /email/i.test(key) ? viewer.email : String(viewer.id);
    else if (/identifier|DeviceId/.test(key) && looksLikeDevice(body[key])) continue;
    else delete body[key];
  }
  if (!viewer && !body.identifier && looksLikeDevice(body.deviceId)) body.identifier = body.deviceId;
  if ('isAdmin' in body) body.isAdmin = isStaff(viewer);
  return new Request(url.toString(), { method: request.method, headers, body: JSON.stringify(body) });
}

// ── 入口 ────────────────────────────────────────────────────────────────────

function withSecurityHeaders(response: Response, hostname: string) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (hostname === 'echo.starry.phd' && !headers.has('Content-Security-Policy')) {
    headers.set('X-Frame-Options', 'SAMEORIGIN');
    headers.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function gate(request: Request, env: Env, ctx: any, next: Next): Promise<Response> {
  const { pathname: path } = new URL(request.url);
  const method = request.method.toUpperCase();
  const reading = method === 'GET' || method === 'HEAD';

  if (path.startsWith(FILE_PREFIX) && reading) return guardFile(request, env, ctx, next);

  if ((path === '/api/admin/users/batch' || path === '/api/changelog') && !reading && method !== 'OPTIONS') {
    const viewer = await currentViewer(request, env);
    if (!isOwner(viewer)) return json({ error: viewer ? '只有超級管理員可執行此操作' : '請先登入' }, viewer ? 403 : 401);
    // 舊版的 POST 批次介面能改任何權限欄位，前端早已改用 PUT。
    if (path === '/api/admin/users/batch' && method !== 'PUT') return json({ error: '此介面已停用' }, 410);
    return next(request, env, ctx);
  }

  if (path === '/api/r2/upload' && method === 'POST') {
    const form = await request.clone().formData().catch(() => null);
    const file: any = form?.get('file') || form?.get('audio');
    const ext = String(file?.name || '').split('.').pop()?.toLowerCase() || '';
    if (String(form?.get('fileType') || '').toLowerCase() === 'cover' && !['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      return json({ error: '封面只接受 JPG、PNG、WEBP 圖片' }, 415);
    }
    return next(request, env, ctx);
  }

  if (COMMUNITY_WRITE.test(path) && ['POST', 'PUT', 'DELETE'].includes(method)) {
    const viewer = await currentViewer(request, env);
    const response = await next(await withVerifiedIdentity(request, viewer), env, ctx);
    if (path.startsWith('/api/playback')) return response;
    return rewriteJson(response, data => {
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const mine = ownKeys(viewer);
        if (data.likedBy) data.likedBy = maskList(data.likedBy, mine);
        if (data.favoritedBy) data.favoritedBy = maskList(data.favoritedBy, mine);
        if (data.ratings) data.ratings = maskRatings(data.ratings, mine);
        if (data.track) data.track = safeTrack(data.track, viewer);
        // 訪客剛送出的留言要留著自己的裝置代碼，才能接著修改。
        if ('authorName' in data && viewer) return safeComment(data, viewer);
      }
      return data;
    });
  }

  if (path === '/api/tracks' && method === 'POST' || /^\/api\/tracks\/[^/]+$/.test(path) && (method === 'PUT' || method === 'DELETE')) {
    const viewer = await currentViewer(request, env);
    if (method === 'PUT' && viewer && !isOwner(viewer) && env.DB) {
      const row: any = await env.DB.prepare('SELECT uploaderEmail FROM tracks WHERE id = ?').bind(decodeURIComponent(path.split('/')[3])).first();
      if (row && !ownsTrack(viewer, row)) return json({ error: '只能修改自己上傳的音檔' }, 403);
    }
    const response = await next(request, env, ctx);
    resetTrackIndex();
    return response;
  }

  if (!reading) return next(request, env, ctx);

  if (path === '/api/tracks') {
    const viewer = await currentViewer(request, env);
    return rewriteJson(await next(request, env, ctx), data => Array.isArray(data)
      ? data.filter(track => trackListed(track, viewer)).map(track => safeTrack(track, viewer)) : data);
  }
  if (path === '/api/comments' || /^\/api\/tracks\/[^/]+\/comments$/.test(path)) {
    const viewer = await currentViewer(request, env);
    return rewriteJson(await next(request, env, ctx), data => Array.isArray(data) ? data.map(row => safeComment(row, viewer)) : data);
  }
  if (path === '/api/users') {
    const viewer = await currentViewer(request, env);
    const response = await next(request, env, ctx);
    return isStaff(viewer) ? response : rewriteJson(response, data => Array.isArray(data) ? data.map(row => safeMember(row, viewer)) : data);
  }
  if (path === '/api/leaderboard') {
    const viewer = await currentViewer(request, env);
    return rewriteJson(await next(request, env, ctx), data => dropEmails(data, ownKeys(viewer)));
  }
  if (path.startsWith('/api/playback/history/') || path === '/api/member-learning-card-stats') {
    const viewer = await currentViewer(request, env);
    if (!viewer) return json({ error: '請先登入' }, 401);
    const url = new URL(request.url);
    const wanted = path.startsWith('/api/playback/history/')
      ? decodeURIComponent(path.slice('/api/playback/history/'.length)) : url.searchParams.get('member') || '';
    const self = !wanted || wanted === String(viewer.id) || email(wanted) === email(viewer.email);
    if (!self && !isStaff(viewer)) return json({ error: '只能查看自己的收聽紀錄' }, 403);
  }
  return next(request, env, ctx);
}

export async function secureFetch(request: Request, env: Env, ctx: any, next: Next): Promise<Response> {
  const { hostname, pathname } = new URL(request.url);
  if (hostname !== 'id.starry.phd' && isPageVisit(request, pathname)) {
    const app = inAppBrowser(request.headers.get('User-Agent'), request.headers.get('Cookie'));
    if (app) return gatePage(app);
    const clean = withoutExternalFlag(request.url);
    if (clean) return new Response(null, { status: 302, headers: { Location: clean, 'Cache-Control': 'no-store' } });
  }
  return withSecurityHeaders(await gate(request, env, ctx, next), hostname);
}
