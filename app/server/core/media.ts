import { fileKey } from './tracks';
import type { Env } from './env';
import { sha256 } from './http';
import { AUDIO_TYPES } from '../../shared/studio';
import { sign, verify } from './config';

/**
 * 所有檔案都從這裡送出。
 * - 錄音：只認有期限的簽章網址，而且簽章要先通過權限檢查才拿得到。沒有「知道檔名就能下載」的路。
 * - 封面、縮圖、獎章、頭像：公開，長時間快取。
 */
const TICKET_HOURS = 4;
const IMAGE_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const extension = (name: string) => name.split('.').pop()?.toLowerCase() || '';
const missing = () => new Response('找不到檔案', { status: 404, headers: { 'Cache-Control': 'no-store' } });

/** 錄音檔的版本：換過檔案，網址就不同，瀏覽器才不會繼續播舊的。 */
const versionOf = async (key: string) => (await sha256(key)).slice(0, 8);

async function ticketFor(env: Env, use: 'audio' | 'save', { id: trackId, audioUrl }: { id: string; audioUrl: string }, expiresAt: number) {
  return { url: `/media/${use}/${encodeURIComponent(trackId)}/${expiresAt.toString(36)}.${await sign(env, `${use}:${trackId}:${expiresAt}`)}?v=${await versionOf(fileKey(audioUrl))}`, expiresAt };
}
/** 播放用。同一個時段內拿到的網址相同，瀏覽器續播和重新整理才吃得到快取。 */
export function audioTicket(env: Env, row: { id: string; audioUrl: string }, now = Date.now()) {
  const slot = TICKET_HOURS * 3600_000 / 2;
  return ticketFor(env, 'audio', row, (Math.floor(now / slot) + 2) * slot);
}
/** 離線存檔用，和播放用的不能互換，一小時內要存完。 */
export const saveTicket = (env: Env, row: { id: string; audioUrl: string }) => ticketFor(env, 'save', row, Date.now() + 3600_000);

const audioKeys = new Map<string, { key: string; version: string; at: number }>();
async function audioKey(env: Env, trackId: string, version: string) {
  const known = audioKeys.get(trackId);
  if (known && Date.now() - known.at < 60_000 && (!version || known.version === version)) return known.key;
  const key = fileKey(await env.DB.prepare('SELECT audioUrl FROM tracks WHERE id=?').bind(trackId).first('audioUrl'));
  if (audioKeys.size > 500) audioKeys.clear();
  audioKeys.set(trackId, { key, version: await versionOf(key), at: Date.now() });
  return key;
}

/**
 * 錄音只給播放器播。瀏覽器會註明這個請求是誰要的：播放器是 audio；
 * 把網址貼到網址列是 document，用程式整個抓下來是 empty，都不給。離線存檔的網址相反，只給程式抓。
 * 不註明的（較舊的瀏覽器）照常給；Safari 播放時會不會註明成 empty 沒有把握，所以只擋其他瀏覽器的 empty。
 */
function allowed(use: 'audio' | 'save', headers: Headers) {
  const wanted = headers.get('Sec-Fetch-Dest'), agent = headers.get('User-Agent') || '';
  if (!wanted) return true;
  if (use === 'save') return wanted === 'empty';
  return wanted === 'audio' || wanted === 'video' || wanted === 'empty' && agent.includes('AppleWebKit') && !agent.includes('Chrome/');
}

async function audio(request: Request, env: Env, use: 'audio' | 'save', trackId: string, ticket: string) {
  if (!allowed(use, request.headers)) return new Response('請在繁星回聲裡播放', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Sec-Fetch-Dest' } });
  const [stamp, signature = ''] = ticket.split('.');
  const expiresAt = parseInt(stamp, 36);
  if (!(expiresAt > Date.now()) || !await verify(env, `${use}:${trackId}:${expiresAt}`, signature)) {
    return new Response('播放連結已過期，請重新整理', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const key = await audioKey(env, trackId, new URL(request.url).searchParams.get('v') || '');
  const type = AUDIO_TYPES[extension(key)];
  if (!key.startsWith('uploads/') || !type) return missing();
  const ranged = request.headers.has('Range');
  const object = request.method === 'HEAD' && !ranged ? await env.R2_BUCKET.head(key)
    : await env.R2_BUCKET.get(key, { range: ranged ? request.headers : undefined }).catch(() => null);
  if (!object) return ranged ? new Response(null, { status: 416 }) : missing();
  const headers = new Headers({
    'Content-Type': type, 'Accept-Ranges': 'bytes', ETag: object.httpEtag, 'Cache-Control': use === 'save' ? 'no-store' : 'private, max-age=21600',
    'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline', 'Content-Length': String(object.size), Vary: 'Sec-Fetch-Dest'
  });
  if (ranged && object.range) {
    const offset = object.range.offset ?? object.size - object.range.suffix;
    const length = object.range.length ?? object.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(request.method === 'HEAD' ? null : object.body, { status: 206, headers });
  }
  return new Response(request.method === 'HEAD' ? null : object.body, { headers });
}

const IMAGE_HEADERS = { 'Cache-Control': 'public, max-age=2592000', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };

async function image(env: Env, key: string) {
  const type = IMAGE_TYPES[extension(key)];
  const object = type ? await env.R2_BUCKET.get(key) : null;
  return object ? new Response(object.body, { headers: { ...IMAGE_HEADERS, 'Content-Type': type, ETag: object.httpEtag } }) : null;
}

/** 縮圖：新上傳的在 R2 的 thumb/；原有封面的縮圖隨程式一起發布（public/thumbs）；都沒有就用原圖。 */
async function thumb(request: Request, env: Env, name: string) {
  const saved = await image(env, `thumb/${name}.webp`);
  if (saved) return saved;
  const bundled = await env.ASSETS.fetch(new Request(new URL(`/thumbs/${(await sha256(`cover/${name}`)).slice(0, 16)}.webp`, request.url)));
  if (bundled.ok && bundled.headers.get('Content-Type') === 'image/webp') return new Response(bundled.body, { headers: { ...IMAGE_HEADERS, 'Content-Type': 'image/webp' } });
  return image(env, `cover/${name}`);
}

async function avatar(env: Env, id: string) {
  const value = await env.STARRY_ID_DB.prepare(`SELECT p.avatar FROM legacy_links l JOIN profiles p ON p.userId=l.userId WHERE l.sourceApp='echostars' AND l.sourceUserId=?`).bind(id).first('avatar');
  const match = String(value || '').match(/^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  return new Response(Uint8Array.from(atob(match[2].replace(/\s/g, '')), char => char.charCodeAt(0)), { headers: { ...IMAGE_HEADERS, 'Content-Type': match[1] } });
}

export async function serveMedia(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  let parts: string[];
  try { parts = new URL(request.url).pathname.split('/').slice(2).map(decodeURIComponent); } catch { return missing(); }
  const [kind, name = '', ticket = ''] = parts;
  if (kind === 'audio' || kind === 'save') return audio(request, env, kind, name, ticket);
  if (!name || name.includes('/') || name.includes('..') || ticket) return missing();
  const response = kind === 'cover' ? await image(env, `cover/${name}`)
    : kind === 'thumb' ? await thumb(request, env, name)
    : kind === 'badge' ? await image(env, `Pin-Level/${name}`)
    : kind === 'crown' ? await image(env, `Success_Crown/${name}`)
    : kind === 'upload' ? await image(env, `avatar/${name}`)
    : kind === 'avatar' ? await avatar(env, name) : null;
  return response || missing();
}

/** 舊網址：已經分享出去的預覽圖還在用。只轉圖片，不轉錄音。 */
export function legacyPicture(url: URL): Response {
  let key = '';
  try { key = decodeURIComponent(url.pathname.slice('/api/r2/file/'.length)); } catch { return missing(); }
  const kind = key.startsWith('cover/') ? 'cover' : key.startsWith('Pin-Level/') ? 'badge' : key.startsWith('Success_Crown/') ? 'crown' : '';
  return kind && !key.includes('..') ? new Response(null, { status: 301, headers: { Location: `/media/${kind}/${encodeURIComponent(key.slice(key.indexOf('/') + 1))}` } }) : missing();
}
