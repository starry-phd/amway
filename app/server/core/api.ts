import { Hono } from 'hono';
import type { z } from 'zod';
import type { Background, Env } from './env';
import { HttpError, forbidden, json } from './http';
import { loadViewer, type Viewer } from './viewer';
import { currentGuest, guestIdentity } from './guest';

/**
 * 每一條 API 都必須寫明「誰可以用」，沒寫就無法登記，所以不會有忘記檢查權限的路徑。
 * public 任何人／member 登入會員／transcriber 超級管理員指定可以改逐字稿的／uploader 有上傳權限／staff 審核員以上／owner 超級管理員
 */
export type RouteAccess = 'public' | 'member' | 'transcriber' | 'uploader' | 'staff' | 'owner';
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
type Schema = z.ZodType;
type Parsed<S> = S extends Schema ? z.infer<S> : undefined;

export type Context<V = Viewer | null, B = undefined, Q = undefined> = {
  env: Env;
  request: Request;
  url: URL;
  params: Record<string, string>;
  viewer: V;
  body: B;
  query: Q;
  background: Background;
  /** 按讚、評分這類「一人一次」動作的身分：會員用會員代碼，訪客用伺服器簽發的代碼。 */
  actor(): Promise<string>;
  /** 同上，但只讀取：還沒有身分的訪客回空字串，不會幫他建立。 */
  reader(): Promise<string>;
  /** 要一起送出的回應標頭（例如 Set-Cookie）。 */
  headers: Headers;
};

export type Route = { method: Method; path: string; access: RouteAccess; body?: Schema; query?: Schema; run(context: Context<any, any, any>): unknown };

type ViewerFor<A extends RouteAccess> = A extends 'public' ? Viewer | null : Viewer;

export function route<A extends RouteAccess, B extends Schema | undefined = undefined, Q extends Schema | undefined = undefined>(
  method: Method, path: string, access: A,
  options: { body?: B; query?: Q },
  run: (context: Context<ViewerFor<A>, Parsed<B>, Parsed<Q>>) => unknown
): Route {
  return { method, path, access, ...options, run };
}

export type Job = { name: string; /** 幾分鐘跑一次，必須是 5 的倍數。 */ everyMinutes: number; run(env: Env): Promise<unknown> };
export type Module = { name: string; routes?: Route[]; jobs?: Job[] };

function allowed(access: RouteAccess, viewer: Viewer | null): void {
  if (access === 'public') return;
  if (!viewer) throw new HttpError(401, '請先登入', 'LOGIN_REQUIRED');
  if (access === 'transcriber' && !viewer.canEditTranscripts) throw forbidden('逐字稿只開放給一起修改的夥伴');
  if (access === 'uploader' && !viewer.canUpload && viewer.role !== 'owner') throw forbidden('沒有上傳音檔的權限');
  if (access === 'staff' && viewer.role === 'member') throw forbidden('需要管理權限');
  if (access === 'owner' && viewer.role !== 'owner') throw forbidden('只有超級管理員可以操作');
}

/** 瀏覽器送出的寫入請求一定帶 Origin；別的網站冒用登入狀態時會在這裡被擋下。 */
function sameOrigin(request: Request, url: URL) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.get('Origin');
  if (origin ? origin !== url.origin : request.headers.get('Sec-Fetch-Site') === 'cross-site') throw forbidden('來源網站不正確');
}

function parse(schema: Schema | undefined, value: unknown) {
  if (!schema) return undefined;
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const custom = issue && /[\u4e00-\u9fff]/.test(issue.message) ? issue.message : '';
  throw new HttpError(400, custom || `資料格式不正確：${issue?.path.join('.') || '內容'}`, 'INVALID_INPUT');
}

const MAX_JSON = 2_000_000;
async function readJson(request: Request) {
  if (Number(request.headers.get('Content-Length') || 0) > MAX_JSON) throw new HttpError(413, '內容太長');
  const text = await request.text();
  if (text.length > MAX_JSON) throw new HttpError(413, '內容太長');
  try { return text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, '資料格式不正確', 'INVALID_INPUT'); }
}

export function errorResponse(error: unknown, request: Request): Response {
  if (error instanceof HttpError) return json({ error: error.message, code: error.code }, error.status);
  console.error('request failed', request.method, new URL(request.url).pathname, error);
  return json({ error: '系統暫時忙碌，請稍後再試', code: 'INTERNAL' }, 500);
}

export function createApi(modules: Module[]) {
  const app = new Hono<{ Bindings: Env }>();
  for (const { routes = [] } of modules) {
    for (const definition of routes) {
      app.on(definition.method, definition.path, async context => {
        const request = context.req.raw;
        try {
          const url = new URL(request.url);
          sameOrigin(request, url);
          const headers = new Headers();
          const viewer = await loadViewer(request, context.env, headers);
          allowed(definition.access, viewer);
          let actor: Promise<string> | undefined; // 新訪客只發一個代碼，叫幾次都一樣
          const result = await definition.run({
            env: context.env, request, url, viewer, headers,
            params: context.req.param() as Record<string, string>,
            query: parse(definition.query, Object.fromEntries(url.searchParams)),
            body: definition.body ? parse(definition.body, await readJson(request)) : undefined,
            background: context.executionCtx,
            actor: () => actor ??= viewer ? Promise.resolve(viewer.id) : guestIdentity(request, context.env, headers),
            reader: () => viewer ? Promise.resolve(viewer.id) : currentGuest(request, context.env)
          });
          const response = result instanceof Response ? result : json(result ?? { ok: true });
          if (![...headers].length) return response;
          const merged = new Response(response.body, response);
          headers.forEach((value, key) => key === 'set-cookie' ? merged.headers.append(key, value) : merged.headers.set(key, value));
          return merged;
        } catch (error) {
          return errorResponse(error, request);
        }
      });
    }
  }
  app.notFound(context => json({ error: '找不到這個功能', code: 'NOT_FOUND' }, 404));
  return app;
}
