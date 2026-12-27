/**
 * 各平台的帳號連線：YouTube、乾淨世界、Odysee、Google 雲端硬碟與 TikHub 金鑰。授權加密保存在 vault.js。
 * 其他模組用 env.YOUTUBE 與 env.PLATFORMS 呼叫，呼叫端要先確認操作者是擁有者，也不可以把權杖交給瀏覽器。
 */
import * as gjw from './gjw.js';
import {clientId, DriveDisabled, driveAccount, enableUrl, exchange, googleAccess, granted, startLogin} from './google.js';
import {odyseeCall} from './platforms.js';
import {currentMember} from './session.js';
import {RemoteError} from './tus.js';
import {finishLogin, forget, keepHandle, read, rename, save, youtubeRows} from './vault.js';
import {channelLabel} from './youtube.js';
import * as api from './youtube-api.js';

const MAIN = 'youtube';
const providerOf = channel => channel ? `${MAIN}:${channel}` : MAIN;
const EXPIRED = {ok: false, status: 401, error: 'YouTube 授權已失效，請重新授權'};

/** channel 是頻道編號，省略就是主要頻道；主要頻道中斷以後，是另外加入的第一個。每個頻道可以屬於不同的 Google 帳號。 */
export class YouTube {
  constructor(env) { this.env = env; }

  async #open(channel) {
    const rows = await youtubeRows(this.env), row = channel ? rows.find(({provider}) => provider === providerOf(channel)) : rows[0];
    return {access: await googleAccess(this.env, row?.provider || providerOf(channel)), id: row.accountId, name: row.accountName};
  }

  /** 授權失效時回傳 null，並留下原因。 */
  #tryOpen(channel) {
    return this.#open(channel).catch(error => { console.error('YouTube authorization unavailable', error); return null; });
  }

  /**
   * 實際換一次權杖，不只看有沒有存過，避免授權已失效還顯示「已連接」。
   * 播放清單讀取失敗時回傳空清單，仍然可以上傳；complete 說明清單是不是真的讀到了。
   */
  async status({channel} = {}) {
    const account = await this.#tryOpen(channel);
    if (!account) return {connected: false, channelName: '', playlists: [], complete: false};
    const playlists = await api.listPlaylists(account.access).catch(error => { console.error('YouTube playlists unavailable', error); return null; });
    return {connected: true, channelName: account.name, playlists: playlists || [], complete: Boolean(playlists)};
  }

  /** 主要頻道排第一，編號是空字串。名稱與帳號代碼（handle）向 YouTube 問最新的（每個頻道 1 單位額度），擁有者在 YouTube 改名後，打開頁面就會跟著換。 */
  async channels() {
    return Promise.all((await youtubeRows(this.env)).map(async ({provider, accountId, accountName, handle}) => {
      const access = await googleAccess(this.env, provider).catch(() => ''), now = access && await this.#nameNow(provider, access, accountId, {name: accountName, handle});
      return {id: provider === MAIN ? '' : accountId, name: accountName, handle, ...now, connected: Boolean(access)};
    }));
  }

  /** 問不到（例如額度用完）就沿用原本的，不算連線失敗。 */
  async #nameNow(provider, access, id, before) {
    const channel = await api.myChannel(access).catch(error => { console.error('YouTube channel name unavailable', error); return null; });
    if (channel?.id !== id) return before;
    const name = String(channel.snippet?.title || before.name), handle = String(channel.snippet?.customUrl || ''), label = title => channelLabel(provider === MAIN ? '' : id, title);
    if (name !== before.name) await rename(this.env, provider, name, label(before.name), label(name));
    if (handle !== before.handle) await keepHandle(this.env, id, handle);
    return {name, handle};
  }

  /** 登入網址，10 分鐘內有效。選到已經連接的頻道就是重新連接。 */
  login() { return startLogin(this.env, 'youtube'); }
  removeChannel({id}) { return forget(this.env, providerOf(id)).then(removed => removed || id); }

  async createPlaylist({title, privacy, channel}) { return api.insertPlaylist((await this.#open(channel)).access, title, privacy); }
  async renamePlaylist({id, title, channel}) { return api.renamePlaylist((await this.#open(channel)).access, id, title); }
  async setThumbnail({videoId, image, mimeType, channel}) { return api.setThumbnail((await this.#open(channel)).access, videoId, image, mimeType); }

  /** once 為 true 時先查影片是不是已經在清單裡，避免重複加入。 */
  async addToPlaylist({playlistId, videoId, first, once, channel}) {
    const {access} = await this.#open(channel);
    const found = once && await api.inPlaylist(access, playlistId, videoId);
    return found === true ? {ok: true} : found || api.insertPlaylistItem(access, playlistId, videoId, first);
  }

  async removeFromPlaylist({playlistId, videoId, channel}) { return api.removePlaylistItem((await this.#open(channel)).access, playlistId, videoId); }

  async setPrivacy({videos, channel}) {
    const account = await this.#tryOpen(channel);
    return account ? api.changePrivacy(account.access, videos) : {changed: {}, refused: {}, stopped: EXPIRED};
  }

  /** 換掉已經上傳的影片的標題、說明、標籤與封面。 */
  async rewrite({id, channel, ...video}) {
    const account = await this.#tryOpen(channel);
    return account ? api.rewriteVideo(account.access, id, video) : EXPIRED;
  }

  /** 永久刪除影片。 */
  async deleteVideo({id, channel}) {
    const account = await this.#tryOpen(channel);
    return account ? api.deleteVideo(account.access, id) : EXPIRED;
  }

  async listUploads({pageToken, channel} = {}) {
    const {access, id} = await this.#open(channel);
    return api.listUploads(access, id, pageToken);
  }

  async createSession({channel, ...video}) {
    const account = await this.#tryOpen(channel);
    if (!account) return EXPIRED;
    const started = await api.startUpload(account.access, video);
    return started.ok ? {...started, accessToken: account.access} : started;
  }
}

/** Odysee 帳號的頻道。 */
async function odyseeChannelsOf(token) {
  const {items = []} = await odyseeCall(token, 'channel_list', {page: 1, page_size: 50, resolve: true});
  return items.map(item => ({id: String(item.claim_id), name: String(item.value?.title || item.name)}));
}

export class Platforms {
  constructor(env) { this.env = env; }

  /** 實際向各平台確認一次，避免授權已失效還顯示「已連接」。 */
  async status() {
    let playlists = true;
    const [world, odysee, gdrive] = await Promise.all([
      this.#check('gjw', async ({id}) => { playlists = await gjw.canUsePlaylists(await gjw.gjwAccess(this.env), id); return true; }),
      this.#check('odysee', async ({access}) => (await odyseeChannelsOf(access)).length > 0),
      this.driveStatus(),
    ]);
    return {gjw: {...world, playlists}, odysee, gdrive};
  }

  async #check(provider, works) {
    const row = await read(this.env, provider);
    if (!row) return {connected: false, name: '', channel: ''};
    const connected = await works(row).catch(error => { console.error(`${provider} authorization unavailable`, error); return false; });
    return {connected, name: row.name, channel: row.id};
  }

  // ---------- 乾淨世界 ----------

  async gjwApp() {
    const {id, approved} = await gjw.appStatus(this.env);
    return {id, approved};
  }

  async saveGjwApp({id, secret}) {
    await save(this.env, 'gjw-app', {access: secret, id});
    return this.gjwApp();
  }

  gjwLogin() { return gjw.startGjwLogin(this.env); }
  gjwToken() { return gjw.uploadToken(this.env); }
  finishGjw({tusUrl}) { return gjw.confirmUpload(this.env, tusUrl); }

  async createGjw(video) {
    const made = await gjw.createVideo(this.env, video).catch(error => {
      console.error('Gan Jing World create failed', error);
      return {ok: false, status: 502, error: String(error?.message || '')};
    });
    if (made.ok) return made;
    if (/not active/i.test(made.error)) return {...made, error: '乾淨世界的應用程式還沒通過審核或已被停用，請到乾淨世界開發者平台查看'};
    if (/bad token|unauthorized|not connected|no refresh token|Gan Jing World token/i.test(made.error)) return {...made, error: '乾淨世界授權已過期，請到設定頁重新連接'};
    return {...made, error: made.error || '乾淨世界暫時無法使用'};
  }

  /** record 是 createGjw 回傳的完整資料。 */
  async setGjwPrivacy({id, record, privacy}) {
    try {
      return await gjw.updatePrivacy(this.env, id, record, privacy);
    } catch (error) {
      console.error('Gan Jing World privacy not changed', error);
      return {ok: false, status: 401, error: '乾淨世界授權已失效，請重新連接'};
    }
  }

  /** record 是建立時的完整資料，沒有保存就是 null。成功時回傳新的 record，要存起來。 */
  async rewriteGjw({id, record, ...video}) {
    try {
      return await gjw.rewriteVideo(this.env, id, record, video);
    } catch (error) {
      console.error('Gan Jing World video not rewritten', error);
      return /not connected|bad token|unauthorized|no refresh token|Gan Jing World token/i.test(error?.message) ? {ok: false, status: 401, error: '乾淨世界授權已失效，請重新連接'} : {ok: false, status: 502, error: String(error?.message || '')};
    }
  }

  async addGjwPlaylist({contentId, playlist}) {
    try {
      const {id} = await read(this.env, 'gjw') || {};
      await gjw.addToPlaylist(await gjw.gjwAccess(this.env), id, contentId, playlist);
      return {ok: true};
    } catch (error) {
      console.error('Gan Jing World playlist failed', error);
      return {ok: false, missingScope: error instanceof gjw.MissingScope};
    }
  }

  // ---------- Odysee ----------

  /** 還能用的 LBC，不含押在影片上的；沒有連接是 null。 */
  async odyseeFunds() {
    const account = await read(this.env, 'odysee');
    return account ? Number((await odyseeCall(account.access, 'wallet_balance', {})).available) : null;
  }

  /** token 是使用者在 Odysee 登入後的 auth_token；能讀到頻道才儲存。 */
  async connectOdysee({token}) {
    try {
      const channels = await odyseeChannelsOf(token);
      if (!channels.length) return {ok: false, error: '這個 Odysee 帳號還沒有頻道，請先到 Odysee 建立一個頻道'};
      const current = await read(this.env, 'odysee'), channel = channels.find(({id}) => id === current?.id) || channels[0];
      await save(this.env, 'odysee', {access: token, ...channel});
      return {ok: true, channel, channels};
    } catch (error) {
      if (/authentication required|could not authenticate/i.test(error?.detail)) return {ok: false, error: '這組 auth_token 沒有登入 Odysee。請確認已在瀏覽器登入 odysee.com，再重新複製一次'};
      console.error('Odysee connection failed', error);
      return {ok: false, error: `Odysee 暫時無法連接${error instanceof RemoteError ? `（${error.status}）` : ''}，請稍後再試`};
    }
  }

  /** channel 是一鍵上傳使用的頻道；微信自動同步可以另外指定。 */
  async odyseeChannels() {
    const row = await read(this.env, 'odysee');
    return row ? {channel: row.id, channels: await odyseeChannelsOf(row.access)} : {channel: '', channels: []};
  }

  async chooseOdyseeChannel({id}) {
    const row = await read(this.env, 'odysee'), channel = row && (await odyseeChannelsOf(row.access)).find(item => item.id === id);
    if (channel) await save(this.env, 'odysee', {access: row.access, ...channel});
    return Boolean(channel);
  }

  async odyseeTarget() {
    const row = await read(this.env, 'odysee');
    return row && {token: row.access, channelId: row.id};
  }

  async disconnectOdysee() { await forget(this.env, 'odysee'); }

  // ---------- Google 雲端硬碟 ----------

  /** free、total 是剩餘與全部空間（bytes），沒有上限時是 null。problem 是 'api' 時，要先到 enable 啟用 Google Drive API。 */
  async driveStatus() {
    let account = {free: null, total: null}, problem = '';
    const state = await this.#check('gdrive', async () => {
      try {
        account = await driveAccount(await this.driveToken());
        return true;
      } catch (error) {
        if (error instanceof DriveDisabled) problem = 'api';
        throw error;
      }
    });
    return {...state, ...account, problem, enable: enableUrl(await clientId(this.env))};
  }

  driveLogin() { return startLogin(this.env, 'gdrive'); }
  driveToken() { return googleAccess(this.env, 'gdrive'); }
  async disconnectDrive() { await forget(this.env, 'gdrive'); }

  // ---------- TikHub（讀取視頻號帳號的影片與合集） ----------

  async saveTikhub({key}) { await save(this.env, 'tikhub', {access: key, name: `…${key.slice(-4)}`}); }
  async tikhubKey() { return (await read(this.env, 'tikhub'))?.access || ''; }
  async removeTikhub() { await forget(this.env, 'tikhub'); }
}

// ---------- 登入回來 ----------

/** 回傳給設定頁看的結果，說明見 web/js/settings.js 的 RETURNED。 */
async function connectGoogle(env, kind, code, redirect) {
  const token = await exchange(env, code, redirect);
  if (!granted(token.scope, kind)) return 'denied';
  if (!token.refresh) return 'failed';
  if (kind === 'gdrive') {
    // 還沒啟用 Google Drive API 時讀不到帳號，授權仍然有效：先存起來，設定頁會說明怎麼啟用。
    const account = await driveAccount(token.access).catch(error => { console.error('Google Drive account unavailable', error); return null; });
    const before = await read(env, 'gdrive');
    await save(env, 'gdrive', {...token, name: account?.name});
    return before ? 'ok' : 'new';
  }
  const channel = await api.myChannel(token.access);
  if (!channel) return 'none';
  const rows = await youtubeRows(env), main = rows.find(({provider}) => provider === MAIN), again = main?.accountId === channel.id;
  await save(env, again || !rows.length ? MAIN : providerOf(channel.id), {...token, id: channel.id, name: channel.snippet?.title});
  return again ? 'main' : rows.length ? channel.id : 'first';
}

const NAMES = {gdrive: 'drive', youtube: 'youtube', gjw: 'gjw'};

/** 平台登入後回到這裡（/auth/google、/auth/gjw）。只有擁有者本人、10 分鐘內開始的登入才算數，而且只能用一次。 */
export async function connectCallback(request, env, platform) {
  const url = new URL(request.url), code = url.searchParams.get('code') || '';
  const back = (name, result) => new Response(null, {status: 302, headers: {
    Location: `${url.origin}/settings?${new URLSearchParams({[name]: result})}#platforms`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  }});
  let name = platform === 'gjw' ? 'gjw' : 'drive';
  try {
    const member = await currentMember(request, env);
    const login = member?.isOwner && await finishLogin(env, url.searchParams.get('state') || '');
    if (!login || (platform === 'gjw') !== (login.kind === 'gjw')) return back(name, 'late');
    name = NAMES[login.kind];
    if (!code) return back(name, 'denied');
    if (platform === 'google') return back(name, await connectGoogle(env, login.kind, code, login.redirect));
    await gjw.finishGjwLogin(env, code, login);
    return back(name, 'ok');
  } catch (error) {
    console.error('platform login failed', error);
    return back(name, 'failed');
  }
}
