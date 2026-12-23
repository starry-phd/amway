/**
 * 判斷是不是 App 內建瀏覽器（LINE、Facebook、微信…點連結時在自己視窗裡開的網頁）。
 * 要新增 App 只改 APPS。抓分享預覽的程式（line-poker、facebookexternalhit、Twitterbot、
 * TelegramBot、WhatsApp/2.x）不是內建瀏覽器，不可以比對到，否則分享出去沒有縮圖。
 */
const APPS: { name: string; test: RegExp }[] = [
  { name: 'LINE', test: /\bLine\//i },
  { name: 'Instagram', test: /Instagram/i },
  { name: 'Messenger', test: /MessengerForiOS|MessengerLite|Orca-Android|FBAN\/Messenger/i },
  { name: 'Facebook', test: /FBAN|FBAV|FB_IAB|FBIOS/i },
  { name: '微信', test: /MicroMessenger/i },
  { name: 'TikTok', test: /musical_ly|TikTok|BytedanceWebview/i },
  { name: 'KakaoTalk', test: /KAKAOTALK/i },
  { name: 'Snapchat', test: /Snapchat/i },
  { name: 'Threads', test: /\bBarcelona\b/i }, // Threads 的開發代號
  { name: 'X', test: /\bTwitter(?!bot)/i },
  { name: 'WhatsApp', test: /\b(?:WAiOS|WA4A)\//i },
  { name: 'Telegram', test: /Telegram-(?:Android|iOS)\//i },
  { name: 'QQ', test: /\bQQ\/[\d.]+/i },
  { name: '微博', test: /Weibo/i },
  { name: 'LinkedIn', test: /LinkedInApp/i },
  { name: 'App', test: /Android.*; wv\)/i } // 其他 Android App 的內建網頁
];

/** Telegram 故意不報名字，靠它放在網頁裡的物件辨認：index.html 開頭的小程式會記下這個 Cookie 並重新整理一次。 */
const TELEGRAM_COOKIE = 'echo_inapp=tg';

export type InAppInfo = { app: string; ios: boolean };

export function inAppBrowser(userAgent: string | null, cookie: string | null = ''): InAppInfo | null {
  const ua = userAgent || '';
  const ios = /iPad|iPhone|iPod|Macintosh/.test(ua); // iPad 常自稱 Macintosh
  const hit = APPS.find(app => app.test.test(ua));
  if (hit) return { app: hit.name, ios };
  return (cookie || '').split(/;\s*/).includes(TELEGRAM_COOKIE) ? { app: 'Telegram', ios } : null;
}

const EXTERNAL_FLAG = /([?&])openExternalBrowser=1(&|$)/;

/** 從 LINE 帶出來的標記用完就拿掉；用字串處理，才不會改壞 `/share/名稱?密碼` 這種網址。 */
export function withoutExternalFlag(url: string): string | null {
  if (!EXTERNAL_FLAG.test(url)) return null;
  return url.replace(EXTERNAL_FLAG, (_all, before, after) => after === '&' ? before : '');
}

/** 只攔使用者打開的網頁，不攔 API、檔案與登入回程。 */
export function isPageVisit(request: Request, pathname: string): boolean {
  return request.method === 'GET' && !/^\/(?:api|auth|media|assets)\//.test(pathname) && !/\.[a-z0-9]{2,12}$/i.test(pathname) &&
    (request.headers.get('Accept') || 'text/html').includes('text/html');
}
