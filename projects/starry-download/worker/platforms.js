/** 把同一支影片上傳到乾淨世界、Odysee 與 Google 雲端硬碟。授權的保管見 connections.js，不會送到瀏覽器。 */
import {withDb} from './db.js';
import {fileInDrive, saveToDrive} from './drive.js';
import {HttpError, json, readJson} from './http.js';
import {needsShelf, shelved} from '../web/js/fields.js';
import {eventStream, failureCode, openVideo, progress, readCover, SourceError} from './stream.js';
import {RemoteError, tusUpload} from './tus.js';
import {cleanMetadata, publishedIn} from './youtube.js';

const MB = 1024 * 1024;
const NAMES = {gjw: '乾淨世界', odysee: 'Odysee', gdrive: 'Google 雲端硬碟'};
const ODYSEE = 'https://api.na-backend.odysee.com/api/v1';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** 可以直接顯示給使用者的原因。 */
export class Refused extends Error {
  constructor(message, code = '') {
    super(message);
    this.code = code;
  }
}

const cleanTitle = value => Array.from(String(value ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim()).slice(0, 150).join('');

/** 使用者選的 YouTube 播放清單；其他平台用同樣的名稱對應，沒有就建立一份。每支影片只能放進一個（擁有者 2026-12-25 指定）。 */
function cleanPlaylists({playlist, playlists}) {
  return (Array.isArray(playlists) ? playlists.slice(0, 1) : [playlist]).map(item => ({
    title: cleanTitle(item?.title),
    privacy: ['public', 'unlisted'].includes(item?.privacy) ? item.privacy : 'private',
  })).filter(item => item.title);
}

/** 影片已經上傳成功；播放清單失敗只提醒，不當成整體失敗。 */
async function fileInto(playlists, name, add) {
  if (!playlists.length) return {};
  try {
    for (const playlist of playlists) await add(playlist);
    return {playlist: true};
  } catch (error) {
    if (!(error instanceof Refused)) console.error(`${name} playlist failed`, error);
    const reason = error instanceof Refused ? error.message : /not enough funds/i.test(error?.detail) ? 'LBC 餘額不足，沒有加入播放清單' : `沒有加入播放清單，可到${name}手動加入`;
    return {playlist: false, playlistNote: reason};
  }
}

// ---------- 乾淨世界 ----------

const GJW_NOTES = {public: '乾淨世界轉檔後就會公開', unlisted: '乾淨世界已設為不公開，只有拿到連結的人看得到，轉檔後就能播放', private: '已存成私人草稿，可到乾淨世界後台公開'};

async function addToGjwPlaylist(env, contentId, playlist) {
  const result = await env.PLATFORMS.addGjwPlaylist({contentId, playlist});
  if (result.missingScope) throw new Refused('沒有加入播放清單：乾淨世界的應用程式要勾選 playlist.read 和 playlist.write，再重新連接');
  if (!result.ok) throw new Error('playlist rejected');
}

export const saveRecord = (env, id, record) => withDb(env, db => db.prepare('INSERT OR REPLACE INTO downloadstarry_gjw_records (contentId, data, savedAt) VALUES (?, ?, ?)').bind(id, JSON.stringify(record), Date.now()).run());

/** 建立這支影片時送出的完整資料，改瀏覽權限時要用；以前上傳的沒有保存。 */
export async function savedRecord(env, id) {
  const row = await withDb(env, db => db.prepare('SELECT data FROM downloadstarry_gjw_records WHERE contentId = ?').bind(id).first());
  return row && JSON.parse(row.data);
}

async function toGjw({env, video, metadata, cover, playlists, send}) {
  if (!cover) throw new Refused('乾淨世界規定一定要有封面。請勾選「同時設為各平台的封面」後再補傳一次');
  const made = await env.PLATFORMS.createGjw({title: metadata.title, description: metadata.description, privacy: metadata.privacy, cover});
  if (!made.ok) throw new Refused(made.error, /授權|審核|停用/.test(made.error) ? 'auth' : '');
  if (made.record) await saveRecord(env, made.contentId, made.record).catch(error => console.error('gjw record not saved', error));
  const url = await tusUpload({
    endpoint: 'https://vodapi.cloudokyo.cloud/api/v1/tus/upload', video, chunk: 10 * MB, onProgress: progress(send, video),
    authorization: async () => `Bearer ${await env.PLATFORMS.gjwToken()}`,
    metadata: {
      content_id: made.contentId, content_type: 'Video', channel_id: made.channelId, filetype: video.mimeType, filename: 'video.mp4', language: 'zh-TW',
      profile_name: 'fullbitrate', analyze_flag: 'true', auto_caption_flag: 'true', caption_priority: 'low', preview_start: '00:00:00', preview_end: '00:00:20', priority: 'low',
    },
  });
  for (let attempt = 1; ; attempt++) {
    const done = await env.PLATFORMS.finishGjw({tusUrl: url});
    if (done.ok) break;
    if (attempt === 4) throw new Refused(`影片已傳完，但乾淨世界還沒確認收到（${done.error}），請到乾淨世界後台看看`, 'check');
    await pause(1500 * attempt);
  }
  const filed = await fileInto(playlists, '乾淨世界', playlist => addToGjwPlaylist(env, made.contentId, playlist));
  return {id: made.contentId, url: `https://www.ganjingworld.com/video/${made.contentId}`, note: GJW_NOTES[metadata.privacy], ...filed};
}

// ---------- Odysee ----------

const ODYSEE_BID = '0.001'; // 官網的最低押金

/** 網址名稱可以用中文，但不能有 LBRY 的保留字元。 */
function odyseeSlug(title) {
  return Array.from(title.replace(/[\s=&#:$@%?;/\\"<>{}|^~[\]`\p{P}\p{C}]+/gu, '-').replace(/^-+|-+$/g, '')).slice(0, 60).join('');
}

export function odyseeName(title, now = Date.now()) {
  return `${odyseeSlug(title) || 'video'}-${Math.floor(now / 1000).toString(36)}`;
}

export async function odyseeCall(token, method, params) {
  const response = await fetch(`${ODYSEE}/proxy?m=${method}`, {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Lbry-Auth-Token': token}, body: JSON.stringify({jsonrpc: '2.0', method, params, id: Date.now()}),
  });
  const body = await response.json();
  if (!response.ok || body.error) throw new RemoteError(response.status, JSON.stringify(body.error || body));
  return body.result;
}

/** 只有公開的影片能放進播放清單（官網也這樣限制），因為 Odysee 的清單一定是公開的。 */
async function addToOdyseePlaylist({account, claimId, playlist, privacy, thumbnail}) {
  if (privacy !== 'public') throw new Refused('Odysee 只有公開的影片能放進播放清單，這支沒有加入');
  const name = odyseeSlug(playlist.title) || 'playlist';
  let found;
  for (let page = 1, pages = 1; page <= pages && !found; page++) {
    const list = await odyseeCall(account.token, 'collection_list', {page, page_size: 50});
    found = (list.items || []).find(item => item.value?.title === playlist.title || item.name === name);
    pages = Math.min(list.total_pages || 1, 20);
  }
  if (!found) {
    await odyseeCall(account.token, 'collection_create', {
      name, title: playlist.title, bid: ODYSEE_BID, claims: [claimId], channel_id: account.channelId, ...(thumbnail && {thumbnail_url: thumbnail}), blocking: true,
    });
  } else if (!found.value?.claims?.includes(claimId)) {
    // 只送新的一支：Odysee 會接在原有的影片後面，標題、封面與其他影片都不變。
    await odyseeCall(account.token, 'collection_update', {claim_id: found.claim_id, claims: [claimId], blocking: true});
  }
}

async function odyseeThumbnail(cover) {
  if (!cover) return '';
  try {
    const form = new FormData();
    form.set('file-input', new Blob([cover.image], {type: cover.mimeType}), cover.mimeType === 'image/png' ? 'cover.png' : 'cover.jpg');
    form.set('upload', 'Upload');
    const result = await (await fetch('https://thumbs.odycdn.com/upload', {method: 'POST', body: form, signal: AbortSignal.timeout(60000)})).json();
    if (/^success$/i.test(result.type) && /^https:\/\//.test(result.message)) return result.message;
    console.error('Odysee thumbnail rejected', JSON.stringify(result).slice(0, 200));
  } catch (error) {
    console.error('Odysee thumbnail unavailable', error);
  }
  return '';
}

/** 沒有指定頻道時，使用連接時選的那一個。 */
async function odyseeAccount(env, channelId) {
  const account = await env.PLATFORMS.odyseeTarget();
  return account && channelId ? {...account, channelId} : account;
}

async function toOdysee({env, video, metadata, slug, cover, playlists, channelId, publishedAt, send, poll = 5000, patience = 20 * 60000}) {
  const account = await odyseeAccount(env, channelId);
  if (!account) throw new Refused('還沒連接 Odysee', 'auth');
  const headers = {'X-Lbry-Auth-Token': account.token};
  const granted = await fetch(`${ODYSEE}/asynqueries/uploads/`, {method: 'POST', headers});
  const text = await granted.text();
  const {token, location} = (granted.ok && JSON.parse(text).payload) || {};
  if (!token || !location) throw new RemoteError(granted.status, text);

  const [thumbnail, uploaded] = await Promise.all([odyseeThumbnail(cover), tusUpload({
    endpoint: location, video, chunk: 50 * MB, onProgress: progress(send, video), authorization: async () => `Bearer ${token}`,
    metadata: {filename: 'video.mp4', filetype: video.mimeType},
  })]);
  await send({type: 'stage', message: 'Odysee 正在發布'});

  const hidden = HIDDEN[metadata.privacy], {fixed = {}} = metadata;
  const query = await fetch(`${ODYSEE}/asynqueries/`, {method: 'POST', headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify({
    jsonrpc: '2.0', method: 'stream_create', id: Date.now(), params: {
      name: odyseeName(slug), title: metadata.title, description: metadata.description, tags: switched([...(metadata.tags || []).map(tag => tag.toLowerCase()), ...CLOSED, ...(hidden ? [hidden] : [])], fixed),
      languages: [fixed.odyseeLanguage || 'zh-Hant'], ...licensed(fixed), locations: [], bid: ODYSEE_BID, release_time: publishedAt || publishedIn(metadata.description) || Math.floor(Date.now() / 1000), channel_id: account.channelId,
      ...(thumbnail && {thumbnail_url: thumbnail}), blocking: true, preview: false, file_path: uploaded.replace(/\/$/, ''),
    },
  })});
  const queued = await query.text();
  const id = query.ok && JSON.parse(queued).payload?.query_id;
  if (!id) throw new RemoteError(query.status, queued);

  for (let waited = 0; waited < patience; waited += poll) {
    await pause(poll);
    const state = await fetch(`${ODYSEE}/asynqueries/${encodeURIComponent(id)}`, {headers}).catch(() => null);
    if (!state || state.status === 202 || state.status === 204 || state.status === 429 || state.status >= 500) {
      await state?.body?.cancel();
      void send({type: 'stage', message: 'Odysee 正在發布'}); // 保持連線
      continue;
    }
    const body = await state.json().catch(() => ({}));
    const claim = body.result?.outputs?.[0];
    if (!state.ok || body.error || !claim) throw new RemoteError(state.status, JSON.stringify(body.error || body));
    if (playlists.length) void send({type: 'stage', message: 'Odysee 正在整理播放清單'});
    const filed = await fileInto(playlists, ' Odysee ', playlist => addToOdyseePlaylist({account, claimId: claim.claim_id, playlist, privacy: metadata.privacy, thumbnail}));
    return {id: claim.claim_id, ...await odyseeLink(account, claim, metadata.privacy), ...filed};
  }
  throw new Refused('影片已傳完，但 Odysee 還在處理，請晚點到 Odysee 確認，先不要重傳', 'check');
}

/** 不公開的影片要附上頻道簽名，別人才打得開。 */
async function odyseeLink(account, claim, privacy) {
  const url = `https://odysee.com/${encodeURIComponent(claim.name)}:${claim.claim_id}`;
  if (privacy === 'public') return {url, note: 'Odysee 已公開'};
  if (privacy === 'private') return {url, note: 'Odysee 已設為私人'};
  try {
    const hexdata = Array.from(new TextEncoder().encode(claim.claim_id), byte => byte.toString(16).padStart(2, '0')).join('');
    const {signature, signing_ts: time} = await odyseeCall(account.token, 'channel_sign', {channel_id: account.channelId, hexdata});
    return {url: `${url}?${new URLSearchParams({signature, signature_ts: time})}`, note: 'Odysee 已設為不公開，只有拿到連結的人看得到'};
  } catch (error) {
    console.error('Odysee link not signed', error);
    return {url, note: 'Odysee 已設為不公開，分享連結請到 Odysee 複製'};
  }
}

/** 這個帳號的一支影片，找不到就是 undefined。 */
const odyseeClaim = async (token, claimId) => ((await odyseeCall(token, 'stream_list', {claim_id: [claimId]})).items || []).find(item => item.claim_id === claimId);
const ODYSEE_GONE = '在這個 Odysee 帳號找不到這支影片';

const HIDDEN = {unlisted: 'c:unlisted', private: 'c:private'};
/** 一律關閉留言與按讚（擁有者 2026-12-24 指定）。Odysee 用標籤控制，見 odysee-frontend 的 ui/constants/tags.ts。 */
const CLOSED = ['c:disable-comments', 'c:disable-reactions-video'];

/** 改 Odysee 影片的瀏覽權限，回傳原本的狀態（old）或不能改的原因（refused）。它記在標籤裡，其他標籤要原樣留著。 */
export async function odyseePrivacy(env, {claimId, privacy}) {
  const account = await env.PLATFORMS.odyseeTarget();
  if (!account) throw new RemoteError(401, 'not connected');
  const claim = await odyseeClaim(account.token, claimId);
  if (!claim) return {refused: ODYSEE_GONE};
  const tags = claim.value?.tags || [], old = Object.keys(HIDDEN).find(name => tags.includes(HIDDEN[name])) || 'public';
  if (old !== privacy) {
    await odyseeCall(account.token, 'stream_update', {
      claim_id: claimId, clear_tags: true, tags: [...tags.filter(tag => ![...CLOSED, ...Object.values(HIDDEN)].includes(tag)), ...CLOSED, ...(HIDDEN[privacy] ? [HIDDEN[privacy]] : [])], blocking: true,
    });
  }
  return {old};
}

/** 永久刪除 Odysee 的影片，押金會退回來。again 是剛才試過一次、沒收到回應：這次找不到就是刪好了。 */
export async function odyseeErase(env, {claimId, again}) {
  const account = await env.PLATFORMS.odyseeTarget();
  if (!account) return {ok: false, status: 401, error: ''};
  if (!await odyseeClaim(account.token, claimId)) return again ? {ok: true} : {ok: false, refused: '在現在連接的 Odysee 帳號找不到，可能已經刪掉了'};
  await odyseeCall(account.token, 'stream_abandon', {claim_id: claimId, blocking: true});
  return {ok: true};
}

/** 擁有者指定的固定欄位（web/js/fields.js 的 FIXED）在 Odysee 怎麼寫，沒有指定的不寫。授權的名稱與網址照官網的 ui/constants/licenses.ts，另外兩項是標籤。 */
const DEEDS = {by: 'Attribution', 'by-sa': 'Attribution-ShareAlike', 'by-nd': 'Attribution-NoDerivatives', 'by-nc': 'Attribution-NonCommercial', 'by-nc-sa': 'Attribution-NonCommercial-ShareAlike', 'by-nc-nd': 'Attribution-NonCommercial-NoDerivatives'};
const PLAIN = {none: 'None', copyright: '版權所有', public: 'Public Domain'};
const SWITCHES = {odyseeDownload: ['hide', 'c:disable-download'], odyseeTips: ['off', 'disable-support']};
const licensed = ({odyseeLicense: id}) => !id ? {} : PLAIN[id] ? {license: PLAIN[id], license_url: ''} : {license: `Creative Commons ${DEEDS[id]} 4.0 International`, license_url: `https://creativecommons.org/licenses/${id}/4.0/legalcode`};
function switched(tags, fixed) {
  const all = new Set(tags);
  for (const [id, [on, tag]] of Object.entries(SWITCHES)) if (fixed[id] === on) all.add(tag); else if (fixed[id]) all.delete(tag);
  return [...all];
}

/** Odysee 自己的標籤，用來記瀏覽權限、限制內容與各種開關，不是給人看的標籤。 */
const OWN = /^(c:|chat:|disable-support$)/;
/**
 * 換掉 Odysee 影片的標題、說明、標籤、發布日期與封面（沒有給 title 就都不動），以及指定的固定欄位（fixed）。
 * 網址與誰看得到不變：Odysee 自己的標籤原樣留著。每改一次 Odysee 都會扣一點 LBC 手續費，所以只填固定欄位而內容都一樣時就不送。
 */
export async function odyseeRewrite(env, {claimId, title, description, tags = [], publishedAt, cover, fixed = {}}) {
  const account = await env.PLATFORMS.odyseeTarget();
  if (!account) throw new RemoteError(401, 'not connected');
  const claim = await odyseeClaim(account.token, claimId);
  if (!claim) return {refused: ODYSEE_GONE};
  const now = claim.value || {}, before = now.tags || [], text = title !== undefined, {odyseeLanguage: language} = fixed, license = licensed(fixed), thumbnail = await odyseeThumbnail(cover);
  if (cover && !thumbnail) throw new RemoteError(502, 'thumbnail not uploaded');
  const after = switched([...text ? tags.map(tag => tag.toLowerCase()) : before, ...CLOSED, ...before.filter(tag => OWN.test(tag))], fixed);
  const same = after.length === before.length && after.every(tag => before.includes(tag)) && (!language || String(now.languages) === language) && (!license.license || (now.license || 'None') === license.license && (now.license_url || '') === license.license_url);
  if (!text && same) return {};
  await odyseeCall(account.token, 'stream_update', {
    claim_id: claimId, ...(text && {title, description}), clear_tags: true, tags: after, ...(language && {clear_languages: true, languages: [language]}), ...license,
    ...(publishedAt && {release_time: publishedAt}), ...(thumbnail && {thumbnail_url: thumbnail}), blocking: true,
  });
  return {};
}

// ---------- Google 雲端硬碟 ----------

const FULL = 'Google 雲端硬碟的空間不夠了，請清出空間或升級容量';

/** 雲端硬碟沒有播放清單，用資料夾代替。不管選了什麼，檔案都只有本人看得到。 */
async function toDrive({env, video, metadata, playlists, folder, key, send}) {
  const {connected, problem, free} = await env.PLATFORMS.driveStatus();
  if (!connected) throw new Refused(problem === 'api' ? NO_API : 'Google 雲端硬碟還沒連接，或授權已失效，請到設定頁連接', 'auth');
  if (free !== null && free < video.size) throw new Refused(FULL, 'space');
  const [first, ...rest] = playlists;
  const file = await saveToDrive(env, {video, metadata, published: publishedIn(metadata.description), folders: first ? [first.title] : [], home: folder, key, onProgress: progress(send, video)});
  const filed = await fileInto(rest, ' Google 雲端硬碟', playlist => fileInDrive(env, file.id, playlist, folder));
  return {id: file.id, url: file.webViewLink, note: '只有你自己看得到', ...(first && {playlist: true}), ...filed};
}

// ---------- 共用 ----------

const NO_API = '還沒啟用 Google Drive API，請到設定頁的「上傳平台」按「去啟用」';

export function explain(platform, error) {
  const name = NAMES[platform];
  if (error instanceof Refused) return error.message;
  if (error instanceof SourceError) return error.message;
  if (!(error instanceof RemoteError)) return `傳到${name}時中斷了，請先到${name}確認影片是否已出現，再決定是否重傳`;
  const {status, detail} = error;
  if (/storageQuotaExceeded/.test(detail)) return FULL;
  if (/accessNotConfigured|SERVICE_DISABLED/.test(detail)) return NO_API;
  if (/not enough funds|insufficient/i.test(detail)) return 'Odysee 帳號的 LBC 餘額不足，無法發布。請先到 Odysee 領取或儲值少量 LBC';
  if (/email.*verif|auth_error/i.test(detail) || status === 401) return `${name}授權已失效，請到設定頁重新連接`;
  if (status === 429 || /[rR]ateLimitExceeded/.test(detail)) return `${name}暫時限制上傳次數，請晚點再試`;
  if (status === 403) return `${name}沒有給足夠的發布權限，請到設定頁重新連接並同意所有權限`;
  if (status === 413) return `影片超過${name}的大小上限`;
  return `${name}上傳失敗（${status}），請稍後再試`;
}

/** 失敗的種類，見 failureCode。不是平台明確拒絕的，都當成可能已經傳上去。 */
function codeOf(error) {
  if (error instanceof Refused) return error.code;
  if (error instanceof SourceError) return '';
  return error instanceof RemoteError ? failureCode(error.status, error.detail) : 'check';
}

/** 影片上傳之後才被放進合集時補加。Odysee 的清單只收公開影片，其餘略過。 */
export async function addToPlaylist(env, platform, id, playlist, privacy, {channelId, folder}) {
  if (platform === 'gjw') return addToGjwPlaylist(env, id, playlist);
  if (platform === 'gdrive') return fileInDrive(env, id, playlist, folder);
  if (platform === 'odysee' && privacy === 'public') return addToOdyseePlaylist({account: await odyseeAccount(env, channelId), claimId: id, playlist, privacy});
}

const UPLOADERS = {gjw: toGjw, odysee: toOdysee, gdrive: toDrive};
export const isPlatform = name => Object.hasOwn(UPLOADERS, name);

export async function platformStatus(env) {
  return json(await env.PLATFORMS.status());
}

export async function odyseeChannels(env) {
  try {
    return json(await env.PLATFORMS.odyseeChannels());
  } catch (error) {
    console.error('Odysee channels unavailable', error);
    throw new HttpError(502, '讀不到 Odysee 的頻道，請稍後再試或重新連接');
  }
}

export async function connectOdysee(request, env) {
  const input = await readJson(request);
  const text = name => String(input[name] ?? '').trim().slice(0, 500);
  if (text('channelId')) {
    if (!await env.PLATFORMS.chooseOdyseeChannel({id: text('channelId')})) throw new HttpError(400, '找不到這個 Odysee 頻道');
    return json({ok: true});
  }
  const token = text('token').replace(/^auth_token[\s=:]+/i, '');
  if (!/^[A-Za-z0-9]{20,100}$/.test(token)) throw new HttpError(400, 'auth_token 格式不正確，請只複製 Value 那一欄的內容');
  const result = await env.PLATFORMS.connectOdysee({token});
  if (!result.ok) throw new HttpError(422, result.error);
  return json({channel: result.channel, channels: result.channels});
}

export async function disconnectOdysee(env) {
  await env.PLATFORMS.disconnectOdysee();
  return json({ok: true});
}

/** approved 是 false 時，乾淨世界還沒核准這個應用程式，任何帳號都無法連接；null 是暫時問不到。 */
const gjwAppStatus = ({id, approved}) => json({appId: id, approved});

export async function gjwApp(env) {
  return gjwAppStatus(await env.PLATFORMS.gjwApp());
}

/** 換成在乾淨世界開發者平台建立的另一個應用程式。Secret 加密保存，不會再傳回來。 */
export async function saveGjwApp(request, env) {
  const input = await readJson(request);
  const id = String(input.appId ?? '').trim(), secret = String(input.appSecret ?? '').trim();
  if (!/^\d{10,30}$/.test(id)) throw new HttpError(400, 'App ID 格式不正確，應該是一長串數字');
  if (!/^[\x21-\x7e]{16,500}$/.test(secret)) throw new HttpError(400, 'App Secret 格式不正確，請按它旁邊的「Copy」複製完整內容');
  return gjwAppStatus(await env.PLATFORMS.saveGjwApp({id, secret}));
}

export async function connectGjw(env) {
  const url = await env.PLATFORMS.gjwLogin();
  if (!url) throw new HttpError(409, '乾淨世界還沒核准這個應用程式，通過審核後才能連接');
  return json({url});
}

export async function connectDrive(env) {
  return json({url: await env.PLATFORMS.driveLogin()});
}

export async function disconnectDrive(env) {
  await env.PLATFORMS.disconnectDrive();
  return json({ok: true});
}

export async function publish(request, env, ctx, platform) {
  const input = await readJson(request);
  if (!/^[a-f0-9]{32}$/.test(input.jobId)) throw new HttpError(400, '缺少下載工作編號，請重新下載影片');
  const coverJobId = String(input.coverJobId || '');
  if (coverJobId && !/^[a-f0-9]{32}$/.test(coverJobId)) throw new HttpError(400, '封面圖不正確');
  if (input.publishAt) throw new HttpError(400, `${NAMES[platform]}不支援預約公開`);
  const channelId = String(input.channelId || '');
  if (!/^[a-z0-9]{0,64}$/.test(channelId)) throw new HttpError(400, 'Odysee 頻道不正確');
  const key = String(input.key || '');
  if (!/^[\w-]{0,64}$/.test(key)) throw new HttpError(400, 'key 只能是英文、數字、底線與減號，最多 64 字');
  // 擁有者 2026-12-24 指定：自己上傳也一律要有播放清單，只有 Odysee 例外（它的清單只收公開影片）。
  if (input.playlists?.length > 1) throw new HttpError(400, '每支影片只能屬於一個播放清單');
  if (platform !== 'odysee' && !cleanPlaylists(input).length) throw new HttpError(400, `請選播放清單，上傳到「${NAMES[platform]}」一定要有`);
  delete input.home; // 只有自動同步能指定
  cleanMetadata(input); // 內容有問題就不必去讀影片
  const cover = await readCover(env, coverJobId);
  const video = await openVideo(env, input.jobId);
  return video.response || publishFrom(env, ctx, platform, input, {video, cover});
}

/** 自動同步也用這裡；影片可能在容器裡，也可能在雲端硬碟。video 與 cover 的格式見 stream.js。 */
export function publishFrom(env, ctx, platform, input, {video, cover}) {
  let playlists = cleanPlaylists(input), metadata = cleanMetadata(input);
  const {channelId = '', key = ''} = input, slug = cleanTitle(input.slug) || metadata.title, publishedAt = Number.isInteger(input.publishedAt) && input.publishedAt > 0 ? input.publishedAt : 0;
  if (needsShelf(platform, metadata.privacy) && playlists.length) [metadata, playlists] = [cleanMetadata({...input, title: shelved(metadata.title, playlists.map(({title}) => title))}), []];
  return eventStream(ctx, async send => {
    const result = await UPLOADERS[platform]({env, video, metadata, slug, cover, playlists, channelId, publishedAt, folder: input.home || cleanTitle(input.folder), key, send, poll: env.POLL_MS, patience: Math.min(Number(input.patience) || Infinity, 20 * 60000)});
    return {type: 'done', platform, privacy: platform === 'gdrive' ? 'private' : metadata.privacy, ...result};
  }, error => ({error: explain(platform, error), code: codeOf(error)}));
}
