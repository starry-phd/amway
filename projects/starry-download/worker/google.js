/** Google 帳號：YouTube 頻道與雲端硬碟的登入、換發權杖。用戶端編號與密鑰和授權存在一起（provider 是 google-app）。 */
import {accessToken, NotConnected, randomToken, read, rememberLogin} from './vault.js';

export const SITE = 'https://download.starry.phd';
const YOUTUBE = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.force-ssl'];
export const SCOPES = {
  // drive.file：看得到的只有這個程式建立的檔案，碰不到使用者原有的資料。
  gdrive: ['https://www.googleapis.com/auth/drive.file'],
  youtube: YOUTUBE,
};

/** 使用者可以在 Google 的畫面上取消勾選某些權限。 */
export const granted = (scope, kind) => SCOPES[kind].every(item => String(scope || '').split(' ').includes(item));

/**
 * 登入後回來的網址要先在平台登記。第一個是自己的；第二個是以前登記的，由繁星共振把帶著 catcher. 記號的轉送過來，
 * 平台那邊還沒加上新網址時先用它，加了就自動改用自己的。
 */
export const CALLBACKS = {
  google: [`${SITE}/auth/google`, 'https://sync.starry.phd/api/auth/youtube/callback'],
  gjw: [`${SITE}/auth/gjw`, 'https://sync.starry.phd/api/auth/gjw/callback'],
};
export const newState = () => `catcher.${randomToken()}`;

const authorizeUrl = (clientId, redirect, kind, state) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPES[kind].join(' '), access_type: 'offline', prompt: 'select_account consent', state,
})}`;

/** Google 會把沒登記的網址直接轉到錯誤頁，所以先問一次再決定用哪個。問不到就用確定登記過的。 */
async function callbackFor(clientId, kind) {
  const [own, former] = CALLBACKS.google;
  try {
    const response = await fetch(authorizeUrl(clientId, own, kind, 'check'), {redirect: 'manual', signal: AbortSignal.timeout(5000)});
    await response.body?.cancel();
    const target = response.headers.get('Location') || '';
    return response.status < 400 && target && !target.includes('/oauth/error') ? own : former;
  } catch (error) {
    console.error('Google callback not checked', error);
    return former;
  }
}

const client = async env => {
  const app = await read(env, 'google-app');
  if (!app) throw new Error('google-app is not saved');
  return app;
};
export const clientId = async env => (await read(env, 'google-app'))?.id || '';

/** 每一份授權只有自己需要的權限，帳號也可以不同。呼叫端要先確認是擁有者本人。 */
export async function startLogin(env, kind) {
  const app = await client(env), state = newState(), redirect = await callbackFor(app.id, kind);
  await rememberLogin(env, state, kind, {redirect});
  return authorizeUrl(app.id, redirect, kind, state);
}

async function askToken(env, fields) {
  const app = await client(env);
  const response = await fetch('https://oauth2.googleapis.com/token', {method: 'POST', body: new URLSearchParams({client_id: app.id, client_secret: app.access, ...fields})});
  const data = await response.json().catch(() => ({}));
  if (response.ok) return {access: String(data.access_token), refresh: data.refresh_token || '', expiresIn: Number(data.expires_in) || 3600, scope: data.scope};
  const reason = `Google token ${response.status} ${data.error || ''} ${data.error_description || ''}`.trim();
  throw data.error === 'invalid_grant' ? new NotConnected(reason) : new Error(reason);
}

export const exchange = (env, code, redirect) => askToken(env, {code, redirect_uri: redirect, grant_type: 'authorization_code'});
export const googleAccess = (env, provider) => accessToken(env, provider, refresh => askToken(env, {refresh_token: refresh, grant_type: 'refresh_token'}));

/** 專案還沒啟用 Google Drive API。 */
export class DriveDisabled extends Error {}

/** 啟用 Google Drive API 的頁面。用戶端編號的開頭就是專案編號。 */
export const enableUrl = id => `https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${encodeURIComponent(String(id || '').split('-')[0])}`;

/** 帳號與剩餘空間；沒有容量上限的帳號，free 與 total 是 null。 */
export async function driveAccount(access) {
  const response = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(limit,usage)', {headers: {Authorization: `Bearer ${access}`}});
  const text = await response.text();
  if (/accessNotConfigured|SERVICE_DISABLED/.test(text)) throw new DriveDisabled('Google Drive API is not enabled');
  if (!response.ok) throw new Error(`Google Drive ${response.status} ${text.slice(0, 200)}`);
  const {user, storageQuota} = JSON.parse(text), total = storageQuota?.limit ? Number(storageQuota.limit) : null;
  return {name: String(user?.emailAddress || user?.displayName || ''), total, free: total === null ? null : Math.max(0, total - Number(storageQuota.usage || 0))};
}
