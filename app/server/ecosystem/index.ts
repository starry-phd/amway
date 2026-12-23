import type { Env } from '../core/env';
import { HttpError, json } from '../core/http';
import { errorResponse } from '../core/api';
import { loginPage } from './login-page';
import { meteorBalance, meteorHit } from './meteor';
import { mirrorInternal, mirrorSession } from './mirror';
import { currentMember, enterApp, issueTicket, signIn, signOut, type CentralMember } from './session';

/**
 * 其他繁星 App 共用的登入服務，掛在 id.starry.phd 的部分路徑上（由 Cloudflare 路由指定）。
 * 這些網址和回傳格式是和別的專案的約定，改之前要先看 docs/architecture.md 的「和其他繁星 App 的約定」。
 */
const MAIN = 'https://starry.phd';
export const APPS: Record<string, { origin?: string; label: string }> = {
  starryphd: { label: '繁星入口' },
  echostars: { origin: 'https://echo.starry.phd', label: '繁星回聲' },
  gostarry: { origin: 'https://go.starry.phd', label: '繁星任意門' },
  downloadstarry: { origin: 'https://download.starry.phd', label: '繁星捕手' },
  boxstarry: { origin: 'https://eye.starry.phd', label: '繁星視界' },
  'starry-sync': { origin: 'https://sync.starry.phd', label: '繁星共振' },
  'starry-ai': { origin: 'https://ai.starry.phd', label: '繁星副官' },
  'gratitude-starry': { origin: 'https://gratitude.starry.phd', label: '繁星感恩日記' },
  'starry-mirror': { label: '繁星心鏡' },
  quotes: { label: '繁星語錄' }
};
const LOGIN_PATHS: Record<string, string> = { 'starry-eye': 'boxstarry', gratitude: 'gratitude-starry' };
const ORIGINS = new Set([MAIN, 'https://id.starry.phd', 'https://mirror.starry.phd', 'https://quotes.starry.phd', ...Object.values(APPS).flatMap(app => app.origin || [])]);

const publicUser = ({ id, email, name, avatar, rank }: CentralMember) => ({ id, email, name, avatar, rank });

async function respond(request: Request, env: Env, url: URL, headers: Headers): Promise<unknown> {
  const { method } = request;
  const path = url.pathname.replace(/\/+$/, '');
  const [, area, name, action] = path.split('/').slice(1);
  const member = async () => {
    const found = await currentMember(request, env);
    if (!found) throw new HttpError(401, '請先登入繁星通行證', 'LOGIN_REQUIRED');
    return found;
  };
  const input = async () => (await request.json().catch(() => ({}))) as Record<string, any>;

  if (method === 'GET') {
    if (path === '/starry-main-login') return loginPage({ id: 'starryphd', ...APPS.starryphd }, { choose: true, opener: MAIN });
    if (path.startsWith('/auth/')) {
      const alias = path.slice(6);
      const id = LOGIN_PATHS[alias] || alias;
      if (APPS[id]?.origin) return loginPage({ id, label: APPS[id].label }, { choose: url.searchParams.get('choose') === '1' });
    }
    if (path === '/api/session' || path === '/api/ecosystem/session') {
      const found = await currentMember(request, env);
      return found ? { authenticated: true, user: publicUser(found) } : { authenticated: false };
    }
    if (path === '/api/starry-game/battery') { const { id } = await member(); return { authenticated: true, userId: id, ...await meteorBalance(env, id) }; }
    if (path === '/api/apps/starry-mirror/session') return mirrorSession(env, (await member()).id);
    if (path === '/api/apps/quotes/identity') {
      const found = await currentMember(request, env);
      return found ? { authenticated: true, name: found.name, rank: found.rank, approvedRank: found.rankApproved ? found.rank : '' } : { authenticated: false };
    }
  }
  if (method === 'POST') {
    if (path === '/api/google-sync') {
      const { credential, appId = 'starryphd' } = await input();
      if (!Object.hasOwn(APPS, appId)) throw new HttpError(403, '此應用尚未登記使用繁星通行證', 'APP_NOT_ALLOWED');
      const { user, sessionExpiresAt } = await signIn(env, String(credential || ''), appId, headers);
      return { success: true, user: publicUser(user!), appId, sessionExpiresAt };
    }
    if (path === '/api/logout') { await signOut(request, env, headers); return { success: true }; }
    if (area === 'apps' && action === 'ticket' && Object.hasOwn(APPS, name) && APPS[name].origin) {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin && origin !== APPS[name].origin) throw new HttpError(403, '來源網站不正確');
      const found = await member();
      await enterApp(env, found.id, name);
      const code = await issueTicket(env, found.id, name);
      return { authenticated: true, code, redirect: `${APPS[name].origin}/auth/callback?code=${code}`, user: publicUser(found) };
    }
    if (path === '/api/starry-game/battery') {
      if (request.headers.get('Origin') !== MAIN) throw new HttpError(403, '來源網站不正確');
      const { id } = await member();
      const { targetId, sizeLevel } = await input();
      const result = await meteorHit(env, id, String(targetId || ''), Number(sizeLevel));
      return { authenticated: true, success: true, ...result, ...await meteorBalance(env, id) };
    }
  }
  throw new HttpError(404, '找不到這個功能', 'NOT_FOUND');
}

export async function ecosystem(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.hostname === 'starry-id.internal') return mirrorInternal(request, env, url.pathname);
  const origin = request.headers.get('Origin') || '';
  const trusted = ORIGINS.has(origin);
  const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
  if (trusted) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
  if (origin && !trusted) return json({ error: '來源網站不正確' }, 403);
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    headers.set('Access-Control-Max-Age', '600');
    return new Response(null, { status: 204, headers });
  }
  const result = await respond(request, env, url, headers).catch(error => errorResponse(error, request));
  const response = result instanceof Response ? result : json(result);
  headers.forEach((value, key) => key === 'set-cookie' ? response.headers.append(key, value) : response.headers.set(key, value));
  return response;
}
