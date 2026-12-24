import {Container} from '@cloudflare/containers';
import {WorkerEntrypoint} from 'cloudflare:workers';
import {backendToken} from './container.js';
import {alertOwner, mayRun} from './guard.js';
import {moveIn, withConnections} from './move.js';
import {handle} from './router.js';
import {tick} from './sync.js';

export class VideoDownloader extends Container {
  defaultPort = 8080;
  sleepAfter = '2m';
  enableInternet = true;

  async fetch(request) {
    this.envVars = {
      CLOUD_BACKEND_TOKEN: await backendToken(this.env),
      YUANBAO_COOKIE: this.env.YUANBAO_COOKIE || '',
    };
    return super.fetch(request);
  }
}

/** 用量保全的內部入口（沒有公開網址）：代送手機通知，回傳送到幾台裝置。 */
export class Alerts extends WorkerEntrypoint {
  alert(message) { return alertOwner(this.env, message); }
}

export default {
  fetch: (request, env, ctx) => handle(request, withConnections(env), ctx),
  // 視頻號帳號自動同步，見 sync.js。用量保全喊停時整輪跳過，見 guard.js。
  scheduled: async (_event, env, ctx) => {
    if (!await mayRun(env)) return;
    await moveIn(env);
    await tick(withConnections(env), ctx);
  },
};
