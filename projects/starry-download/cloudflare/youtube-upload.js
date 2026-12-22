import {authorize, errorResponse, handleRequest} from './access.js';
import {isSuperAdminRequest} from './super-admin.js';

const PRIVACY = new Set(['private', 'unlisted', 'public']);
const VIDEO_TYPES = {mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska'};
const PROGRESS_STEP = 512 * 1024;
const encoder = new TextEncoder();

/** YouTube：標題最多 100 字、說明最多 5000 bytes，兩者都不能有角括號。 */
export function cleanMetadata(input = {}) {
  const strip = value => String(value ?? '').replace(/[<>]/g, '').trim();
  const title = Array.from(strip(input.title).replace(/\s+/g, ' ')).slice(0, 100).join('');
  let description = strip(input.description);
  if (encoder.encode(description).length > 5000) {
    let size = 0;
    let kept = '';
    for (const char of description) {
      size += encoder.encode(char).length;
      if (size > 5000) break;
      kept += char;
    }
    description = kept;
  }
  return {title, description, privacy: PRIVACY.has(input.privacy) ? input.privacy : 'private'};
}

export function youtubeErrorMessage(status, text) {
  const detail = String(text || '');
  if (/uploadLimitExceeded/.test(detail)) return 'YouTube 頻道今天的上傳數量已達上限，請明天再試';
  if (/quotaExceeded|rateLimitExceeded|dailyLimitExceeded/.test(detail)) return 'YouTube API 今天的額度已用完，請明天再試';
  if (/youtubeSignupRequired/.test(detail)) return '這個 Google 帳號還沒有 YouTube 頻道';
  if (/accessNotConfigured|SERVICE_DISABLED/.test(detail)) return 'Google 專案尚未啟用 YouTube Data API v3';
  if (status === 401 || /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(detail)) return 'YouTube 授權已失效或權限不足，請到繁星共振重新授權';
  return `YouTube 上傳失敗（${status}），請稍後再試`;
}

function videoType(response) {
  const disposition = response.headers.get('Content-Disposition') || '';
  const extension = disposition.match(/\.([a-z0-9]{2,4})(?:"|;|$)/i)?.[1]?.toLowerCase();
  const declared = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  return VIDEO_TYPES[extension] || (declared.startsWith('video/') ? declared : '');
}

/** Workers 需要 FixedLengthStream 才會送出 Content-Length；YouTube 以它判斷檔案是否完整。 */
function countedBody(source, size, onBytes) {
  const counter = new TransformStream({
    transform(chunk, controller) {
      onBytes(chunk.byteLength);
      controller.enqueue(chunk);
    },
  });
  const counted = source.pipeThrough(counter);
  return typeof FixedLengthStream === 'function' ? counted.pipeThrough(new FixedLengthStream(size)) : counted;
}

async function upload(request, env, ctx) {
  const input = await request.json().catch(() => null);
  const jobId = String(input?.jobId || '');
  if (!/^[a-f0-9]{32}$/.test(jobId)) return errorResponse('缺少下載工作編號，請重新下載影片', 400);
  const metadata = cleanMetadata(input);
  if (!metadata.title) return errorResponse('請填寫影片標題', 400);

  const fileUrl = new URL(`/api/download/${jobId}/file`, request.url);
  const file = await handleRequest(new Request(fileUrl), env);
  if (!file.ok || !file.body) return file;
  const fileSize = Number(file.headers.get('Content-Length'));
  const mimeType = videoType(file);
  if (!(fileSize > 0) || !mimeType) {
    await file.body.cancel();
    return errorResponse(mimeType ? '無法判斷影片大小，請重新下載後再試' : '只能上傳影片檔到 YouTube', 422);
  }

  let session;
  try {
    session = await env.YOUTUBE.createSession({...metadata, fileSize, mimeType});
  } catch (error) {
    console.error('Starry Sync createSession failed', error);
    session = {ok: false, status: 503, error: ''};
  }
  if (!session.ok) {
    console.error('YouTube session rejected', session.status, session.error);
    await file.body.cancel();
    return errorResponse(session.status === 503 && !session.error
      ? '繁星共振暫時無法連線，請稍後再試'
      : youtubeErrorMessage(session.status, session.error), 502);
  }

  // 以逐行 JSON 回報進度，讓長時間上傳不會被當成沒有回應。
  const output = new TransformStream();
  const writer = output.writable.getWriter();
  const send = event => writer.write(encoder.encode(`${JSON.stringify(event)}\n`)).catch(() => {});
  let sent = 0;
  let reported = 0;
  const run = async () => {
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
      await send({type: 'done', videoId: video.id, privacy: video.status?.privacyStatus || metadata.privacy});
    } catch (error) {
      console.error('YouTube upload interrupted', error);
      // 連線中斷時無法確定 YouTube 是否已收下，不自動重試以免重複上傳。
      await send({type: 'error', error: '上傳中斷，請先到 YouTube Studio 確認影片是否已出現，再決定是否重傳'});
    } finally {
      await writer.close().catch(() => {});
    }
  };
  const running = run();
  ctx?.waitUntil?.(running);
  return new Response(output.readable, {headers: {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }});
}

export async function handleYouTubeRequest(request, env, ctx) {
  const {pathname} = new URL(request.url);
  const rejected = await authorize(request, env);
  if (rejected) return rejected;
  if (!await isSuperAdminRequest(request, env)) return errorResponse('只有超級管理員可以使用此功能', 403);
  if (!env.YOUTUBE) return errorResponse('尚未連接繁星共振', 503);
  if (pathname === '/api/youtube/status' && request.method === 'GET') {
    return Response.json(await env.YOUTUBE.status(), {headers: {'Cache-Control': 'no-store'}});
  }
  if (pathname === '/api/youtube/upload' && request.method === 'POST') return upload(request, env, ctx);
  return errorResponse('找不到此功能', 404);
}
