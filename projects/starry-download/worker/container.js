/** 把影音處理請求交給容器。所有工作都在同一個容器實例，進度與檔案才找得到。 */
import {HttpError, json, sha256} from './http.js';

const ROUTES = [
  ['GET', /^\/api\/health$/],
  ['POST', /^\/api\/(info|playlist|jobs)$/, true],
  ['GET', /^\/api\/jobs\/[a-f0-9]{32}(\/file)?$/],
  ['POST', /^\/api\/jobs\/[a-f0-9]{32}\/cancel$/],
];
const ATTEMPTS = 5;

export const backendToken = env => sha256(`backend:${env.AUTH_PASSWORD}`);

export function containerRoute(method, path) {
  const route = ROUTES.find(([allowed, pattern]) => allowed === method && pattern.test(path));
  return route && {limited: Boolean(route[2])};
}

/** 容器剛醒來時可能短暫連不上。這些請求重送都不會重複下載（相同工作會沿用），因此可以安全重試。 */
export async function callContainer(request, env) {
  if (!env.AUTH_PASSWORD || env.AUTH_PASSWORD.length < 20) throw new HttpError(503, '服務尚未完成安全設定');
  const headers = new Headers({'X-Backend-Token': await backendToken(env)});
  for (const name of ['Content-Type', 'Range', 'If-Range']) {
    if (request.headers.has(name)) headers.set(name, request.headers.get(name));
  }
  const body = request.method === 'POST' ? await request.text() : undefined;
  const container = env.DOWNLOADER.getByName('personal-downloader');
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const response = await container.fetch(new Request(request.url, {method: request.method, headers, body}));
      const ours = response.status < 500 || response.headers.get('Content-Type')?.includes('application/json');
      if (ours) {
        const result = new Response(response.body, response);
        result.headers.set('Cache-Control', 'private, no-store');
        result.headers.set('X-Content-Type-Options', 'nosniff');
        return result;
      }
      await response.body?.cancel();
    } catch (error) {
      console.error('container unreachable', attempt, error?.message);
    }
    if (attempt < ATTEMPTS) await new Promise(resolve => setTimeout(resolve, 300 * attempt));
  }
  return json({error: '下載服務正在啟動，請稍等幾秒再試一次', code: 'STARTING'}, 503);
}
