/**
 * 只有 /api、/auth 與不存在的頁面會進到這裡；網頁檔案由 Cloudflare 直接從最近的節點送出。
 */
import {guide, KEY_PLACEHOLDER} from '../web/js/apidoc.js';
import {connectCallback} from './connections.js';
import {callContainer, containerRoute} from './container.js';
import {openCopy} from './copies.js';
import {listDetails, saveDetails} from './details.js';
import {changeErased, readErased} from './erase.js';
import {readFields, saveMine} from './fields.js';
import {changeName, readName} from './rename.js';
import {changeTags, readTags} from './tags.js';
import {changeGuard, readGuard, requireRunning} from './guard.js';
import {HttpError, json, requireSameOrigin} from './http.js';
import {bearer, CORS, createKey, listKeys, revokeKey} from './keys.js';
import {addToLibrary, readLibrary, removeFromLibrary} from './library.js';
import {connectDrive, connectGjw, connectOdysee, disconnectDrive, disconnectOdysee, gjwApp, isPlatform, odyseeChannels, platformStatus, publish, saveGjwApp} from './platforms.js';
import {originalInfo, SHARE} from './original.js';
import {changePins, readPins} from './pins.js';
import {pushKey, subscribe} from './push.js';
import {createReport, listReports, updateReport} from './reports.js';
import {currentMember, login, loginCallback, logout, requireMember, requireOwner, requireOwnerLogin} from './session.js';
import {addSource, buyShares, changeLists, changeSource, changeSourcePrivacy, changeSourceRewrites, previewSource, readFigures, readTitles, watchVideo, readKey, readSource, readSourceFields, readSourceRepeats, readSourceRewrites, readSources, readSourceTags, removeKey, saveKey, showCover} from './sources.js';
import {changeOverview, readOverview} from './overview.js';
import {changeShare, readQuota} from './quota.js';
import {changeSort, readSort} from './sort.js';
import {readUsage} from './usage.js';
import {checkQuality} from './quality.js';
import {readVideos} from './videos.js';
import {changeYoutubeChannels, createPlaylist, removeYoutubeChannel, uploadToYouTube, youtubeChannels, youtubeStatus} from './youtube.js';

async function session(request, env) {
  const member = await currentMember(request, env);
  if (!member) return json({member: null});
  const {name, avatar, isOwner} = member;
  return json({member: {name, avatar, isOwner}, pushKey: pushKey(env)});
}

const API = {
  'GET /api/session': session,
  'POST /api/logout': logout,
  'GET /api/library': async (request, env) => readLibrary(request, env, await requireMember(request, env)),
  'POST /api/library': async (request, env) => addToLibrary(request, env, await requireMember(request, env)),
  'DELETE /api/library': async (request, env) => removeFromLibrary(request, env, await requireMember(request, env)),
  'POST /api/push': async (request, env) => subscribe(request, env, await requireMember(request, env)),
  'POST /api/reports': async (request, env, ctx) => createReport(request, env, ctx, await currentMember(request, env)),
  'GET /api/reports': async (request, env) => { await requireOwner(request, env); return listReports(env); },
  'GET /api/youtube': async (request, env) => youtubeStatus(request, env, await requireOwner(request, env)),
  'GET /api/youtube/channels': async (request, env) => youtubeChannels(env, await requireOwner(request, env)),
  'POST /api/youtube/channels': async (request, env) => changeYoutubeChannels(request, env, await requireOwnerLogin(request, env)),
  'DELETE /api/youtube/channels': async (request, env) => removeYoutubeChannel(request, env, await requireOwnerLogin(request, env)),
  'GET /api/youtube/pins': async (request, env) => json({pins: await readPins(env, await requireOwner(request, env))}),
  'POST /api/youtube/pins': async (request, env) => changePins(request, env, await requireOwner(request, env)),
  'POST /api/youtube/playlists': async (request, env) => { await requireOwner(request, env); return createPlaylist(request, env); },
  'GET /api/platforms': async (request, env) => { await requireOwner(request, env); return platformStatus(env); },
  'GET /api/platforms/gjw': async (request, env) => { await requireOwner(request, env); return gjwApp(env); },
  'POST /api/platforms/gjw': async (request, env) => { await requireOwnerLogin(request, env); return saveGjwApp(request, env); },
  'POST /api/platforms/gjw/login': async (request, env) => { await requireOwnerLogin(request, env); return connectGjw(env); },
  'GET /api/platforms/odysee': async (request, env) => { await requireOwner(request, env); return odyseeChannels(env); },
  'POST /api/platforms/odysee': async (request, env) => { await requireOwnerLogin(request, env); return connectOdysee(request, env); },
  'DELETE /api/platforms/odysee': async (request, env) => { await requireOwnerLogin(request, env); return disconnectOdysee(env); },
  'POST /api/platforms/gdrive': async (request, env) => { await requireOwnerLogin(request, env); return connectDrive(env); },
  'DELETE /api/platforms/gdrive': async (request, env) => { await requireOwnerLogin(request, env); return disconnectDrive(env); },
  'GET /api/sync': async (request, env) => readSources(env, await requireOwner(request, env)),
  'POST /api/sync': async (request, env, ctx) => addSource(request, env, ctx, await requireOwner(request, env)),
  'GET /api/sync/key': async (request, env) => { await requireOwner(request, env); return readKey(env); },
  'POST /api/sync/key': async (request, env) => { await requireOwnerLogin(request, env); return saveKey(request, env); },
  'GET /api/sync/usage': async (request, env) => { await requireOwner(request, env); return readUsage(env); },
  'DELETE /api/sync/key': async (request, env) => { await requireOwnerLogin(request, env); return removeKey(env); },
  'GET /api/sync/overview': async (request, env) => readOverview(env, await requireOwner(request, env)),
  'POST /api/sync/overview': async (request, env) => changeOverview(request, env, await requireOwner(request, env)),
  'GET /api/sync/erase': async (request, env) => readErased(env, await requireOwner(request, env)),
  // 刪了就拿不回來，所以要本人登入，API 金鑰不能用。
  'POST /api/sync/erase': async (request, env, ctx) => changeErased(request, env, ctx, await requireOwnerLogin(request, env)),
  'GET /api/sync/fields': async (request, env) => readFields(env, await requireOwner(request, env)),
  'POST /api/sync/fields': async (request, env) => saveMine(request, env, await requireOwner(request, env)),
  'GET /api/sync/tags': async (request, env) => readTags(env, await requireOwner(request, env)),
  'POST /api/sync/tags': async (request, env) => changeTags(request, env, await requireOwner(request, env)),
  'GET /api/quota': async (request, env) => readQuota(env, await requireOwner(request, env)),
  'POST /api/quota': async (request, env) => changeShare(request, env, await requireOwner(request, env)),
  'GET /api/guard': async (request, env) => { await requireOwner(request, env); return readGuard(env); },
  'POST /api/guard': async (request, env) => { await requireOwnerLogin(request, env); return changeGuard(request, env); },
  'GET /api/details': async (request, env) => listDetails(env, await requireOwner(request, env)),
  'GET /api/keys': async (request, env) => listKeys(env, await requireOwnerLogin(request, env)),
  'POST /api/keys': async (request, env) => createKey(request, env, await requireOwnerLogin(request, env)),
  'DELETE /api/keys': async (request, env) => revokeKey(request, env, await requireOwnerLogin(request, env)),
  'POST /api/youtube': async (request, env, ctx) => { await requireOwner(request, env); return uploadToYouTube(request, env, ctx); },
};

/** 用量保全暫停時仍然能用的：看狀況、恢復，以及不讀大表的單支下載。 */
const ALWAYS = ['/api/session', '/api/logout', '/api/guard'];

async function api(request, env, ctx, path) {
  // 金鑰不會被瀏覽器自動帶上，不怕其他網站冒用，因此可以從任何來源呼叫。
  const withKey = bearer(request) !== null;
  if (!withKey) requireSameOrigin(request);
  else if (!await currentMember(request, env)) throw new HttpError(401, 'API 金鑰不正確或已撤銷');
  const route = containerRoute(request.method, path);
  if (!route && !ALWAYS.includes(path)) await requireRunning(env);
  const handler = API[`${request.method} ${path}`];
  if (handler) return handler(request, env, ctx);

  const report = path.match(/^\/api\/reports\/([0-9a-f-]{36})$/);
  if (report && request.method === 'POST') return updateReport(request, env, ctx, await requireOwner(request, env), report[1]);

  const [, sourceId, part = ''] = path.match(/^\/api\/sync\/([0-9a-f-]{36})(?:\/(lists|videos|repeats|tags|fields|shares|quality|privacy|preview|figures|titles|watch|cover|sort|rewrite|rename))?$/) || [];
  const action = sourceId && {
    'GET ': readSource.bind(null, env), 'GET sort': readSort.bind(null, request, env), 'GET rename': readName.bind(null, request, env), 'POST rename': changeName.bind(null, request, env, ctx), 'POST sort': changeSort.bind(null, request, env, ctx), 'GET rewrite': readSourceRewrites.bind(null, request, env), 'POST rewrite': changeSourceRewrites.bind(null, request, env, ctx), 'GET videos': readVideos.bind(null, request, env), 'GET repeats': readSourceRepeats.bind(null, env), 'GET titles': readTitles.bind(null, request, env), 'GET watch': watchVideo.bind(null, request, env), 'GET cover': showCover.bind(null, request, env), 'GET tags': readSourceTags.bind(null, request, env), 'GET fields': readSourceFields.bind(null, request, env),
    'POST ': changeSource.bind(null, request, env, ctx), 'POST lists': changeLists.bind(null, request, env), 'POST preview': previewSource.bind(null, request, env), 'POST figures': readFigures.bind(null, request, env), 'POST shares': buyShares.bind(null, request, env), 'POST quality': checkQuality.bind(null, request, env),
  }[`${request.method} ${part}`];
  if (action) return action(await requireOwner(request, env), sourceId);
  // 影響所有影片，所以要本人登入，API 金鑰不能用。
  if (part === 'privacy' && request.method === 'POST') return changeSourcePrivacy(request, env, ctx, await requireOwnerLogin(request, env), sourceId);

  const target = path.match(/^\/api\/publish\/([a-z]+)$/)?.[1];
  if (target && request.method === 'POST' && isPlatform(target)) {
    await requireOwner(request, env);
    return publish(request, env, ctx, target);
  }

  if (!route) throw new HttpError(404, '找不到此功能');
  if (route.limited && env.LIMITER && !withKey) {
    const {success} = await env.LIMITER.limit({key: request.headers.get('CF-Connecting-IP') || 'unknown'});
    if (!success) throw new HttpError(429, '操作太快了，請休息一分鐘再試');
  }
  const copy = ['/api/info', '/api/jobs'].includes(path) && request.method === 'POST' && await openCopy(request, env);
  if (copy || path !== '/api/info') return callContainer(copy || request, env);

  const asked = request.clone();
  const input = await request.clone().json().catch(() => null);
  const asker = [true, 'pay'].includes(input?.original) && SHARE.test(input.url) && await currentMember(request, env);
  const response = (asker?.isOwner && await originalInfo(request, env, input, asker)) || await callContainer(request, env);
  if (response.ok) {
    // 在背景儲存，不拖慢解析；存不進去也不影響使用。
    const copy = response.clone();
    ctx.waitUntil((async () => {
      const member = await currentMember(asked, env);
      if (member?.isOwner) await saveDetails(env, member, (await asked.json()).url, await copy.json());
      else void copy.body?.cancel(); // 不等它：另一份還在傳給使用者時，取消不會完成
    })().catch(error => console.error('details not saved', error)));
  }
  return response;
}

export async function handle(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname === '/auth/login') return login();
  if (url.pathname === '/auth/callback') return loginCallback(request, env);
  const connecting = url.pathname.match(/^\/auth\/(google|gjw)$/)?.[1];
  if (connecting && request.method === 'GET') return connectCallback(request, env, connecting);
  if (url.pathname.startsWith('/api/')) {
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
    // 串接說明的固定網址，內容和設定頁相同，沒有金鑰，任何人都能讀。
    if (request.method === 'GET' && url.pathname === '/api/docs') {
      return new Response(guide(url.origin, KEY_PLACEHOLDER), {headers: {...CORS, 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-cache'}});
    }
    const response = await api(request, env, ctx, url.pathname).catch(error => {
      if (error instanceof HttpError) return json({error: error.message, ...(error.code && {code: error.code})}, error.status);
      console.error(request.method, url.pathname, error);
      return json({error: '服務暫時無法使用，請稍後再試'}, 503);
    });
    if (bearer(request) === null) return response;
    const open = new Response(response.body, response);
    for (const [name, value] of Object.entries(CORS)) open.headers.set(name, value);
    return open;
  }
  if (!['GET', 'HEAD'].includes(request.method)) return json({error: '找不到此功能'}, 404);
  // 舊網址（/account、/history、/install…）都回到首頁。
  return Response.redirect(`${url.origin}/${url.pathname === '/report' ? '?reports=1' : ''}`, 302);
}
