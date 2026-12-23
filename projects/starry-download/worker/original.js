/**
 * 視頻號分享連結的原始畫質。
 *
 * 分享連結本身只拿得到微信網頁版的畫質。微信 App 的版本以往要在電腦上用 res-downloader 攔截；
 * TikHub 會回傳同一份資料（objectDesc.media 的網址、token 與解密金鑰），所以不必開電腦。
 * 每支影片查一次 0.01 美元，因此只在擁有者要求（original: true）而且接上 TikHub 時才用；
 * 查到的網址會記住，同一支影片在網址失效前重貼都不再查詢，就算是另一個分享連結也認得出來。
 */
import {callContainer} from './container.js';
import {withDb} from './db.js';
import {sharedVideo, TikhubError} from './tikhub.js';
import {payer} from './usage.js';

export const SHARE = /^https:\/\/weixin\.qq\.com\/sph\/[A-Za-z0-9]+/;
const pixels = info => { const [, width, height] = String(info.resolution || '').match(/(\d+)×(\d+)/) || []; return width * height || 0; };

/** 網頁版資料的欄位最完整（讚、留言、標籤…），App 版的畫質最好，兩份合在一起。 */
export function combine(web, app, source) {
  if (!web) return {...app, source};
  // 網頁版沒有創作者填的標題，只有 App 版有。
  const named = field => field.key === 'feedInfo.shortTitle';
  if (app.named) {
    const {title, guessed_title} = app.youtube;
    web = {...web, named: app.named, youtube: {...web.youtube, title, guessed_title}, fields: [...app.fields.filter(named), ...web.fields]};
  }
  if (pixels(app) < pixels(web)) return web;
  const measured = field => field.key.startsWith('versions');
  return {
    ...web, source, resolution: app.resolution, duration: app.duration ?? web.duration, qualities: app.qualities,
    fields: [...web.fields.filter(field => !measured(field)), ...app.fields.filter(measured)],
  };
}

/** 網頁版讀不到創作者填的標題，認影片時兩邊都用從說明判斷的標題。 */
const guessed = info => info.youtube?.guessed_title || info.youtube?.title || '';

const remember = (env, member, url, info, link, savedAt = Date.now()) => withDb(env, db => db.prepare(`
  INSERT INTO downloadstarry_original_links (userId, url, publishedAt, channel, title, link, savedAt) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(userId, url) DO UPDATE SET publishedAt = excluded.publishedAt, channel = excluded.channel, title = excluded.title, link = excluded.link, savedAt = excluded.savedAt
`).bind(member.id, url, info.published_at || '', info.channel || '', guessed(info), link, savedAt).run());

/** 之前查過而且還能用的網址。web 是網頁版的資料，用來認出同一支影片的其他分享連結。 */
async function recall(env, member, share, web, read) {
  const [exact, others] = await withDb(env, db => db.batch([
    db.prepare('SELECT link, savedAt FROM downloadstarry_original_links WHERE userId = ? AND url = ?').bind(member.id, share),
    db.prepare('SELECT 1 FROM downloadstarry_original_links WHERE userId = ? AND url != ? LIMIT 1').bind(member.id, share),
  ]));
  const attempt = async ({link, savedAt}) => {
    const {response, info} = await read(link);
    if (response.ok) return {info, source: link, savedAt};
    await env.STARRY_ID_DB.prepare('DELETE FROM downloadstarry_original_links WHERE userId = ? AND link = ?').bind(member.id, link).run();
  };
  const found = exact.results[0] && await attempt(exact.results[0]);
  if (found || !others.results.length) return found;
  const {response, info} = await web;
  if (!response.ok || !info.published_at || !info.youtube?.title) return;
  const same = await env.STARRY_ID_DB.prepare(`
    SELECT link, savedAt FROM downloadstarry_original_links WHERE userId = ? AND publishedAt = ? AND channel = ? AND title = ? ORDER BY savedAt DESC LIMIT 1
  `).bind(member.id, info.published_at, info.channel || '', guessed(info)).first();
  return same && attempt(same);
}

/** 回傳和 /api/info 相同的內容；source 是下載時要用的網址（有時效、帶授權）。不適用時回傳 null。 */
export async function originalInfo(request, env, {url}, member) {
  const share = String(url || '').trim().match(SHARE)?.[0];
  const key = share && await env.PLATFORMS?.tikhubKey();
  if (!key) return null;
  const read = async address => {
    const response = await callContainer(new Request(request.url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({url: address})}), env);
    return {response, info: await response.clone().json()};
  };
  const web = read(url);
  const app = async () => {
    const known = await recall(env, member, share, web, read);
    if (known) {
      await remember(env, member, share, known.info, known.source, known.savedAt);
      return {...known, charged: false};
    }
    const video = await sharedVideo(payer(env, key, 'paste'), share);
    if (!video?.link || !video.isVideo) throw new TikhubError(404, '微信沒有提供這支影片的 App 版本');
    const {response, info} = await read(video.link);
    if (!response.ok) throw new TikhubError(502, info.error || '無法讀取 App 版本');
    await remember(env, member, share, info, video.link);
    return {info, source: video.link, charged: true};
  };
  const [page, better] = await Promise.all([web, app().catch(error => {
    if (!(error instanceof TikhubError)) console.error('original quality failed', error);
    return {error: error instanceof TikhubError ? error.message : '暫時無法取得'};
  })]);
  if (better.error) return page.response.ok ? Response.json({...page.info, original_error: better.error}) : page.response;
  return Response.json({...combine(page.response.ok ? page.info : null, better.info, better.source), original_charged: better.charged});
}
