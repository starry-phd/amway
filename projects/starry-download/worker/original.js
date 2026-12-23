/**
 * 視頻號分享連結的原始畫質。
 *
 * 分享連結本身只拿得到微信網頁版的畫質。微信 App 的版本以往要在電腦上用 res-downloader 攔截；
 * TikHub 會回傳同一份資料（objectDesc.media 的網址、token 與解密金鑰），所以不必開電腦。
 * 每支影片查一次 0.01 美元，因此只在擁有者要求（original: true）而且接上 TikHub 時才用。
 */
import {callContainer} from './container.js';
import {sharedVideo, TikhubError} from './tikhub.js';

export const SHARE = /^https:\/\/weixin\.qq\.com\/sph\/[A-Za-z0-9]+/;
const pixels = info => { const [, width, height] = String(info.resolution || '').match(/(\d+)×(\d+)/) || []; return width * height || 0; };

/** 網頁版資料的欄位最完整（讚、留言、標籤…），App 版的畫質最好，兩份合在一起。 */
export function combine(web, app, source) {
  if (!web) return {...app, source};
  if (pixels(app) < pixels(web)) return web;
  const measured = field => field.key.startsWith('versions');
  return {
    ...web, source, resolution: app.resolution, duration: app.duration ?? web.duration, qualities: app.qualities,
    fields: [...web.fields.filter(field => !measured(field)), ...app.fields.filter(measured)],
  };
}

/** 回傳和 /api/info 相同的內容；source 是下載時要用的網址（有時效、帶授權，不可儲存）。不適用時回傳 null。 */
export async function originalInfo(request, env, {url}) {
  const share = String(url || '').trim().match(SHARE)?.[0];
  const key = share && await env.PLATFORMS?.tikhubKey();
  if (!key) return null;
  const read = async address => {
    const response = await callContainer(new Request(request.url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({url: address})}), env);
    return {response, info: await response.clone().json()};
  };
  const app = async () => {
    const video = await sharedVideo(key, share);
    if (!video?.link || !video.isVideo) throw new TikhubError(404, '微信沒有提供這支影片的 App 版本');
    const {response, info} = await read(video.link);
    if (!response.ok) throw new TikhubError(502, info.error || '無法讀取 App 版本');
    return {info, source: video.link};
  };
  const [web, better] = await Promise.all([read(url), app().catch(error => {
    if (!(error instanceof TikhubError)) console.error('original quality failed', error);
    return {error: error instanceof TikhubError ? error.message : '暫時無法取得'};
  })]);
  if (better.error) return web.response.ok ? Response.json({...web.info, original_error: better.error}) : web.response;
  return Response.json(combine(web.response.ok ? web.info : null, better.info, better.source));
}
