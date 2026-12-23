import { WorkerEntrypoint } from 'cloudflare:workers';
import { tokenRow, youtubeAccess, youtubeChannelName, type Env } from './index';
import { inPlaylist, insertPlaylist, insertPlaylistItem, listPlaylists, listUploads, setThumbnail, startUploadSession, type Playlist } from './youtubeSession';

/**
 * 只給同一個 Cloudflare 帳號內、綁定了這個 entrypoint 的 Worker 呼叫（繁星捕手 amway-download）。
 * 這個 entrypoint 沒有公開網址；呼叫端負責先確認操作者是管理員。
 */
export class YouTubeUpload extends WorkerEntrypoint<Env> {
  /**
   * 實際換一次權杖，不只看資料庫有沒有舊紀錄，避免授權已失效還顯示「已連接」。
   * 播放清單讀取失敗時回傳空清單，仍然可以上傳；complete 說明清單是不是真的讀到了。
   */
  async status() {
    let accessToken: string;
    try {
      accessToken = await youtubeAccess(this.env);
    } catch (error) {
      console.error('YouTube authorization unavailable', error);
      return { connected: false, channelName: '', playlists: [] as Playlist[], complete: false };
    }
    const [channelName, playlists] = await Promise.all([
      youtubeChannelName(this.env),
      listPlaylists(accessToken).catch((error) => {
        console.error('YouTube playlists unavailable', error);
        return null;
      }),
    ]);
    return { connected: true, channelName, playlists: playlists || [], complete: Boolean(playlists) };
  }

  async createPlaylist({ title, privacy }: { title: string; privacy: string }) {
    return insertPlaylist(await youtubeAccess(this.env), title, privacy);
  }

  async setThumbnail({ videoId, image, mimeType }: { videoId: string; image: ArrayBuffer; mimeType: string }) {
    return setThumbnail(await youtubeAccess(this.env), videoId, image, mimeType);
  }

  /** once 為 true 時先查影片是不是已經在清單裡，避免重複加入。 */
  async addToPlaylist({ playlistId, videoId, first, once }: { playlistId: string; videoId: string; first?: boolean; once?: boolean }) {
    const accessToken = await youtubeAccess(this.env);
    if (once && await inPlaylist(accessToken, playlistId, videoId)) return { ok: true as const };
    return insertPlaylistItem(accessToken, playlistId, videoId, first);
  }

  async listUploads({ pageToken }: { pageToken?: string } = {}) {
    const [accessToken, row] = await Promise.all([youtubeAccess(this.env), tokenRow(this.env, 'youtube')]);
    return listUploads(accessToken, String((row as any)?.channel_id || ''), pageToken);
  }

  async createSession(video: { title: string; description: string; tags?: string[]; privacy: string; publishAt?: string; recordingDate?: string; fileSize: number; mimeType: string }) {
    let accessToken: string;
    try {
      accessToken = await youtubeAccess(this.env);
    } catch (error) {
      console.error('YouTube authorization unavailable', error);
      return { ok: false as const, status: 401, error: 'YouTube 授權已失效，請到繁星共振重新授權' };
    }
    const session = await startUploadSession(accessToken, { ...video, notifySubscribers: false });
    return session.ok ? { ...session, accessToken } : session;
  }
}
