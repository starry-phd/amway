/** 把同一支影片上傳到乾淨世界、Facebook 粉絲專頁與 Odysee。授權由繁星共振保管，不會送到瀏覽器。 */
import {HttpError, json, readJson} from './http.js';
import {countedBody, eventStream, failureCode, openVideo, progress, readCover} from './stream.js';
import {RemoteError, tusUpload} from './tus.js';
import {cleanMetadata} from './youtube.js';
import {hashtag} from './hashtag.js';

const MB = 1024 * 1024;
const NAMES = {gjw: '乾淨世界', facebook: 'Facebook 粉專', odysee: 'Odysee'};
const ODYSEE = 'https://api.na-backend.odysee.com/api/v1';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** 可以直接顯示給使用者的原因。 */
class Refused extends Error {
  constructor(message, code = '') {
    super(message);
    this.code = code;
  }
}

/** 使用者選的 YouTube 播放清單；其他平台用同樣的名稱對應，沒有就建立一份。自動同步的影片可能屬於好幾份。 */
function cleanPlaylists({playlist, playlists}) {
  return (Array.isArray(playlists) ? playlists.slice(0, 20) : [playlist]).map(item => ({
    title: Array.from(String(item?.title ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim()).slice(0, 150).join(''),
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

async function toGjw({env, video, metadata, cover, playlists, send}) {
  if (!cover) throw new Refused('乾淨世界規定一定要有封面。請勾選「同時設為各平台的封面」後再補傳一次');
  const made = await env.PLATFORMS.createGjw({title: metadata.title, description: metadata.description, privacy: metadata.privacy, cover});
  if (!made.ok) throw new Refused(made.error, /授權|審核|停用/.test(made.error) ? 'auth' : '');
  const url = await tusUpload({
    endpoint: 'https://vodapi.cloudokyo.cloud/api/v1/tus/upload', video, chunk: 10 * MB, onProgress: progress(send, video.size),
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

// ---------- Facebook 粉絲專頁 ----------

function multipart(fields, file) {
  const boundary = `catcher${crypto.randomUUID().replace(/-/g, '')}`;
  const encoder = new TextEncoder();
  const parts = Object.entries(fields).map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('');
  const head = encoder.encode(`${parts}--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: ${file.type}\r\n\r\n`);
  const tail = encoder.encode(`\r\n--${boundary}--\r\n`);
  return {type: `multipart/form-data; boundary=${boundary}`, head, tail, size: head.length + file.size + tail.length};
}

/** 在影片片段的前後接上表單的頭尾，片段本身維持串流。 */
function wrap(source, head, tail) {
  return source.pipeThrough(new TransformStream({
    start(controller) { controller.enqueue(head); },
    flush(controller) { controller.enqueue(tail); },
  }));
}

async function toFacebook({env, video, metadata, cover, playlists, send}) {
  const target = await env.PLATFORMS.facebookTarget();
  if (!target) throw new Refused('還沒連接 Facebook 粉絲專頁', 'auth');
  const endpoint = `https://graph-video.facebook.com/${target.version}/${target.pageId}/videos`;
  const headers = {Authorization: `Bearer ${target.token}`};
  const reply = async response => {
    const text = await response.text();
    if (!response.ok) throw new RemoteError(response.status, text);
    return JSON.parse(text);
  };
  const form = fields => ({method: 'POST', headers, body: new URLSearchParams(fields)});
  const session = await reply(await fetch(endpoint, form({upload_phase: 'start', file_size: String(video.size)})));
  const report = progress(send, video.size);

  let start = Number(session.start_offset);
  let end = Number(session.end_offset);
  let failures = 0;
  while (start < end) {
    const from = start;
    const size = end - from;
    try {
      const parts = multipart({upload_phase: 'transfer', upload_session_id: session.upload_session_id, start_offset: String(from)},
        {name: 'video_file_chunk', filename: 'chunk.mp4', type: 'application/octet-stream', size});
      let sent = 0;
      const body = countedBody(wrap(await video.read(from, end), parts.head, parts.tail), parts.size, bytes => {
        sent += bytes;
        report(from + Math.min(size, sent));
      });
      const next = await reply(await fetch(endpoint, {method: 'POST', headers: {...headers, 'Content-Type': parts.type}, body, duplex: 'half'}));
      start = Number(next.start_offset);
      end = Number(next.end_offset);
      failures = 0;
    } catch (error) {
      // 同一段重送是安全的：Facebook 以 start_offset 判斷位置。
      if (++failures > 4 || (error instanceof RemoteError && error.status < 500)) throw error;
      await pause(1000 * 2 ** (failures - 1));
    }
  }

  // Graph API 的 video_lists 只能讀取，不能加入影片；改在貼文最後加上標籤分類。
  const tags = [...new Set(playlists.map(({title}) => hashtag(title)).filter(Boolean))];
  const words = metadata.description.split(/\s+/);
  const description = [metadata.description, tags.filter(tag => !words.includes(tag)).join(' ')].filter(Boolean).join('\n\n');
  const live = metadata.privacy === 'public';
  const finish = new FormData();
  for (const [name, value] of Object.entries({
    upload_phase: 'finish', upload_session_id: session.upload_session_id, title: metadata.title, description,
    published: String(live), ...(!live && {unpublished_content_type: 'DRAFT'}),
  })) finish.set(name, value);
  if (cover) finish.set('thumb', new Blob([cover.image], {type: cover.mimeType}), cover.mimeType === 'image/png' ? 'cover.png' : 'cover.jpg');
  const finished = await reply(await fetch(endpoint, {method: 'POST', headers, body: finish}));
  if (finished.success === false) throw new RemoteError(502, 'finish refused');

  const info = await fetch(`https://graph.facebook.com/${target.version}/${session.video_id}?fields=permalink_url`, {headers}).then(response => response.json()).catch(() => ({}));
  return {
    id: String(session.video_id), url: info.permalink_url ? new URL(info.permalink_url, 'https://www.facebook.com').href : `https://www.facebook.com/${target.pageId}`,
    note: live ? 'Facebook 處理完就會公開' : '已存成草稿，可到粉專的 Meta Business Suite 發布',
    ...(playlists.length && {playlist: false, playlistNote: tags.length ? `已在貼文加上標籤 ${tags.join(' ')}` : 'Facebook 不開放程式加入播放清單，需要的話請到粉專手動加入'}),
  };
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

async function odyseeCall(token, method, params) {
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

async function toOdysee({env, video, metadata, cover, playlists, send, poll = 5000, patience = 20 * 60000}) {
  const account = await env.PLATFORMS.odyseeTarget();
  if (!account) throw new Refused('還沒連接 Odysee', 'auth');
  const headers = {'X-Lbry-Auth-Token': account.token};
  const granted = await fetch(`${ODYSEE}/asynqueries/uploads/`, {method: 'POST', headers});
  const text = await granted.text();
  const {token, location} = (granted.ok && JSON.parse(text).payload) || {};
  if (!token || !location) throw new RemoteError(granted.status, text);

  const [thumbnail, uploaded] = await Promise.all([odyseeThumbnail(cover), tusUpload({
    endpoint: location, video, chunk: 50 * MB, onProgress: progress(send, video.size), authorization: async () => `Bearer ${token}`,
    metadata: {filename: 'video.mp4', filetype: video.mimeType},
  })]);
  await send({type: 'stage', message: 'Odysee 正在發布'});

  const hidden = {unlisted: 'c:unlisted', private: 'c:private'}[metadata.privacy];
  const query = await fetch(`${ODYSEE}/asynqueries/`, {method: 'POST', headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify({
    jsonrpc: '2.0', method: 'stream_create', id: Date.now(), params: {
      name: odyseeName(metadata.title), title: metadata.title, description: metadata.description, tags: [...(metadata.tags || []).map(tag => tag.toLowerCase()), ...(hidden ? [hidden] : [])],
      languages: ['zh-Hant'], locations: [], bid: ODYSEE_BID, release_time: Math.floor(Date.now() / 1000), channel_id: account.channelId,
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

// ---------- 共用 ----------

export function explain(platform, error) {
  const name = NAMES[platform];
  if (error instanceof Refused) return error.message;
  if (!(error instanceof RemoteError)) return /過期/.test(error?.message) ? error.message : `傳到${name}時中斷了，請先到${name}確認影片是否已出現，再決定是否重傳`;
  const {status, detail} = error;
  if (/not enough funds|insufficient/i.test(detail)) return 'Odysee 帳號的 LBC 餘額不足，無法發布。請先到 Odysee 領取或儲值少量 LBC';
  if (/email.*verif|auth_error/i.test(detail) || status === 401 || /"code":\s*190\b/.test(detail)) return `${name}授權已失效，請到設定頁重新連接`;
  if (/"code":\s*(200|10)\b/.test(detail) || status === 403) return `${name}沒有給足夠的發布權限，請到設定頁重新連接並同意所有權限`;
  if (status === 413) return `影片超過${name}的大小上限`;
  if (status === 429 || /"code":\s*(4|17|32|368)\b/.test(detail)) return `${name}暫時限制上傳次數，請晚點再試`;
  return `${name}上傳失敗（${status}），請稍後再試`;
}

/** 失敗的種類，見 failureCode。不是平台明確拒絕的，都當成可能已經傳上去。 */
function codeOf(error) {
  if (error instanceof Refused) return error.code;
  return error instanceof RemoteError ? failureCode(error.status, error.detail) : /過期/.test(error?.message) ? '' : 'check';
}

/** 影片上傳之後才被放進合集時補加。Facebook 不開放，直接略過。 */
export async function addToPlaylist(env, platform, id, playlist, privacy) {
  if (platform === 'gjw') return addToGjwPlaylist(env, id, playlist);
  if (platform === 'odysee' && privacy === 'public') return addToOdyseePlaylist({account: await env.PLATFORMS.odyseeTarget(), claimId: id, playlist, privacy});
}

const UPLOADERS = {gjw: toGjw, facebook: toFacebook, odysee: toOdysee};
export const isPlatform = name => Object.hasOwn(UPLOADERS, name);

export async function platformStatus(env) {
  const none = {connected: false, name: ''};
  if (!env.PLATFORMS) return json({gjw: none, facebook: none, odysee: none});
  return json(await env.PLATFORMS.status());
}

export async function connectOdysee(request, env) {
  if (!env.PLATFORMS) throw new HttpError(503, '尚未連接繁星共振');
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
  await env.PLATFORMS?.disconnectOdysee();
  return json({ok: true});
}

export async function publish(request, env, ctx, platform) {
  if (!env.PLATFORMS) throw new HttpError(503, '尚未連接繁星共振');
  const input = await readJson(request);
  if (!/^[a-f0-9]{32}$/.test(input.jobId)) throw new HttpError(400, '缺少下載工作編號，請重新下載影片');
  const coverJobId = String(input.coverJobId || '');
  if (coverJobId && !/^[a-f0-9]{32}$/.test(coverJobId)) throw new HttpError(400, '封面圖不正確');
  if (input.publishAt) throw new HttpError(400, `${NAMES[platform]}不支援預約公開`);
  const metadata = cleanMetadata(input);
  const cover = await readCover(request, env, coverJobId);
  const video = await openVideo(request, env, input.jobId);
  if (video.response) return video.response;
  return eventStream(ctx, async send => {
    const result = await UPLOADERS[platform]({env, video, metadata, cover, playlists: cleanPlaylists(input), send, poll: env.POLL_MS, patience: Math.min(Number(input.patience) || Infinity, 20 * 60000)});
    return {type: 'done', platform, privacy: metadata.privacy, ...result};
  }, error => ({error: explain(platform, error), code: codeOf(error)}));
}
