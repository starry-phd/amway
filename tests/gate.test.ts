import test from 'node:test';
import assert from 'node:assert/strict';
import { inAppBrowser, isPageVisit, withoutExternalFlag } from '../app/server/gate/inApp.ts';
import { secureFetch } from '../worker/securityGate.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP4A; wv) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const page = (url: string, ua: string, cookie = '') => secureFetch(
  new Request(url, { headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml', Cookie: cookie } }), {} as any, {},
  async () => new Response('APP', { headers: { 'Content-Type': 'text/html' } }));

test('通訊軟體的內建瀏覽器看到引導頁，一般瀏覽器與預覽爬蟲不會', () => {
  const inside: [string, string][] = [
    [`${IPHONE} Safari Line/15.8.0`, 'LINE'], [`${IPHONE} Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]`, 'Facebook'],
    [`${IPHONE} Mobile/15E148 MicroMessenger/8.0.50`, '微信'], [`${IPHONE} Instagram 350.0`, 'Instagram'], [ANDROID, 'App']
  ];
  for (const [ua, app] of inside) assert.equal(inAppBrowser(ua)?.app, app, ua);
  assert.equal(inAppBrowser(`${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, 'a=1; echo_inapp=tg')?.app, 'Telegram');
  for (const ua of [`${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, ANDROID.replace('; wv', ''), 'facebookexternalhit/1.1;line-poker/1.0', 'Twitterbot/1.0', 'TelegramBot (like TwitterBot)', 'WhatsApp/2.23.20.0', '']) {
    assert.equal(inAppBrowser(ua), null, ua);
  }
});

test('引導頁只有網站名稱與一顆按鈕，且不攔 API 與檔案', async () => {
  const html = await (await page('https://echo.starry.phd/share/abc?123456', `${IPHONE} Line/15.8.0`)).text();
  assert.match(html, /<h1>繁星回聲<\/h1>/);
  assert.equal(html.match(/<button/g)?.length, 1);
  assert.doesNotMatch(html, /APP/);
  assert.equal(await (await page('https://echo.starry.phd/', `${IPHONE} Safari/604.1`)).text(), 'APP');
  for (const path of ['/api/tracks', '/gate.js', '/assets/a.js', '/auth/echostars']) {
    assert.equal(isPageVisit(new Request('https://echo.starry.phd' + path), path), false, path);
  }
});

test('從 LINE 帶出來的標記用完就拿掉，不影響分享密碼', async () => {
  assert.equal(withoutExternalFlag('https://x.y/share/a?123456&openExternalBrowser=1'), 'https://x.y/share/a?123456');
  assert.equal(withoutExternalFlag('https://x.y/?openExternalBrowser=1'), 'https://x.y/');
  assert.equal(withoutExternalFlag('https://x.y/?openExternalBrowser=1&b=2#c'), 'https://x.y/?b=2#c');
  assert.equal(withoutExternalFlag('https://x.y/?b=2'), null);
  const moved = await page('https://echo.starry.phd/share/a?123456&openExternalBrowser=1', `${IPHONE} Safari/604.1`);
  assert.equal(moved.status, 302);
  assert.equal(moved.headers.get('Location'), 'https://echo.starry.phd/share/a?123456');
});
