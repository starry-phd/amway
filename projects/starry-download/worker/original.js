/**
 * 視頻號分享連結的原始畫質。
 *
 * 分享連結本身只拿得到微信網頁版的畫質。微信 App 的版本以往要在電腦上用 res-downloader 攔截；
 * TikHub 會回傳同一份資料（objectDesc.media 的網址、token 與解密金鑰），所以不必開電腦。
 * original: true 只用不花錢的來源：已經存在擁有者 Google 雲端硬碟裡的檔案（copies.js）最優先；
 * 查過的網址也會記住，同一支影片的另一個分享連結也認得出來；自動同步的帳號讀清單時已經付過費，那些影片用清單附的網址。
 * 都沒有時回報要多少錢（original_price），擁有者看過金額並同意（original: 'pay'）才向 TikHub 查一次，之後存進雲端硬碟。
 */
import {callContainer} from './container.js';
import {findCopy, identity, rememberPaste} from './copies.js';
import {withDb} from './db.js';
import {sharedVideo, TikhubError} from './tikhub.js';
import {payer, PRICE} from './usage.js';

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
  if (app.resolution && pixels(app) < pixels(web)) return web;
  const measured = field => field.key.startsWith('versions');
  return {
    ...web, source, resolution: app.resolution, duration: app.duration ?? web.duration, qualities: app.qualities,
    fields: [...web.fields.filter(field => !measured(field)), ...app.fields.filter(measured)],
  };
}

const remember = (env, member, url, {publishedAt, channel, title}, link, savedAt = Date.now()) => withDb(env, db => db.prepare(`
  INSERT INTO downloadstarry_original_links (userId, url, publishedAt, channel, title, link, savedAt) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(userId, url) DO UPDATE SET publishedAt = excluded.publishedAt, channel = excluded.channel, title = excluded.title, link = excluded.link, savedAt = excluded.savedAt
`).bind(member.id, url, publishedAt, channel, title, link, savedAt).run());

/** 沒有不花錢的來源了：要不要付費由擁有者決定。 */
class Unpaid extends Error {}

/** 之前查過而且還能用的網址。web 是網頁版的資料，用來認出同一支影片的其他分享連結。pay 是擁有者已經同意付費。 */
async function recall(env, member, share, web, read, pay, origin) {
  const [exact, others, synced, copies] = await withDb(env, db => db.batch([
    db.prepare('SELECT * FROM downloadstarry_original_links WHERE userId = ? AND url = ?').bind(member.id, share),
    db.prepare('SELECT 1 FROM downloadstarry_original_links WHERE userId = ? AND url != ? LIMIT 1').bind(member.id, share),
    db.prepare('SELECT 1 FROM downloadstarry_sync_sources WHERE userId = ? LIMIT 1').bind(member.id),
    db.prepare("SELECT 1 FROM downloadstarry_sync_files WHERE fileId != '' LIMIT 1"),
  ]));
  const known = exact.results[0], copy = known && await findCopy(env, member, known, origin);
  if (copy) return copy;
  const attempt = async ({link, savedAt, videoId}) => {
    const {response, info} = await read(link);
    if (response.ok) return {info, source: link, savedAt, key: videoId};
    if (!/過期/.test(info.error)) throw new TikhubError(0, info.error || '暫時讀不到最高畫質，請稍後再試'); // 網址可能還有效，不能當成要重新付費
    if (!pay) throw new Unpaid('這支影片之前查過，但下載網址已經過期，雲端硬碟裡也沒有');
  };
  const found = known && await attempt(known);
  if (found || ![others, synced, copies].some(({results}) => results.length)) return found;
  const {response, info} = await web;
  if (!response.ok || !info.published_at || !info.youtube?.title) return;
  const video = identity(info), saved = await findCopy(env, member, video, origin);
  if (saved) return saved;
  const same = await env.STARRY_ID_DB.prepare(`
    SELECT link, savedAt FROM downloadstarry_original_links WHERE userId = ? AND publishedAt = ? AND channel = ? AND title = ? ORDER BY savedAt DESC LIMIT 1
  `).bind(member.id, video.publishedAt, video.channel, video.title).first();
  return same && await attempt(same) || fromSync(env, member, video, attempt);
}

/** 自動同步讀過清單的影片。同一秒發布的不只一支時，再比對標題。 */
async function fromSync(env, member, {publishedAt, channel, title}, attempt) {
  const {results} = await env.STARRY_ID_DB.prepare(`
    SELECT l.link, l.linkAt AS savedAt, l.videoId FROM downloadstarry_sync_sources s
    JOIN downloadstarry_sync_videos v ON v.sourceId = s.id AND v.publishedAt = ?
    JOIN downloadstarry_sync_links l ON l.sourceId = s.id AND l.videoId = v.videoId AND l.link <> ''
    WHERE s.userId = ? AND s.name = ?
  `).bind(Date.parse(publishedAt) / 1000, member.id, channel).all();
  for (const row of results) {
    const found = await attempt(row);
    if (found && (results.length === 1 || identity(found.info).title === title)) return found;
  }
}

/** 回傳和 /api/info 相同的內容；source 是下載時要用的網址（有時效、帶授權）。不適用時回傳 null。 */
export async function originalInfo(request, env, {url, original}, member) {
  const share = String(url || '').trim().match(SHARE)?.[0];
  const key = share && await env.PLATFORMS?.tikhubKey();
  if (!key) return null;
  const read = async address => {
    const response = await callContainer(new Request(request.url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({url: address})}), env);
    return {response, info: await response.clone().json()};
  };
  const web = read(url);
  const app = async () => {
    const known = await recall(env, member, share, web, read, original === 'pay', new URL(request.url).origin);
    if (known?.saved) return known;
    // 網頁版的說明附有原始連結；讀不到時用 App 版的。
    const keep = async (info, link, savedAt) => {
      const page = await web, full = page.response.ok ? combine(page.info, info, link) : info;
      const video = identity(page.response.ok ? page.info : info);
      await remember(env, member, share, video, link, savedAt);
      return rememberPaste(env, member, video, {...full.youtube, share});
    };
    if (known) return {...known, key: await keep(known.info, known.source, known.savedAt) || known.key};
    if (original !== 'pay') throw new Unpaid('這支影片還沒抓過最高畫質');
    const video = await sharedVideo(payer(env, key, 'paste'), share);
    if (!video?.link || !video.isVideo) throw new TikhubError(404, '微信沒有提供這支影片的 App 版本');
    const {response, info} = await read(video.link);
    const file = await keep(response.ok ? info : (await web).info, video.link); // 已經付費：就算這次沒讀到，下次也先用這個網址
    if (!response.ok) throw new TikhubError(502, info.error || '無法讀取 App 版本');
    return {info, source: video.link, key: file, charged: true};
  };
  const [page, better] = await Promise.all([web, app().catch(error => {
    if (error instanceof Unpaid) return {error: error.message, price: PRICE};
    if (!(error instanceof TikhubError)) console.error('original quality failed', error);
    return {error: error instanceof TikhubError ? error.message : '暫時無法取得'};
  })]);
  const price = better.price && {original_price: better.price};
  if (better.error && page.response.ok) return Response.json({...page.info, original_error: better.error, ...price});
  if (price) return Response.json({error: `微信網頁版讀不到這支影片。${better.error}，要付費查詢才抓得到`, code: 'PAYMENT', ...price}, {status: 402});
  if (better.error) return page.response;
  return Response.json({...combine(page.response.ok ? page.info : null, better.info, better.source), original_charged: Boolean(better.charged), original_saved: Boolean(better.saved), original_key: better.key || ''});
}
