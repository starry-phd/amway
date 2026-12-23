import {Container} from '@cloudflare/containers';
import {backendToken} from './container.js';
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

export default {
  fetch: handle,
  // 視頻號帳號自動同步，見 sync.js。
  scheduled: (_event, env, ctx) => tick(env, ctx),
};
