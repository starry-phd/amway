import { WorkerEntrypoint } from 'cloudflare:workers';
import { startGoogleLogin, youtubeAccess, youtubeProvider, youtubeRow, YOUTUBE_CHANNELS, type Env } from './index';
import { changePrivacy, inPlaylist, insertPlaylist, insertPlaylistItem, listPlaylists, listUploads, setThumbnail, startUploadSession, type Playlist, type PrivacyResult } from './youtubeSession';

/**
 * 只給同一個 Cloudflare 帳號內、綁定了這個 entrypoint 的 Worker 呼叫（繁星捕手 amway-download）。
 * 這個 entrypoint 沒有公開網址；呼叫端負責先確認操作者是管理員。
 * channel 是頻道編號，省略就是主要頻道（中斷以後是另外加入的第一個）；另外加入的頻道可以屬於不同的 Google 帳號。
 */
export class YouTubeUpload extends WorkerEntrypoint<Env> {
  /**
   * 實際換一次權杖，不只看資料庫有沒有舊紀錄，避免授權已失效還顯示「已連接」。
   * 播放清單讀取失敗時回傳空清單，仍然可以上傳；complete 說明清單是不是真的讀到了。
   */
  async status({ channel }: { channel?: string } = {}) {
    let accessToken: string;
    try {
      accessToken = await youtubeAccess(this.env, channel);
    } catch (error) {
      console.error('YouTube authorization unavailable', error);
      return { connected: false, channelName: '', playlists: [] as Playlist[], complete: false };
    }
    const [row, playlists] = await Promise.all([
      youtubeRow(this.env, channel),
      listPlaylists(accessToken).catch((error) => {
        console.error('YouTube playlists unavailable', error);
        return null;
      }),
    ]);
    return { connected: true, channelName: String(row?.channel_name || ''), playlists: playlists || [], complete: Boolean(playlists) };
  }

  /** 可以上傳的頻道，主要頻道排第一，編號是空字串。 */
  async channels() {
    const { results } = await this.env.DB.prepare(YOUTUBE_CHANNELS).all<any>();
    return Promise.all(results.map(async (row) => {
      const id = row.provider === 'youtube' ? '' : String(row.channel_id);
      const connected = await youtubeAccess(this.env, id).then(() => true, () => false);
      return { id, name: String(row.channel_name || ''), connected };
    }));
  }

  /** 加入另一個頻道的登入網址，10 分鐘內有效。呼叫端要先確認是擁有者本人。 */
  async login() { return startGoogleLogin(this.env, 'youtube-channel'); }

  /**
   * 只忘記這份授權，頻道和影片都不受影響。id 是空字串代表主要頻道。回傳那個頻道在 YouTube 的編號。
   * 不向 Google 撤銷：同一個帳號的雲端硬碟用的是同一份同意，會一起失效。
   */
  async removeChannel({ id }: { id: string }) {
    const row = await this.env.DB.prepare('DELETE FROM platform_tokens WHERE provider=? RETURNING channel_id').bind(youtubeProvider(id)).first<any>();
    return String(row?.channel_id || id);
  }

  async createPlaylist({ title, privacy, channel }: { title: string; privacy: string; channel?: string }) {
    return insertPlaylist(await youtubeAccess(this.env, channel), title, privacy);
  }

  async setThumbnail({ videoId, image, mimeType, channel }: { videoId: string; image: ArrayBuffer; mimeType: string; channel?: string }) {
    return setThumbnail(await youtubeAccess(this.env, channel), videoId, image, mimeType);
  }

  /** once 為 true 時先查影片是不是已經在清單裡，避免重複加入。 */
  async addToPlaylist({ playlistId, videoId, first, once, channel }: { playlistId: string; videoId: string; first?: boolean; once?: boolean; channel?: string }) {
    const accessToken = await youtubeAccess(this.env, channel);
    if (once && await inPlaylist(accessToken, playlistId, videoId)) return { ok: true as const };
    return insertPlaylistItem(accessToken, playlistId, videoId, first);
  }

  /** 改影片的瀏覽權限；結果見 changePrivacy。 */
  async setPrivacy({ videos, channel }: { videos: { id: string; privacy: string }[]; channel?: string }): Promise<PrivacyResult> {
    let accessToken: string;
    try {
      accessToken = await youtubeAccess(this.env, channel);
    } catch (error) {
      console.error('YouTube authorization unavailable', error);
      return { changed: {}, refused: {}, stopped: { status: 401, error: 'YouTube 授權已失效，請重新授權' } };
    }
    return changePrivacy(accessToken, videos);
  }

  async listUploads({ pageToken, channel }: { pageToken?: string; channel?: string } = {}) {
    const [accessToken, row] = await Promise.all([youtubeAccess(this.env, channel), youtubeRow(this.env, channel)]);
    return listUploads(accessToken, String((row as any)?.channel_id || ''), pageToken);
  }

  async createSession({ channel, ...video }: { channel?: string; title: string; description: string; tags?: string[]; privacy: string; publishAt?: string; recordingDate?: string; fileSize: number; mimeType: string }) {
    let accessToken: string;
    try {
      accessToken = await youtubeAccess(this.env, channel);
    } catch (error) {
      console.error('YouTube authorization unavailable', error);
      return { ok: false as const, status: 401, error: 'YouTube 授權已失效，請重新授權' };
    }
    const session = await startUploadSession(accessToken, { ...video, notifySubscribers: false });
    return session.ok ? { ...session, accessToken } : session;
  }
}
