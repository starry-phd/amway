/**
 * 乾淨世界的官方 API：https://www.ganjingworld.com/developers/docs/api 。
 * 應用程式（App ID 與 Secret）和授權存在一起，provider 是 gjw-app；登入的帳號是 gjw。
 */
import {CALLBACKS, newState} from './google.js';
import {accessToken, challengeOf, randomToken, read, rememberLogin, save} from './vault.js';

const API = 'https://api.ganjingworld.com/v1';
const SITE = 'https://www.ganjingworld.com';
const GENERAL = 'cat13';
const LIST_OK = 201000;
const LIST_PAGES = 10; // 一個頻道最多 1000 份清單，每頁 100 份

/** 應用程式或授權沒有 playlist.read／playlist.write。 */
export class MissingScope extends Error {}

const refused = (status, error) => ({ok: false, status, error});

async function call(access, path, body) {
  const response = await fetch(`${API}/${path}`, {method: body ? 'POST' : 'GET', headers: {Authorization: access, ...(body && {'Content-Type': 'application/json'})}, ...(body && {body: JSON.stringify(body)})});
  return {response, data: await response.json().catch(() => ({}))};
}

export const gjwAccess = env => accessToken(env, 'gjw', async refresh => {
  const app = await read(env, 'gjw-app');
  const response = await fetch(`${API}/oauth2/refresh`, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({grant_type: 'refresh_token', refresh_token: refresh, client_id: app?.id}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Gan Jing World token ${response.status} ${data.message || data.error_description || ''}`);
  return tokenOf(data);
});
const tokenOf = data => ({access: String(data.access_token), refresh: data.refresh_token || '', expiresIn: Number(data.expires_in) || 3600});

/** 傳檔案用的權杖，和一般 API 用的不同。 */
export async function uploadToken(env) {
  const {response, data} = await call(await gjwAccess(env), 'media/token');
  const token = data.data?.upload_token || data.upload_token || data.data?.token || data.token;
  if (!response.ok || !token) throw new Error(data.message || `Gan Jing World upload token ${response.status}`);
  return String(token);
}

// ---------- 登入 ----------

const authorizeUrl = (appId, redirect, state, challenge) => `${SITE}/v1/oauth2/authorize?${new URLSearchParams({
  client_id: appId, redirect_uri: redirect, response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256',
})}`;

/** 只有明確的 400 才算不接受（沒通過審核，或這個網址沒登記）；連不上或其他狀況是 null，不下結論。 */
async function accepted(url) {
  try {
    const response = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(5000)});
    await response.body?.cancel();
    return response.status === 400 ? false : response.status < 400 ? true : null;
  } catch {
    return null;
  }
}

/** approved 是 false 時，乾淨世界還不讓任何帳號用這個應用程式登入；null 是暫時問不到。redirect 是登入後要回到哪個網址。 */
export async function appStatus(env) {
  const id = (await read(env, 'gjw-app'))?.id || '';
  if (!id) return {id, approved: false, redirect: CALLBACKS.gjw[0]};
  // 只是問問看，不會真的登入，所以用固定的 challenge（RFC 7636 附錄 B 的範例值）。
  const answers = await Promise.all(CALLBACKS.gjw.map(redirect => accepted(authorizeUrl(id, redirect, 'check', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'))));
  const works = answers.indexOf(true);
  return {id, approved: works >= 0 ? true : answers.includes(null) ? null : false, redirect: CALLBACKS.gjw[Math.max(works, 0)]};
}

/** 回傳登入網址；還沒通過審核就回傳空字串，因為乾淨世界只會顯示英文的「Invalid Request」。 */
export async function startGjwLogin(env) {
  const {id, approved, redirect} = await appStatus(env);
  if (approved === false) return '';
  const state = newState(), verifier = randomToken(48);
  await rememberLogin(env, state, 'gjw', {redirect, verifier});
  return authorizeUrl(id, redirect, state, await challengeOf(verifier));
}

export async function finishGjwLogin(env, code, {redirect, verifier}) {
  const app = await read(env, 'gjw-app');
  const answer = await fetch(`${SITE}/v1/oauth2/token`, {method: 'POST', body: new URLSearchParams({
    code, code_verifier: verifier, client_id: app.id, redirect_uri: redirect, grant_type: 'authorization_code', ...(app.access && {client_secret: app.access}),
  })});
  const token = await answer.json().catch(() => ({}));
  if (!answer.ok || !token.access_token) throw new Error(`Gan Jing World login ${answer.status} ${token.error_description || token.message || ''}`);
  const {response, data} = await call(String(token.access_token), 'oauth2/me'), me = data.data || data;
  if (!response.ok || !me.pid) throw new Error(`Gan Jing World account ${response.status}`);
  await save(env, 'gjw', {...tokenOf(token), id: me.pid, name: me.channel_name || me.name || me.nickname || ''});
}

// ---------- 影片 ----------

/** 縮圖服務回傳的形狀不固定（物件或陣列，同一尺寸可能有 jpg 與 webp），所以把網址全部找出來再挑。 */
function pickImage(images, sizes) {
  const found = [];
  const walk = (value, path) => {
    if (typeof value === 'string') { if (/^https?:\/\//i.test(value)) found.push({path, url: value}); } else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) walk(item, `${path}.${key}`);
  };
  walk(images, '');
  const best = list => (list.find(({url}) => /\.webp(?:$|\?)/i.test(url)) || list[0])?.url;
  for (const size of sizes) {
    const match = new RegExp(`(^|[._-])${size}([._-]|$)`, 'i');
    const url = best(found.filter(item => match.test(item.path) || match.test(item.url)));
    if (url) return url;
  }
  return best(found);
}

async function uploadPoster(env, {image, mimeType}) {
  const form = new FormData();
  form.append('file', new Blob([image], {type: mimeType}), 'cover.jpg');
  const response = await fetch('https://imgapi.cloudokyo.cloud/api/v2/image', {
    method: 'POST', headers: {Authorization: `Bearer ${await uploadToken(env)}`, 'resizing-list': '140,240,360,380,480,580,672,960,1280,1920'}, body: form,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.body?.message || `乾淨世界縮圖上傳失敗（${response.status}）`);
  const images = data.body?.image_url ?? data.data?.body?.image_url ?? data.data?.image_url ?? data.image_url;
  const poster = pickImage(images, ['672', '480', '580', '360', '240', '140']), large = pickImage(images, ['origin', '1920', '1280', '960', '672']);
  if (!poster || !large) throw new Error('乾淨世界沒有回傳縮圖網址');
  return {poster_url: poster, poster_hd_url: large};
}

const recordFor = ({title, description, privacy, poster}) => {
  const visibility = ['public', 'unlisted'].includes(privacy) ? privacy : 'private';
  return {
    type: 'Video', title, description, category_id: GENERAL, lang: 'zh-TW', visibility, ...poster,
    made_for_kids: false, user_made_for_kids: false, auto_caption_flag: true, comment_disabled: true, ...(visibility === 'private' && {mode: 'draft'}),
  };
};

/** 建立影片資料。留言一律關閉（擁有者 2026-12-24 指定），官方 API 沒有按讚的開關。不帶 mode 時，轉檔後依 visibility 發布；私人的存成草稿。record 是送出的完整資料，之後改瀏覽權限要用。 */
export async function createVideo(env, {title, description = '', privacy, cover}) {
  const poster = cover ? await uploadPoster(env, cover) : {};
  const access = await gjwAccess(env), record = recordFor({title, description, privacy, poster});
  const made = await call(access, 'content/create', record);
  if (!made.response.ok) return refused(made.response.status, made.data.message || '乾淨世界建立影片資料失敗');
  const contentId = String(made.data.data?.content_id || made.data.data?.id || made.data.content_id || '');
  if (!contentId) return refused(502, '乾淨世界沒有回傳影片編號');
  const uploadId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const {response} = await call(access, 'media/upload/id', {content_id: contentId, upload_id: uploadId, type: 'TUS'});
  if (!response.ok) return refused(response.status, '乾淨世界登記上傳編號失敗');
  return {ok: true, contentId, channelId: (await read(env, 'gjw'))?.id || '', uploadId, record};
}

/** 乾淨世界會把沒送的欄位恢復成預設值，所以要送回建立時的完整資料（record）。 */
export async function updatePrivacy(env, id, {mode, ...rest}, privacy) {
  // 建立時就是私人的影片存成草稿，要改成看得到就得發布。
  const {response, data} = await call(await gjwAccess(env), 'content/update', {...rest, id, visibility: privacy, comment_disabled: true, ...(mode === 'draft' && {mode: privacy === 'private' ? 'draft' : 'ready'})});
  // 錯誤可能放在 HTTP 200 裡。
  return response.ok && [0, 200, LIST_OK].includes(Number(data.result?.result_code ?? 0)) ? {ok: true} : refused(response.status, String(data.message || data.result?.message || '乾淨世界更新失敗'));
}

/** 換掉標題、說明與封面，誰看得到不變。以前沒有保存完整資料的，用一樣的格式重新組一份，但一定要有封面，否則原本的會被清掉。 */
export async function rewriteVideo(env, id, record, {title, description = '', privacy, cover}) {
  if (!record && !cover) return {ok: false, refused: '乾淨世界規定一定要有封面，雲端硬碟裡沒有這支的封面'};
  const poster = cover ? await uploadPoster(env, cover) : {}, next = {...record || recordFor({privacy}), title, description, ...poster};
  const result = await updatePrivacy(env, id, next, privacy);
  return result.ok ? {ok: true, record: next} : result;
}

/** 檔案傳完後，確認乾淨世界收到了。 */
export async function confirmUpload(env, tusUrl) {
  const response = await fetch(tusUrl, {headers: {Authorization: `Bearer ${await uploadToken(env)}`, Accept: 'application/json'}});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return refused(response.status, '查不到影片編號');
  return data.body?.video_id ? {ok: true, videoId: String(data.body.video_id)} : refused(502, '沒有影片編號');
}

// ---------- 播放清單 ----------

async function lists(access, path, body) {
  const {response, data} = await call(access, `playlist/${path}`, body);
  if (response.status === 403) throw new MissingScope(String(data.message || 'Insufficient Scope'));
  // 播放清單的錯誤也會回 HTTP 200，要看 result_code。
  if (!response.ok || data.result?.result_code !== LIST_OK) throw new Error(String(data.result?.message || data.message || `HTTP ${response.status}`));
  return data.data;
}

/** 只有明確被拒絕才算沒有權限；一時連不上不影響判斷。 */
export async function canUsePlaylists(access, channelId) {
  try {
    await lists(access, `list?${new URLSearchParams({owner_id: channelId, type: 'Created', visibility: 'all', page_size: '1'})}`);
  } catch (error) {
    if (error instanceof MissingScope) return false;
    console.error('Gan Jing World playlists unavailable', error);
  }
  return true;
}

/** 把影片放進同名的播放清單，沒有就先建立一份。channelId 是頻道編號（pid），不是帳號編號。 */
export async function addToPlaylist(access, channelId, contentId, {title, privacy}) {
  const name = Array.from(title).slice(0, 100).join('').trim();
  let id = '';
  for (let page = 0, next = ''; page < LIST_PAGES && !id && (!page || next); page++) {
    const data = await lists(access, `list?${new URLSearchParams({owner_id: channelId, type: 'Created', visibility: 'all', page_size: '100', ...(next && {start_key: next})})}`);
    id = String((data?.list || []).find(item => String(item.name).trim() === name)?.id || '');
    next = String(data?.start_key || '');
  }
  const created = !id;
  if (created) id = String((await lists(access, 'create', {owner_id: channelId, type: 'Created', name, visibility: privacy}))?.id || '');
  if (!id) throw new Error('no playlist id');
  await lists(access, 'assign', {content_id: contentId, list: [{id, added: true}]});
  return {id, created};
}

