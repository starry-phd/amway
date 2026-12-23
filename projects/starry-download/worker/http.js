/** 所有模組共用的回應、檢查與雜湊工具。 */

const encoder = new TextEncoder();

export function json(data, status = 200, headers = {}) {
  return Response.json(data, {status, headers: {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  }});
}

/** 丟出後由路由器轉成 JSON 回應，訊息會直接顯示給使用者。 */
export class HttpError extends Error {
  constructor(status, message, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** 會改變資料的請求必須來自本站，避免其他網站冒用登入狀態。 */
export function requireSameOrigin(request) {
  if (['GET', 'HEAD'].includes(request.method)) return;
  const origin = request.headers.get('Origin');
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    throw new HttpError(403, '不接受來自其他網站的操作');
  }
}

export async function readJson(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, '資料格式不正確');
  return body;
}

export async function sha256(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function text(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

export function webUrl(value, max = 4096) {
  const url = text(value, max);
  return /^https?:\/\/[^\s]+$/i.test(url) ? url : '';
}
