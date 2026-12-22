import { WorkerEntrypoint } from 'cloudflare:workers';
import { uploadGjwPoster } from '../src/upload/gjwPoster';
import { createGjwVideo, decrypt, finishGjwVideo, gjwAccess, gjwUploadToken, tokenRow, upsertToken, type Env } from './index';
import { channels, newToken, signedIn, signIn } from './odysee';

const YEAR = 365 * 86400;
const GJW_GENERAL = 'cat13';
type PlatformState = { connected: boolean; name: string };

/**
 * 乾淨世界、Facebook 粉專與 Odysee 的授權保管處。只給綁定了這個 entrypoint 的 Worker（繁星捕手）呼叫，
 * 沒有公開網址；呼叫端負責先確認操作者是管理員，也不得把權杖交給瀏覽器。
 */
export class PlatformUpload extends WorkerEntrypoint<Env> {
  /** 實際向各平台確認一次，避免授權已失效還顯示「已連接」。 */
  async status() {
    const check = async (provider: string, verify: (row: any) => Promise<boolean>): Promise<PlatformState> => {
      const row: any = await tokenRow(this.env, provider);
      if (!row) return { connected: false, name: '' };
      const connected = await verify(row).catch((error) => { console.error(`${provider} authorization unavailable`, error); return false; });
      return { connected, name: String(row.channel_name || '') };
    };
    const [gjw, facebook, odysee] = await Promise.all([
      check('gjw', async () => Boolean(await gjwAccess(this.env))),
      check('facebook', async (row) => {
        const token = await decrypt(this.env, row.access_token_enc);
        const response = await fetch(`https://graph.facebook.com/${this.graphVersion()}/${row.channel_id}?fields=id`, { headers: { Authorization: `Bearer ${token}` } });
        return response.ok;
      }),
      check('odysee', async (row) => signedIn(await decrypt(this.env, row.access_token_enc))),
    ]);
    return { gjw, facebook, odysee };
  }

  private graphVersion() { return String((this.env as any).META_GRAPH_VERSION || 'v26.0'); }

  // ---------- 乾淨世界 ----------

  async createGjw(video: { title: string; description: string; privacy: string; cover?: { image: ArrayBuffer; mimeType: string } | null }) {
    try {
      const poster = video.cover
        ? await uploadGjwPoster(new Blob([video.cover.image], { type: video.cover.mimeType }), await gjwUploadToken(this.env))
        : {};
      return await createGjwVideo(this.env, { title: video.title, description: video.description, privacy: video.privacy, gjwCategory: GJW_GENERAL, ...poster });
    } catch (error) {
      console.error('Gan Jing World create failed', error);
      const reason = error instanceof Error ? error.message : '';
      if (/not active/i.test(reason)) return { ok: false as const, status: 502, error: '乾淨世界的應用程式還沒通過審核或已被停用，請到乾淨世界開發者平台查看' };
      if (/bad token|unauthorized|重新授權/i.test(reason)) return { ok: false as const, status: 502, error: '乾淨世界授權已過期，請到設定頁重新連接' };
      return { ok: false as const, status: 502, error: reason || '乾淨世界暫時無法使用' };
    }
  }

  async gjwToken() { return gjwUploadToken(this.env); }

  async finishGjw({ tusUrl }: { tusUrl: string }) { return finishGjwVideo(this.env, tusUrl); }

  // ---------- Facebook 粉絲專頁 ----------

  async facebookTarget() {
    const row: any = await tokenRow(this.env, 'facebook');
    if (!row?.channel_id) return null;
    return { pageId: String(row.channel_id), token: await decrypt(this.env, row.access_token_enc), version: this.graphVersion() };
  }

  // ---------- Odysee ----------

  /** 密碼只用來換一次權杖，不會儲存。帳號若只用 Google 登入、沒有密碼，可以改給 auth_token。 */
  async connectOdysee({ email = '', password = '', token = '' }: { email?: string; password?: string; token?: string }) {
    try {
      if (!token) {
        const pending: any = await tokenRow(this.env, 'odysee_pending');
        token = pending?.account_email === email ? await decrypt(this.env, pending.access_token_enc) : await newToken();
        // 點過確認信之後，同一個權杖就已經是登入狀態。
        if (!(await signedIn(token))) {
          const result = await signIn(token, email, password);
          if (result === 'verify') {
            await upsertToken(this.env, 'odysee_pending', { access_token: token, expires_in: 86400 }, { email });
            return { ok: false as const, verify: true, error: 'Odysee 寄了一封確認信給你，點信裡的連結後，回來再按一次「連接」' };
          }
          if (result !== 'ok') return { ok: false as const, error: result };
        }
      } else if (!(await signedIn(token))) return { ok: false as const, error: '這組 auth_token 沒有登入 Odysee，請重新複製' };

      const list = await channels(token);
      if (!list.length) return { ok: false as const, error: '這個 Odysee 帳號還沒有頻道，請先到 Odysee 建立一個頻道' };
      const current: any = await tokenRow(this.env, 'odysee');
      const channel = list.find((item) => item.id === current?.channel_id) || list[0];
      await this.saveOdysee(token, email, channel);
      await this.env.DB.prepare('DELETE FROM platform_tokens WHERE provider=?').bind('odysee_pending').run();
      return { ok: true as const, channel, channels: list };
    } catch (error) {
      console.error('Odysee connection failed', error);
      return { ok: false as const, error: 'Odysee 暫時無法連接，請稍後再試' };
    }
  }

  async chooseOdyseeChannel({ id }: { id: string }) {
    const row: any = await tokenRow(this.env, 'odysee');
    if (!row) return false;
    const token = await decrypt(this.env, row.access_token_enc);
    const channel = (await channels(token)).find((item) => item.id === id);
    if (channel) await this.saveOdysee(token, row.account_email || '', channel);
    return Boolean(channel);
  }

  private saveOdysee(token: string, email: string, channel: { id: string; name: string }) {
    return upsertToken(this.env, 'odysee', { access_token: token, expires_in: YEAR }, { email, name: channel.name, channelId: channel.id, channelName: channel.name });
  }

  async disconnectOdysee() {
    await this.env.DB.prepare("DELETE FROM platform_tokens WHERE provider IN ('odysee','odysee_pending')").run();
  }

  async odyseeTarget() {
    const row: any = await tokenRow(this.env, 'odysee');
    return row ? { token: await decrypt(this.env, row.access_token_enc), channelId: String(row.channel_id || '') } : null;
  }
}
