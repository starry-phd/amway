import { pinyin } from 'pinyin-pro';
import { z } from 'zod';
import { canEditTrack } from '../../shared/access';
import { VIP_DAYS, type ShareLink, type VipShare } from '../../shared/discussion';
import { DAY, minutesLabel } from '../../shared/time';
import { route, type Context, type Module } from '../core/api';
import type { Env } from '../core/env';
import { rateLimit } from '../core/guest';
import { HttpError, forbidden, isUniqueError, sha256 } from '../core/http';
import { accessOf, coverUrls, issueGrant, openTrack } from '../core/tracks';
import type { Viewer } from '../core/viewer';
import { migrate } from '../db/migrate';

/**
 * 分享網址：公開錄音是 /share/HU-ZHI-GANG-001，私密錄音是 /share/HU-ZHI-GANG-S001?密碼。
 * 發出去的網址會一直留在大家的聊天室裡，所以編過的號碼不再更動，格式也不能改。
 */
const SLUG = /^[A-Z0-9]+(?:-[A-Z0-9]+)*-S?\d{3}$/;
const isVipSlug = (slug: string) => /-S\d{3}$/.test(slug);

/** 講師名字換成大寫漢語拼音：胡志鋼 → HU-ZHI-GANG。 */
export function romanize(name: string): string {
  const syllables = pinyin(name.trim(), { toneType: 'none', type: 'array', surname: 'head', traditional: true, nonZh: 'consecutive', v: false });
  return syllables.flatMap(part => part.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/)).filter(Boolean).join('-') || 'SPEAKER';
}

async function shareSlug(env: Env, row: any): Promise<string> {
  const vip = Boolean(row.isPrivateVip);
  const base = `${romanize(String(row.speaker || ''))}-${vip ? 'S' : ''}`;
  let current = String(row.shareSlug || '');
  for (let attempt = 0; attempt < 6; attempt += 1) {
    // 公開與私密互相切換時一定要換號碼，否則舊連結會打開不該打開的東西
    if (SLUG.test(current) && isVipSlug(current) === vip) return current;
    const last = Number(await env.DB.prepare(`SELECT MAX(CAST(SUBSTR(shareSlug,-3) AS INTEGER)) AS n FROM tracks
      WHERE shareSlug BETWEEN ?1||'000' AND ?1||'999' AND shareSlug<>'' AND LENGTH(shareSlug)=LENGTH(?1)+3`).bind(base).first('n'));
    if (last >= 999) throw new HttpError(409, '這位講師的分享編號已經用完，請聯絡管理員');
    const next = base + String(last + 1).padStart(3, '0');
    try {
      if (await env.DB.prepare("UPDATE tracks SET shareSlug=?1 WHERE id=?2 AND COALESCE(shareSlug,'')=?3 RETURNING id").bind(next, row.id, current).first()) return next;
    } catch (error) { if (!isUniqueError(error)) throw error; }
    current = String(await env.DB.prepare('SELECT shareSlug FROM tracks WHERE id=?').bind(row.id).first('shareSlug') || '');
  }
  throw new HttpError(409, '分享網址正在建立，請再按一次');
}

const isBlocked = (row: any) => Boolean(row.authorizedOnlyVisible) && !row.hiddenShareAllowed;
const expired = (row: any) => Boolean(row.vipExpiresAt) && Date.now() > Number(row.vipExpiresAt);
/** 分享頁是公開的，機器人會一直試：格式不對就不查；shareSlug<>'' 不能省，少了它就用不到索引，會每次掃完整張表。 */
const findBySlug = async (env: Env, slug: string) => {
  const row = SLUG.test(slug) ? await env.DB.prepare("SELECT * FROM tracks WHERE shareSlug=? AND shareSlug<>''").bind(slug).first() : null;
  return row && !isBlocked(row) && isVipSlug(slug) === Boolean(row.isPrivateVip) ? row : null;
};

/** 核對密碼並發給通行證。先算次數再比對，猜滿上限後連正確的密碼也不會透露。 */
async function open({ env, request }: Pick<Context, 'env' | 'request'>, row: any, password = '') {
  if (row.isPrivateVip) {
    if (expired(row)) throw new HttpError(410, '這個私密分享已經過期，請向分享給你的人索取新的連結', 'SHARE_EXPIRED');
    if (!password) throw new HttpError(403, '這是私密錄音，請輸入分享密碼', 'PASSWORD_REQUIRED');
    const key = `vip:${row.id}:${(await sha256(request.headers.get('CF-Connecting-IP') || 'local')).slice(0, 24)}`;
    await rateLimit(env, key, 10, 3600, '密碼錯太多次了，請一小時後再試，或向分享給你的人確認密碼');
    if (password !== await env.DB.prepare('SELECT password FROM vip_share_access WHERE trackId=?').bind(row.id).first('password')) {
      throw new HttpError(403, '密碼不正確，請再確認一次', 'PASSWORD_WRONG');
    }
    await env.DB.prepare('DELETE FROM rate_limits WHERE key=?').bind(key).run();
  }
  return { trackId: row.id as string, grant: await issueGrant(env, row) };
}

/** 私密分享的設定只有超級管理員和上傳者能看、能改。 */
async function openVip(context: Pick<Context<Viewer>, 'env' | 'request' | 'viewer' | 'reader' | 'params'>) {
  const { row } = await openTrack(context, context.params.id);
  if (!canEditTrack(context.viewer, accessOf(row))) throw forbidden('只有上傳者可以管理私密分享');
  if (!row.isPrivateVip) throw new HttpError(409, '這場錄音沒有設成私密，直接按「分享」就可以了');
  if (isBlocked(row)) throw forbidden('這場錄音目前隱藏，而且不開放分享');
  return row;
}

const vipShare = (origin: string, row: any, password: string): VipShare => ({
  url: password && isVipSlug(row.shareSlug || '') ? `${origin}/share/${row.shareSlug}?${password}` : '', password, days: Number(row.vipDurationDays) || 0, expiresAt: Number(row.vipExpiresAt) || null
});

const randomPassword = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
const digits = z.string().trim().regex(/^\d{4,12}$/, '密碼要是 4 到 12 個數字');

export const share: Module = {
  name: 'share',
  routes: [
    route('POST', '/api/tracks/:id/share', 'public', {}, async (context): Promise<ShareLink> => {
      const { env, viewer, url, params } = context;
      const { row } = await openTrack(context, params.id);
      if (isBlocked(row)) throw forbidden('這場錄音目前隱藏，不開放分享');
      if (row.isPrivateVip) throw forbidden('這是私密錄音，只能由上傳者提供連結和密碼');
      const slug = await shareSlug(env, row);
      // 同一分鐘內重複按只算一次分享
      if (viewer) await env.DB.prepare('INSERT OR IGNORE INTO share_events(id,userId,userEmail,trackId,createdAt) VALUES(?,?,?,?,?)')
        .bind(`share-${viewer.id}-${row.id}-${Math.floor(Date.now() / 60_000)}`, viewer.id, viewer.email, row.id, Date.now()).run();
      return { url: `${url.origin}/share/${slug}`, title: row.title, text: `${row.speaker}《${row.title}》` };
    }),
    route('GET', '/api/tracks/:id/vip', 'member', {}, async (context): Promise<VipShare> => {
      const row = await openVip(context);
      return vipShare(context.url.origin, row, String(await context.env.DB.prepare('SELECT password FROM vip_share_access WHERE trackId=?').bind(row.id).first('password') || ''));
    }),
    /** 產生或重設：沒給密碼就換一組新的，舊連結立刻失效；days 沒給就維持原本的期限，0 是永久。 */
    route('PUT', '/api/tracks/:id/vip', 'member', { body: z.object({ password: digits.optional(), days: z.literal([...VIP_DAYS]).optional() }) }, async (context): Promise<VipShare> => {
      const { env, body, url } = context;
      const row = await openVip(context);
      const shareCode = await shareSlug(env, row);
      const password = body.password || randomPassword();
      const days = body.days ?? (Number(row.vipDurationDays) || 0);
      const expiresAt = body.days === undefined ? row.vipExpiresAt ?? null : days ? Date.now() + days * DAY : null;
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO vip_share_access(trackId,password,updatedAt) VALUES(?,?,?) ON CONFLICT(trackId) DO UPDATE SET password=excluded.password,updatedAt=excluded.updatedAt`).bind(row.id, password, Date.now()),
        env.DB.prepare('UPDATE tracks SET vipToken=NULL,vipExpiresAt=?,vipDurationDays=? WHERE id=?').bind(expiresAt, days, row.id)
      ]);
      return vipShare(url.origin, { shareSlug: shareCode, vipDurationDays: days, vipExpiresAt: expiresAt }, password);
    }),
    /** 在詳細頁輸入密碼。 */
    route('POST', '/api/tracks/:id/vip/open', 'public', { body: z.object({ password: digits }) }, async context => {
      const { row } = await openTrack(context, context.params.id);
      return open(context, row, context.body.password);
    }),
    /** 從分享網址進來。 */
    route('POST', '/api/share/:slug/open', 'public', { body: z.object({ password: digits.optional() }) }, async context => {
      const row = await findBySlug(context.env, context.params.slug);
      if (!row) throw new HttpError(404, '這個分享連結不存在，或分享的人已經把它收回了', 'SHARE_GONE');
      return open(context, row, context.body.password);
    })
  ]
};

// ── 分享頁的 HTML ───────────────────────────────────────────────────────────

const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const meta = (property: string, value: string) => `<meta property="${property}" content="${escape(value)}" />`;

/**
 * /share/<分享碼>：就是一般的網頁，但標題、說明和圖片換成這場錄音的，
 * LINE、Facebook 貼上網址時才會出現講師照片。找不到分享碼時狀態碼是 404，畫面由網頁自己說明。
 */
export async function sharePage(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (!url.pathname.startsWith('/share/') || request.method !== 'GET' && request.method !== 'HEAD') return null;
  await migrate(env);
  const slug = url.pathname.slice('/share/'.length).replace(/\/$/, '');
  const row = await findBySlug(env, slug);
  const shell = await env.ASSETS.fetch(new Request(new URL('/', url), { headers: { Accept: 'text/html' } }));
  if (!shell.ok) return null;
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  const html = await shell.text();
  if (!row) return new Response(html, { status: 404, headers });
  // 隱藏的私密錄音連標題都不透露，也不表示密碼對不對，否則可以拿這一頁來猜密碼
  const secret = Boolean(row.isPrivateVip && row.authorizedOnlyVisible);
  const title = secret ? '一場私密分享的錄音' : String(row.title);
  const rank = row.speakerRank && row.speakerRank !== '無' ? `（${row.speakerRank}）` : '';
  const { cover } = coverUrls(secret ? '' : row.speakerAvatar);
  const tags = [
    `<title>${escape(title)}｜繁星回聲</title>`,
    meta('og:site_name', '繁星回聲'), meta('og:type', 'music.song'), meta('og:title', title),
    meta('og:description', secret ? '在繁星回聲收聽' : `${row.speaker}${rank}・${minutesLabel(row.durationSeconds)}・在繁星回聲收聽`),
    meta('og:image', new URL(cover || '/icon-512.png', url).href),
    // 預覽卡片點下去開的是這個網址，私密連結少了密碼就打不開
    meta('og:url', `${url.origin}/share/${slug}${row.isPrivateVip && url.search.match(/^\?\d{4,12}(?=[&=]|$)/)?.[0] || ''}`),
    '<meta name="twitter:card" content="summary" />'
  ].join('\n    ');
  const page = html.replace(/<title>[\s\S]*?<\/title>\s*/i, '').replace(/<meta[^>]+(?:property|name)=["'](?:og:|twitter:|description)[^>]*>\s*/gi, '').replace('</head>', () => `${tags}\n  </head>`);
  return new Response(page, { headers });
}
