import type { ApiError } from '../../shared/types';
import { grantFor } from './grants';

/** 所有伺服器請求都走這裡：同源、帶登入 Cookie、錯誤訊息已經是可以給人看的中文。 */
export class RequestError extends Error {
  constructor(readonly status: number, message: string, readonly code = '') { super(message); }
}

type Options = { body?: unknown; signal?: AbortSignal; /** 上傳檔案用。 */ form?: FormData };

async function send<T>(method: string, path: string, { body, signal, form }: Options = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const trackId = path.match(/^\/api\/(?:tracks|transcripts|qa)\/([^/?]+)/)?.[1];
  const grant = trackId && grantFor(decodeURIComponent(trackId));
  if (grant) headers['X-Echo-Grant'] = grant;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(path, { method, headers, signal, credentials: 'same-origin', body: form ?? (body === undefined ? undefined : JSON.stringify(body)) });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new RequestError(0, navigator.onLine ? '連線中斷，請再試一次' : '目前沒有網路', 'OFFLINE');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const { error, code } = (data || {}) as Partial<ApiError>;
    throw new RequestError(response.status, error || '系統暫時忙碌，請稍後再試', code);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, options?: Options) => send<T>('GET', path, options),
  post: <T = unknown>(path: string, body: unknown = {}, options?: Options) => send<T>('POST', path, { ...options, body: options?.form ? undefined : body }),
  put: <T = unknown>(path: string, body: unknown = {}, options?: Options) => send<T>('PUT', path, { ...options, body: options?.form ? undefined : body }),
  delete: <T = unknown>(path: string, body?: unknown) => send<T>('DELETE', path, { body })
};

/** 組網址用：url`/api/tracks/${id}/comments`，變數會自動編碼。 */
export const url = (parts: TemplateStringsArray, ...values: (string | number)[]) =>
  parts.reduce((path, part, i) => path + part + (i < values.length ? encodeURIComponent(values[i]) : ''), '');
