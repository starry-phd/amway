/** 用量保全：每 5 分鐘看一次整個 Cloudflare 帳號的用量，異常就通知，並暫停繁星捕手。 */
import {WorkerEntrypoint} from 'cloudflare:workers';
import {check, overview, resume, saveKey, setCycleDay} from './guard.js';

/** 給繁星捕手設定頁用的內部入口，沒有公開網址；身分由繁星捕手檢查。 */
export class Settings extends WorkerEntrypoint {
  overview() { return overview(this.env); }
  async saveKey(key) { return saveKey(this.env, String(key)); }
  async resume() { await resume(this.env); }
  async setCycleDay(day) { await setCycleDay(this.env, Math.min(31, Math.max(1, Math.floor(Number(day)) || 1))); }
}

export default {
  scheduled: (_event, env) => check(env),
};
