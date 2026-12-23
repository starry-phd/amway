import type { Env } from './core/env';
import { ID_HOST } from './core/env';
import { gatePage } from './gate/page';
import { inAppBrowser, isPageVisit, withoutExternalFlag } from './gate/inApp';

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' https://id.starry.phd https://accounts.google.com https://cloudflareinsights.com",
  "frame-src https://accounts.google.com",
  "worker-src 'self'", "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'"
].join('; ');

export function secure(response: Response): Response {
  const headers = new Headers(response.headers);
  if ((headers.get('Content-Type') || '').includes('text/html') && !headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', CSP);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (!headers.has('Cross-Origin-Opener-Policy')) headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (!headers.has('Permissions-Policy')) headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** 內建瀏覽器的引導頁；不需要就回 null。 */
export function gate(request: Request, url: URL): Response | null {
  if (url.hostname === ID_HOST || !isPageVisit(request, url.pathname)) return null;
  const clean = withoutExternalFlag(request.url);
  const inApp = inAppBrowser(request.headers.get('User-Agent'), request.headers.get('Cookie'));
  if (inApp) return gatePage(inApp);
  return clean ? new Response(null, { status: 302, headers: { Location: clean, 'Cache-Control': 'no-store', Vary: 'User-Agent' } }) : null;
}

/** 網頁與靜態檔。不存在的檔案回 404，不再回首頁內容（否則壞掉的圖片、程式檔會被當成正常檔案快取）。 */
export async function page(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  const response = await env.ASSETS.fetch(request);
  const isFile = /\.[a-z0-9]{2,12}$/i.test(url.pathname);
  if (isFile && (response.headers.get('Content-Type') || '').includes('text/html') && !url.pathname.endsWith('.html')) {
    return new Response('找不到檔案', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!url.pathname.startsWith('/assets/')) return response;
  const cached = new Response(response.body, response);
  cached.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  return cached;
}
