// 由繁星捕手的設定頁開始的 Google 登入：雲端硬碟，以及第二個以上的 YouTube 頻道。可以用任何一個 Google 帳號。
// 不匯入任何 Worker 模組，方便直接以 node --test 測試。
export const SITE = 'https://sync.starry.phd';
/** 沿用 YouTube 已經在 Google 登記過的回呼網址，使用者不必再到 Google Cloud 新增一個。 */
export const CALLBACK = '/api/auth/youtube/callback';
const SETTINGS = 'https://download.starry.phd/settings';

/** 繁星捕手自己開始的登入，如果平台只登記了這裡的網址，就原封不動轉過去；它自己會核對 state。 */
export function forwardToCatcher(url: URL, platform: 'google' | 'gjw') {
  return (url.searchParams.get('state') || '').startsWith('catcher.') ? `https://download.starry.phd/auth/${platform}${url.search}` : '';
}

export type LoginKind = 'gdrive' | 'youtube-channel';
export const SCOPES: Record<LoginKind, string[]> = {
  // drive.file：看得到的只有這個程式建立的檔案，碰不到使用者原有的資料。
  gdrive: ['https://www.googleapis.com/auth/drive.file'],
  'youtube-channel': ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/youtube.force-ssl'],
};

/** 登入完成後回到繁星捕手的設定頁，由網頁說明結果。 */
export const settingsUrl = (kind: LoginKind, result: string) => `${SETTINGS}?${new URLSearchParams({ [kind === 'gdrive' ? 'drive' : 'youtube']: result })}#platforms`;

/** 不帶 include_granted_scopes：每一份授權只有自己需要的權限，帳號也可以不同。 */
export function loginUrl(clientId: string, state: string, kind: LoginKind) {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId, redirect_uri: SITE + CALLBACK, response_type: 'code', scope: SCOPES[kind].join(' '), access_type: 'offline', prompt: 'select_account consent', state,
  })}`;
}

/** 使用者可以在 Google 的畫面上取消勾選某些權限。 */
export const granted = (scope: unknown, kind: LoginKind) => SCOPES[kind].every((item) => String(scope || '').split(' ').includes(item));
