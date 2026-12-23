/** 把容器裡的影片串流到各平台共用的工具。影片不會整支放進記憶體。 */
import {callContainer} from './container.js';
import {HttpError} from './http.js';

const VIDEO_TYPES = {mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska'};
const PROGRESS_STEP = 512 * 1024;
const encoder = new TextEncoder();

function videoType(response) {
  const extension = (response.headers.get('Content-Disposition') || '').match(/\.([a-z0-9]{2,4})(?:"|;|$)/i)?.[1]?.toLowerCase();
  const declared = (response.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  return VIDEO_TYPES[extension] || (declared.startsWith('video/') ? declared : '');
}

/**
 * Workers 需要 FixedLengthStream 才會送出 Content-Length；平台以它判斷檔案是否完整。
 * 沒有 onBytes 時整段交給 Cloudflare 直接轉送，不經過我們的程式：背景同步一輪要轉幾 GB，
 * 每一小塊都算一次的話，會超過一次執行 30 秒的運算上限而被中止（2026-12-24 實際發生）。
 */
export function countedBody(source, size, onBytes) {
  const counted = !onBytes ? source : source.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      onBytes(chunk.byteLength);
      controller.enqueue(chunk);
    },
  }));
  return typeof FixedLengthStream === 'function' ? counted.pipeThrough(new FixedLengthStream(size)) : counted;
}

const fileRequest = (jobId, headers) => new Request(`https://container/api/jobs/${jobId}/file`, {headers});

/** 要上傳的影片讀不到了：和平台無關，可以放心重試。message 直接顯示給使用者。 */
export class SourceError extends Error {}

/** 先把封面讀進記憶體（最多 2 MB）：影片傳很久時，容器裡的暫存檔可能已經過期。 */
export async function readCover(env, jobId) {
  if (!jobId) return null;
  try {
    const response = await callContainer(fileRequest(jobId), env);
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

/** 開啟影片以便分段讀取。找不到檔案時回傳容器原本的錯誤回應。 */
export async function openVideo(env, jobId) {
  const first = await callContainer(fileRequest(jobId, {Range: 'bytes=0-0'}), env);
  if (!first.ok) return {response: first};
  await first.body?.cancel();
  const size = Number((first.headers.get('Content-Range') || '').split('/')[1]);
  const mimeType = videoType(first);
  if (first.status !== 206 || !(size > 0) || !mimeType) throw new HttpError(422, mimeType ? '無法判斷影片大小，請重新下載後再試' : '只能上傳影片檔');
  return {size, mimeType, async read(start, end) {
    const part = await callContainer(fileRequest(jobId, {Range: `bytes=${start}-${end - 1}`}), env);
    if (part.status !== 206 || !part.body) {
      await part.body?.cancel();
      throw new SourceError('下載的影片已經過期，請重新上傳一次');
    }
    return part.body;
  }};
}

/**
 * 上傳失敗的種類，讓背景同步決定下一步：limit 今天額度用完、auth 授權失效、funds 餘額不足、space 硬碟滿了、
 * check 可能已經傳上去（不能自動重傳）、空字串是可以再試的一般錯誤。
 */
export function failureCode(status, detail = '') {
  if (/storageQuotaExceeded/.test(detail)) return 'space';
  if (/(uploadLimit|quota|[rR]ateLimit|dailyLimit)Exceeded/.test(detail) || status === 429) return 'limit';
  if (/not enough funds/i.test(detail)) return 'funds';
  if (status === 401 || status === 403 || /insufficientPermissions|SCOPE_INSUFFICIENT|auth_error/i.test(detail)) return 'auth';
  return '';
}

/** 以逐行 JSON 回報進度，讓長時間上傳不會被當成沒有回應。run 丟出的錯誤由 explain 轉成 {error, code}。 */
export function eventStream(ctx, run, explain) {
  const output = new TransformStream();
  const writer = output.writable.getWriter();
  const send = event => writer.write(encoder.encode(`${JSON.stringify(event)}\n`)).catch(() => {});
  ctx.waitUntil((async () => {
    try {
      await send(await run(send));
    } catch (error) {
      console.error('upload failed', error);
      await send({type: 'error', ...explain(error)});
    } finally {
      await writer.close().catch(() => {});
    }
  })());
  return new Response(output.readable, {headers: {
    'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  }});
}

/** 每多傳一段才回報一次，避免事件太多。video.quiet 是背景同步，沒有人在看，不回報。 */
export function progress(send, {size: total, quiet}) {
  if (quiet) return null;
  let reported = 0;
  return sent => {
    if (sent < reported) reported = sent; // 重傳時會倒退
    if (sent - reported < PROGRESS_STEP && sent !== total) return;
    reported = sent;
    void send({type: 'progress', sent, total});
  };
}
