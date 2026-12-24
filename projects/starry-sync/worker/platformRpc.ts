import { WorkerEntrypoint } from 'cloudflare:workers';
import { uploadGjwPoster } from '../src/upload/gjwPoster';
import { addToPlaylist, canUsePlaylists, MissingScope, type Playlist } from './gjwPlaylist';
import { DriveDisabled, driveAccount, enableUrl } from './googleDrive';
import { approved, authorizeUrl } from './gjwLogin';
import { SITE } from './googleLogin';
import { createGjwVideo, decrypt, driveAccess, finishGjwVideo, gjwAccess, gjwApp, gjwUploadToken, startGoogleLogin, tokenRow, updateGjwPrivacy, upsertToken, type Env } from './index';
import { channels, NotSignedIn } from './odysee';

const YEAR = 365 * 86400;
const GJW_GENERAL = 'cat13';
type PlatformState = { connected: boolean; name: string; channel: string };

/**
 * 乾淨世界、Odysee 與 Google 雲端硬碟的授權保管處。只給綁定了這個 entrypoint 的 Worker（繁星捕手）呼叫，
 * 沒有公開網址；呼叫端負責先確認操作者是管理員，也不得把權杖交給瀏覽器。
 */
export class PlatformUpload extends WorkerEntrypoint<Env> {
  /** 實際向各平台確認一次，避免授權已失效還顯示「已連接」。 */
  async status() {
    let playlists = true;
    const [gjw, odysee, gdrive] = await Promise.all([
      this.check('gjw', async (row) => {
        playlists = await canUsePlaylists(await gjwAccess(this.env), String(row.channel_id || ''));
        return true;
      }),
      this.check('odysee', async (row) => (await channels(await decrypt(this.env, row.access_token_enc))).length > 0),
      this.driveStatus(),
    ]);
    return { gjw: { ...gjw, playlists }, odysee, gdrive };
  }

  private async check(provider: string, verify: (row: any) => Promise<boolean>): Promise<PlatformState> {
    const row: any = await tokenRow(this.env, provider);
    if (!row) return { connected: false, name: '', channel: '' };
    const connected = await verify(row).catch((error) => { console.error(`${provider} authorization unavailable`, error); return false; });
    return { connected, name: String(row.channel_name || ''), channel: String(row.channel_id || '') };
  }

  /**
   * 繁星捕手改成自己保管授權時，把現有的連線整份交過去（projects/starry-download/worker/move.js）。
   * 只走 Cloudflare 內部呼叫；確認搬完以後，這個方法會和 entrypoint 一起移除。
   */
  async handover() {
    const app = await gjwApp(this.env);
    const { results } = await this.env.DB.prepare("SELECT * FROM platform_tokens WHERE provider IN ('youtube','gdrive','gjw','odysee','tikhub') OR provider LIKE 'youtube:%'").all<any>();
    return {
      google: { id: this.env.GOOGLE_CLIENT_ID, secret: this.env.GOOGLE_CLIENT_SECRET },
      app: { id: app.id, secret: app.secret },
      rows: await Promise.all(results.map(async (row) => ({
        provider: String(row.provider), id: String(row.channel_id || ''), name: String(row.channel_name || row.account_name || ''),
        access: await decrypt(this.env, row.access_token_enc), refresh: await decrypt(this.env, row.refresh_token_enc),
      }))),
    };
  }

  // ---------- 乾淨世界 ----------

  /** approved 是 false 時，乾淨世界還不讓任何帳號用這個應用程式登入；null 是暫時問不到。 */
  async gjwApp() {
    const { id } = await gjwApp(this.env);
    // 只是問問看，不會真的登入，所以用固定的 challenge（RFC 7636 附錄 B 的範例值）。
    return { id, approved: await approved(authorizeUrl(id, SITE, 'check', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')) };
  }

  async saveGjwApp({ id, secret }: { id: string; secret: string }) {
    await upsertToken(this.env, 'gjw-app', { access_token: secret, expires_in: YEAR }, { channelId: id });
    return this.gjwApp();
  }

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

  /** record 是 createGjw 回傳的完整資料。 */
  async setGjwPrivacy({ id, record, privacy }: { id: string; record: Record<string, unknown>; privacy: string }) {
    try {
      return await updateGjwPrivacy(this.env, id, record, privacy);
    } catch (error) {
      console.error('Gan Jing World privacy not changed', error);
      return { ok: false as const, status: 401, error: '乾淨世界授權已失效，請重新連接' };
    }
  }

  async finishGjw({ tusUrl }: { tusUrl: string }) { return finishGjwVideo(this.env, tusUrl); }

  async addGjwPlaylist({ contentId, playlist }: { contentId: string; playlist: Playlist }) {
    try {
      const row: any = await tokenRow(this.env, 'gjw');
      await addToPlaylist(await gjwAccess(this.env), String(row?.channel_id || ''), contentId, playlist);
      return { ok: true as const };
    } catch (error) {
      console.error('Gan Jing World playlist failed', error);
      return { ok: false as const, missingScope: error instanceof MissingScope };
    }
  }

  // ---------- Odysee ----------

  /** token 是使用者在 Odysee 登入後的 auth_token；能讀到頻道才儲存。 */
  async connectOdysee({ token }: { token: string }) {
    try {
      const list = await channels(token);
      if (!list.length) return { ok: false as const, error: '這個 Odysee 帳號還沒有頻道，請先到 Odysee 建立一個頻道' };
      const current: any = await tokenRow(this.env, 'odysee');
      const channel = list.find((item) => item.id === current?.channel_id) || list[0];
      await this.saveOdysee(token, channel);
      return { ok: true as const, channel, channels: list };
    } catch (error) {
      if (error instanceof NotSignedIn) return { ok: false as const, error: '這組 auth_token 沒有登入 Odysee。請確認已在瀏覽器登入 odysee.com，再重新複製一次' };
      console.error('Odysee connection failed', error);
      return { ok: false as const, error: `Odysee 暫時無法連接（${(error instanceof Error ? error.message : String(error)).slice(0, 120)}）` };
    }
  }

  /** channel 是一鍵上傳使用的頻道；微信自動同步可以另外指定。 */
  async odyseeChannels() {
    const row: any = await tokenRow(this.env, 'odysee');
    if (!row) return { channel: '', channels: [] };
    return { channel: String(row.channel_id || ''), channels: await channels(await decrypt(this.env, row.access_token_enc)) };
  }

  async chooseOdyseeChannel({ id }: { id: string }) {
    const row: any = await tokenRow(this.env, 'odysee');
    if (!row) return false;
    const token = await decrypt(this.env, row.access_token_enc);
    const channel = (await channels(token)).find((item) => item.id === id);
    if (channel) await this.saveOdysee(token, channel);
    return Boolean(channel);
  }

  private saveOdysee(token: string, channel: { id: string; name: string }) {
    return upsertToken(this.env, 'odysee', { access_token: token, expires_in: YEAR }, { name: channel.name, channelId: channel.id, channelName: channel.name });
  }

  async disconnectOdysee() {
    await this.env.DB.prepare("DELETE FROM platform_tokens WHERE provider='odysee'").run();
  }

  async odyseeTarget() {
    const row: any = await tokenRow(this.env, 'odysee');
    return row ? { token: await decrypt(this.env, row.access_token_enc), channelId: String(row.channel_id || '') } : null;
  }

  // ---------- Google 雲端硬碟 ----------

  /** free、total 是剩餘與全部空間（bytes），沒有上限時是 null。problem 是 'api' 時，要先到 enable 啟用 Google Drive API。 */
  async driveStatus() {
    let account: { name?: string; free: number | null; total: number | null } = { free: null, total: null };
    let problem = '';
    const state = await this.check('gdrive', async () => {
      try {
        account = await driveAccount(await driveAccess(this.env));
        return true;
      } catch (error) {
        if (error instanceof DriveDisabled) problem = 'api';
        throw error;
      }
    });
    return { ...state, ...account, problem, enable: enableUrl(this.env.GOOGLE_CLIENT_ID) };
  }

  /** 讓擁有者選 Google 帳號的登入網址，10 分鐘內有效。呼叫端要先確認是擁有者本人。 */
  async driveLogin() { return startGoogleLogin(this.env, 'gdrive'); }

  async driveToken() { return driveAccess(this.env); }

  /** 只忘記這份授權。不向 Google 撤銷：撤銷會連同一個帳號的 YouTube 授權一起失效。 */
  async disconnectDrive() {
    await this.env.DB.prepare("DELETE FROM platform_tokens WHERE provider='gdrive'").run();
  }

  // ---------- TikHub（讀取視頻號帳號的影片與合集） ----------

  async saveTikhub({ key }: { key: string }) {
    await upsertToken(this.env, 'tikhub', { access_token: key, expires_in: YEAR }, { name: `…${key.slice(-4)}` });
  }

  async tikhubKey() {
    const row: any = await tokenRow(this.env, 'tikhub');
    return row ? decrypt(this.env, row.access_token_enc) : '';
  }

  async removeTikhub() {
    await this.env.DB.prepare("DELETE FROM platform_tokens WHERE provider='tikhub'").run();
  }
}
