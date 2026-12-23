/** 可以直接給使用者看的錯誤；其他例外一律記錄後回「系統忙碌」，不外洩內部訊息。 */
export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

export const notFound = (what: string) => new HttpError(404, `找不到${what}`, 'NOT_FOUND');
export const forbidden = (message = '沒有權限') => new HttpError(403, message, 'FORBIDDEN');

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

export function readCookie(request: Request, name: string): string {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

export function isUniqueError(error: unknown) { return /UNIQUE constraint/i.test(String((error as Error)?.message)); }

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function base64Url(bytes: ArrayBuffer | Uint8Array): string {
  let binary = '';
  for (const byte of new Uint8Array(bytes as ArrayBuffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const randomToken = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));
