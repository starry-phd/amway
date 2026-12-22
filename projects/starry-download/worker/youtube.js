/** 把已下載的影片直接串流到擁有者的 YouTube 頻道。授權由繁星共振保管，不會送到瀏覽器。 */
import {callContainer} from './container.js';
import {HttpError, json, readJson} from './http.js';

const PRIVACY = new Set(['private', 'unlisted', 'public']);
const VIDEO_TYPES = {mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska'};
const PROGRESS_STEP = 512 * 1024;
const encoder = new TextEncoder();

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
  if (status === 401 || /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(detail)) return 'YouTube 授權已失效或權限不足，請到繁星共振重新授權';
  return `YouTube 上傳失敗（${status}），請稍後再試`;
}

function videoType(response) {
  const extension = (response.headers.get('Content-Disposition') || '').match(/\.([a-z0-9]{2,4})(?:"|;|$)/i)?.[1]?.toLowerCase();
  const declared = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  return VIDEO_TYPES[extension] || (declared.startsWith('video/') ? declared : '');
}

/** Workers 需要 FixedLengthStream 才會送出 Content-Length；YouTube 以它判斷檔案是否完整。 */
function countedBody(source, size, onBytes) {
  const counted = source.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      onBytes(chunk.byteLength);
      controller.enqueue(chunk);
    },
  }));
  return typeof FixedLengthStream === 'function' ? counted.pipeThrough(new FixedLengthStream(size)) : counted;
}

async function addToPlaylist(env, playlistId, videoId) {
  try {
    const result = await env.YOUTUBE.addToPlaylist({playlistId, videoId});
    if (result.ok) return true;
    console.error('playlist rejected', result.status, result.error);
  } catch (error) {
    console.error('playlist unavailable', error);
  }
  return false;
}

/** 先把封面讀進記憶體（最多 2 MB）：影片傳很久時，容器裡的暫存檔可能已經過期。 */
async function readCover(request, env, jobId) {
  if (!jobId) return null;
  try {
    const response = await callContainer(new Request(new URL(`/api/jobs/${jobId}/file`, request.url)), env);
    const mimeType = (response.headers.get('Content-Type') || '').split(';')[0];
    if (response.ok && /^image\/(jpeg|png)$/.test(mimeType) && Number(response.headers.get('Content-Length')) <= 2 * 1024 * 1024) {
      return {image: await response.arrayBuffer(), mimeType};
    }
    await response.body?.cancel();
  } catch (error) {
    console.error('cover unavailable', error);
  }
  return null;
}

/** 回傳 true、'verify'（頻道還沒做手機驗證）或 false。 */
async function setCover(env, videoId, cover) {
  if (!cover) return false;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const result = await env.YOUTUBE.setThumbnail({videoId, ...cover});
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

export async function youtubeStatus(env) {
  if (!env.YOUTUBE) return json({connected: false, channelName: '', playlists: []});
  return json(await env.YOUTUBE.status());
}

export async function createPlaylist(request, env) {
  if (!env.YOUTUBE) throw new HttpError(503, '尚未連接繁星共振');
  const input = await readJson(request);
  const title = Array.from(String(input.title ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim()).slice(0, 150).join('');
  if (!title) throw new HttpError(400, '請填寫播放清單名稱');
  const result = await env.YOUTUBE.createPlaylist({title, privacy: PRIVACY.has(input.privacy) ? input.privacy : 'private'});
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
  const metadata = cleanMetadata(input);
  const cover = await readCover(request, env, coverJobId);

  const file = await callContainer(new Request(new URL(`/api/jobs/${input.jobId}/file`, request.url)), env);
  if (!file.ok || !file.body) return file;
  const fileSize = Number(file.headers.get('Content-Length'));
  const mimeType = videoType(file);
  if (!(fileSize > 0) || !mimeType) {
    await file.body.cancel();
    throw new HttpError(422, mimeType ? '無法判斷影片大小，請重新下載後再試' : '只能上傳影片檔到 YouTube');
  }

  const session = await env.YOUTUBE.createSession({...metadata, fileSize, mimeType}).catch(error => {
    console.error('Starry Sync createSession failed', error);
    return {ok: false, status: 503};
  });
  if (!session.ok) {
    console.error('YouTube session rejected', session.status, session.error);
    await file.body.cancel();
    throw new HttpError(502, session.error ? youtubeErrorMessage(session.status, session.error) : '繁星共振暫時無法連線，請稍後再試');
  }

  // 以逐行 JSON 回報進度，讓長時間上傳不會被當成沒有回應。
  const output = new TransformStream();
  const writer = output.writable.getWriter();
  const send = event => writer.write(encoder.encode(`${JSON.stringify(event)}\n`)).catch(() => {});
  const run = async () => {
    let sent = 0;
    let reported = 0;
    try {
      const response = await fetch(session.uploadUrl, {
        method: 'PUT',
        headers: {Authorization: `Bearer ${session.accessToken}`, 'Content-Type': mimeType},
        body: countedBody(file.body, fileSize, bytes => {
          sent += bytes;
          if (sent - reported >= PROGRESS_STEP || sent === fileSize) {
            reported = sent;
            void send({type: 'progress', sent, total: fileSize});
          }
        }),
        duplex: 'half',
      });
      const text = await response.text();
      if (!response.ok) {
        console.error('YouTube upload rejected', response.status, text.slice(0, 500));
        await send({type: 'error', error: youtubeErrorMessage(response.status, text)});
        return;
      }
      const video = JSON.parse(text);
      if (!video?.id) throw new Error('YouTube response has no video id');
      // 影片已經上傳成功；封面或清單失敗只提醒，不當成整體失敗。
      const [playlist, coverSet] = await Promise.all([
        playlistId ? addToPlaylist(env, playlistId, video.id) : null,
        coverJobId ? setCover(env, video.id, cover) : null,
      ]);
      await send({
        type: 'done',
        videoId: video.id,
        privacy: video.status?.privacyStatus || metadata.privacy,
        publishAt: video.status?.publishAt || metadata.publishAt || '',
        playlist,
        cover: coverSet,
      });
    } catch (error) {
      console.error('YouTube upload interrupted', error);
      // 連線中斷時無法確定 YouTube 是否已收下，不自動重試以免重複上傳。
      await send({type: 'error', error: '上傳中斷，請先到 YouTube Studio 確認影片是否已出現，再決定是否重傳'});
    } finally {
      await writer.close().catch(() => {});
    }
  };
  ctx.waitUntil(run());
  return new Response(output.readable, {headers: {
    'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  }});
}
