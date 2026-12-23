import { createApi, errorResponse } from './core/api';
import type { Background, Env } from './core/env';
import { runJobs } from './jobs';
import { legacyPicture, serveMedia } from './core/media';
import { migrate } from './db/migrate';
import { modules } from './modules';
import { googleReturn } from './modules/session';
import { gate, page, secure } from './pages';

const api = createApi(modules);

async function handle(request: Request, env: Env, background: Background): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith('/media/')) { await migrate(env); return serveMedia(request, env); }
  if (path.startsWith('/api/r2/file/')) return legacyPicture(url);
  if (path.startsWith('/api/')) { await migrate(env); return api.fetch(request, env, background as any); }
  if (path === '/' && request.method === 'POST') { await migrate(env); return googleReturn(request, env); }
  return gate(request, url) || page(request, env, url);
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
