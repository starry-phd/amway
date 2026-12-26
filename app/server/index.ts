import { createApi, errorResponse } from './core/api';
import { ID_HOST, type Background, type Env } from './core/env';
import { runJobs } from './jobs';
import { legacyPicture, serveMedia } from './core/media';
import { migrate } from './db/migrate';
import { modules } from './modules';
import { ecosystem } from './ecosystem';
import { googleReturn, ticketReturn } from './modules/session';
import { RETURN_PATH, hglobalReturn } from './modules/hglobal';
import { sharePage } from './modules/share';
import { gate, page, secure } from './pages';

const api = createApi(modules);

async function handle(request: Request, env: Env, background: Background): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (url.hostname === ID_HOST || url.hostname === 'starry-id.internal') { await migrate(env); return ecosystem(request, env, url); }
  if (path.startsWith('/media/')) { await migrate(env); return serveMedia(request, env); }
  if (path.startsWith('/api/r2/file/')) return legacyPicture(url);
  if (path.startsWith('/api/')) { await migrate(env); return api.fetch(request, env, background as any); }
  if (path === '/' && request.method === 'POST') { await migrate(env); return googleReturn(request, env); }
  if (path === '/auth/callback') { await migrate(env); return ticketReturn(env, url); }
  if (path === RETURN_PATH && request.method === 'GET') { await migrate(env); return hglobalReturn(request, env, url); }
  return gate(request, url) || await sharePage(request, env, url) || page(request, env, url);
}

export default {
  async fetch(request: Request, env: Env, background: Background): Promise<Response> {
    try {
      return secure(await handle(request, env, background));
    } catch (error) {
      return secure(errorResponse(error, request));
    }
  },
  async scheduled(controller: { scheduledTime: number }, env: Env, background: Background) {
    background.waitUntil(migrate(env).then(() => runJobs(env, modules, controller.scheduledTime)));
  }
};
