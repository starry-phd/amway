import {Container} from '@cloudflare/containers';
import {backendToken} from './container.js';
import {handle} from './router.js';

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

export default {fetch: handle};
