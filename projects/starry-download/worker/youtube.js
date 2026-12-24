/** 把已下載的影片直接串流到擁有者的 YouTube 頻道。授權由繁星共振保管，不會送到瀏覽器。 */
import {withDb} from './db.js';
import {HttpError, json, readJson} from './http.js';
import {readPins} from './pins.js';
import {countedBody, eventStream, failureCode, openVideo, progress, readCover} from './stream.js';

const PRIVACY = new Set(['private', 'unlisted', 'public']);
const encoder = new TextEncoder();

/** 說明裡的「原發布時間」精確到秒，可以用來認出同一支影片。 */
export function publishedIn(description) {
  const [, day, time] = String(description || '').match(/原發布時間：(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/) || [];
  return day ? Date.parse(`${day}T${time}+08:00`) / 1000 : 0;
}

/** 頻道編號；空字串是主要頻道。 */
export function cleanChannel(value) {
  const channel = String(value ?? '').trim();
  if (channel && !/^UC[\w-]{10,40}$/.test(channel)) throw new HttpError(400, 'YouTube 頻道不正確');
  return channel;
}

/** YouTube：標題最多 100 字、說明最多 5000 bytes，兩者都不能有角括號。 */
export function cleanMetadata(input, now = Date.now()) {
  const strip = value => String(value ?? '').replace(/[<>]/g, '').trim();
  const title = Array.from(strip(input.title).replace(/\s+/g, ' ')).slice(0, 100).join('');
  if (!title) throw new HttpError(400, '請填寫影片標題');
  let description = '';
  let size = 0;
  for (const char of strip(input.description)) {
    size += encoder.encode(char).length;
    if (size > 5000) break;
    description += char;
  }

  const metadata = {title, description, privacy: PRIVACY.has(input.privacy) ? input.privacy : 'private'};
  const tags = cleanTags(input.tags);
  if (tags.length) metadata.tags = tags;
  if (input.publishAt) {
    const time = Date.parse(input.publishAt);
    if (!(time > now)) throw new HttpError(400, '預約發布時間必須晚於現在');
    metadata.publishAt = new Date(time).toISOString();
  }
  if (input.recordingDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.recordingDate) || Number.isNaN(Date.parse(input.recordingDate))) {
      throw new HttpError(400, '拍攝日期格式不正確');
    }
    metadata.recordingDate = input.recordingDate;
  }
  if (input.containsSyntheticMedia === true) metadata.containsSyntheticMedia = true; // YouTube Studio 的「變造或合成內容」
  return metadata;
}

/** YouTube 標籤合計最多 500 字；含空白的標籤會被加上引號，多算兩個字。 */
export function cleanTags(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[,，、\n]/);
  const tags = [];
  let length = 0;
  for (const item of list) {
    const tag = String(item ?? '').replace(/[<>#＃,"]/g, '').replace(/\s+/g, ' ').trim();
    if (!tag || tags.includes(tag)) continue;
    length += tag.length + (tag.includes(' ') ? 2 : 0) + (tags.length ? 1 : 0);
    if (length > 500) break;
    tags.push(tag);
  }
  return tags;
}

export function youtubeErrorMessage(status, detail = '') {
  if (/uploadLimitExceeded/.test(detail)) return 'YouTube 頻道今天的上傳數量已達上限，請明天再試';
  if (/quotaExceeded|rateLimitExceeded|dailyLimitExceeded/.test(detail)) return 'YouTube API 今天的額度已用完，請明天再試';
  if (/youtubeSignupRequired/.test(detail)) return '這個 Google 帳號還沒有 YouTube 頻道';
  if (/accessNotConfigured|SERVICE_DISABLED/.test(detail)) return 'Google 專案尚未啟用 YouTube Data API v3';
  if (/invalidPublishAt/.test(detail)) return 'YouTube 不接受這個預約時間，請選晚一點的時間';
  if (status === 401 || /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(detail)) return 'YouTube 授權已失效或權限不足，請到設定頁的「上傳平台」重新連接';
  return `YouTube 上傳失敗（${status}），請稍後再試`;
}

async function addToPlaylist(env, channel, playlistId, videoId) {
  try {
    const result = await env.YOUTUBE.addToPlaylist({playlistId, videoId, channel});
    if (result.ok) return true;
    console.error('playlist rejected', result.status, result.error);
  } catch (error) {
    console.error('playlist unavailable', error);
  }
  return false;
}

/** 回傳 true、'verify'（頻道還沒做手機驗證）或 false。 */
async function setCover(env, channel, videoId, cover) {
  if (!cover) return false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const result = await env.YOUTUBE.setThumbnail({videoId, ...cover, channel});
      if (result.ok) return true;
      console.error('thumbnail rejected', result.status, result.error);
      if (result.status === 403 && !/quota|rateLimit/i.test(result.error)) return 'verify';
      if (result.status !== 404 && result.status < 500) return false;
    } catch (error) {
      console.error('thumbnail unavailable', error);
    }
    // 剛上傳的影片偶爾要等一下才找得到。
    if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1500 * attempt));
  }
  return false;
}

export async function youtubeStatus(request, env, member) {
  if (!env.YOUTUBE) return json({connected: false, channelName: '', playlists: [], pins: []});
  const [status, pins] = await Promise.all([env.YOUTUBE.status({channel: cleanChannel(new URL(request.url).searchParams.get('channelId'))}), readPins(env, member)]);
  return json({...status, pins});
}

/** 上傳紀錄用的名稱：主要頻道是 YouTube，另外加入的附上頻道名稱。微信自動同步靠它認出一鍵上傳過的影片。 */
export const channelLabel = (id, name) => id ? `YouTube（${String(name).replaceAll('、', ' ')}）` : 'YouTube';

/**
 * 可以上傳的頻道：主要頻道的 id 是空字串，另外加入的可以屬於不同的 Google 帳號。主要頻道也能中斷，之後就只剩另外加入的。
 * default 是網頁「一鍵上傳」預設的頻道，跟著帳號走。
 */
export async function youtubeChannels(env, member) {
  const [channels, picked] = await Promise.all([env.YOUTUBE ? env.YOUTUBE.channels() : [],
    withDb(env, db => db.prepare("SELECT value FROM downloadstarry_preferences WHERE userId = ? AND name = 'youtubeChannel'").bind(member.id).first())]);
  return json({channels, default: channels.some(({id}) => id === picked?.value) ? picked.value : channels[0]?.id ?? ''});
}

/** 帶 default 是更換預設頻道；沒有帶就是要加入新的頻道，回傳 Google 登入網址。 */
export async function changeYoutubeChannels(request, env, member) {
  if (!env.YOUTUBE) throw new HttpError(503, '尚未連接繁星共振');
  const input = await readJson(request);
  if (input.default === undefined) return json({url: await env.YOUTUBE.login()});
  const id = cleanChannel(input.default);
  if (id && !(await env.YOUTUBE.channels()).some(channel => channel.id === id)) throw new HttpError(400, '找不到這個 YouTube 頻道，請先加入');
  await withDb(env, db => db.prepare("INSERT INTO downloadstarry_preferences (userId, name, value) VALUES (?, 'youtubeChannel', ?) ON CONFLICT(userId, name) DO UPDATE SET value = excluded.value").bind(member.id, id).run());
  return youtubeChannels(env, member);
}

/** 自動同步沒有指定頻道的，都是傳到主要頻道：改成剩下的頻道，並記下以前的影片在哪個頻道。 */
const leaveMain = (env, member, main, next) => withDb(env, db => db.batch([
  db.prepare(`UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.youtube.channel', ?) WHERE sourceId IN (SELECT id FROM downloadstarry_sync_sources WHERE userId = ?)
    AND json_extract(done, '$.youtube.id') IS NOT NULL AND json_extract(done, '$.youtube.channel') IS NULL`).bind(main, member.id),
  db.prepare(`UPDATE downloadstarry_sync_sources SET settings = json_set(settings, '$.youtubeChannel', ?), state = json_remove(state, '$.connectedAt', '$.pauses.youtube')
    WHERE userId = ? AND IFNULL(json_extract(settings, '$.youtubeChannel'), '') = ''`).bind(next, member.id),
]));

export async function removeYoutubeChannel(request, env, member) {
  const id = cleanChannel((await readJson(request)).id);
  const left = (await env.YOUTUBE.channels()).filter(channel => channel.id !== id);
  if (!left.length) throw new HttpError(400, '請先加入另一個頻道，再中斷這個');
  const removed = await env.YOUTUBE.removeChannel({id});
  if (!id) await leaveMain(env, member, removed, left[0].id);
  return youtubeChannels(env, member);
}

export async function createPlaylist(request, env) {
  if (!env.YOUTUBE) throw new HttpError(503, '尚未連接繁星共振');
  const input = await readJson(request);
  const title = Array.from(String(input.title ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim()).slice(0, 150).join('');
  if (!title) throw new HttpError(400, '請填寫播放清單名稱');
  const result = await env.YOUTUBE.createPlaylist({title, privacy: PRIVACY.has(input.privacy) ? input.privacy : 'private', channel: cleanChannel(input.channelId)});
  if (!result.ok) {
    console.error('playlist creation rejected', result.status, result.error);
    throw new HttpError(502, youtubeErrorMessage(result.status, result.error).replace('YouTube 上傳失敗', '無法新增播放清單'));
  }
  return json(result.playlist);
}

export async function uploadToYouTube(request, env, ctx) {
  if (!env.YOUTUBE) throw new HttpError(503, '尚未連接繁星共振');
  const input = await readJson(request);
  if (!/^[a-f0-9]{32}$/.test(input.jobId)) throw new HttpError(400, '缺少下載工作編號，請重新下載影片');
  const playlistId = String(input.playlistId || '');
  if (playlistId && !/^[A-Za-z0-9_-]{2,80}$/.test(playlistId)) throw new HttpError(400, '播放清單不正確');
  const coverJobId = String(input.coverJobId || '');
  if (coverJobId && !/^[a-f0-9]{32}$/.test(coverJobId)) throw new HttpError(400, '封面圖不正確');
  cleanMetadata(input); // 內容有問題就不必去讀影片
  const cover = await readCover(env, coverJobId);
  const video = await openVideo(env, input.jobId);
  return video.response || sendToYouTube(env, ctx, input, {video, cover});
}

/** 自動同步也用這裡；影片可能在容器裡，也可能在雲端硬碟。source 與 cover 的格式見 stream.js。 */
export async function sendToYouTube(env, ctx, input, {video: source, cover}) {
  const channel = cleanChannel(input.channelId), playlistId = String(input.playlistId || ''), metadata = cleanMetadata(input);
  const {size: fileSize, mimeType} = source;
  const file = await source.read(0, fileSize); // 先確定讀得到影片，才用掉一次上傳額度
  const session = await env.YOUTUBE.createSession({...metadata, fileSize, mimeType, channel}).catch(error => {
    console.error('Starry Sync createSession failed', error);
    return {ok: false, status: 503};
  });
  if (!session.ok) {
    console.error('YouTube session rejected', session.status, session.error);
    await file.cancel();
    throw new HttpError(502, session.error ? youtubeErrorMessage(session.status, session.error) : '繁星共振暫時無法連線，請稍後再試', session.error && failureCode(session.status, session.error));
  }

  return eventStream(ctx, async send => {
    const report = progress(send, source);
    let sent = 0;
    const response = await fetch(session.uploadUrl, {
      method: 'PUT',
      headers: {Authorization: `Bearer ${session.accessToken}`, 'Content-Type': mimeType},
      body: countedBody(file, fileSize, report && (bytes => report(sent += bytes))),
      duplex: 'half',
    });
    const text = await response.text();
    if (!response.ok) {
      console.error('YouTube upload rejected', response.status, text.slice(0, 500));
      return {type: 'error', error: youtubeErrorMessage(response.status, text), code: failureCode(response.status, text)};
    }
    const video = JSON.parse(text);
    if (!video?.id) throw new Error('YouTube response has no video id');
    // 影片已經上傳成功；封面或清單失敗只提醒，不當成整體失敗。
    const [playlist, coverSet] = await Promise.all([
      playlistId ? addToPlaylist(env, channel, playlistId, video.id) : null,
      input.coverJobId || cover ? setCover(env, channel, video.id, cover) : null,
    ]);
    return {
      type: 'done', videoId: video.id, privacy: video.status?.privacyStatus || metadata.privacy,
      publishAt: video.status?.publishAt || metadata.publishAt || '', playlist, cover: coverSet,
    };
  // 連線中斷時無法確定 YouTube 是否已收下，不自動重試以免重複上傳。
  }, () => ({error: '上傳中斷，請先到 YouTube Studio 確認影片是否已出現，再決定是否重傳', code: 'check'}));
}
