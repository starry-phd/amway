import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { inAppBrowser, isPageVisit, withoutExternalFlag } from '../app/server/gate/inApp';
import worker from '../app/server/index';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP4A; wv) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const env: any = { ASSETS: { fetch: async () => new Response('APP', { headers: { 'Content-Type': 'text/html' } }) } };
const page = (url: string, ua: string) => worker.fetch(new Request(url, { headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml' } }), env, { waitUntil() {} });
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

test('內建瀏覽器不管從哪個網址點開，看到的都是同一個「走進繁星」', async () => {
  const same = (html: string) => html.replace(/nonce="\w+"/g, '');
  for (const ua of [`${IPHONE} Safari Line/15.8.0`, `${ANDROID} Line/15.8.0`, `${IPHONE} Instagram 350.0`, `${ANDROID} [FB_IAB/FB4A;FBAV/500.0]`, `${IPHONE} MicroMessenger/8.0.50`]) {
    const home = same(await (await page('https://echo.starry.phd/', ua)).text());
    assert.match(home, /走進繁星/);
    for (const path of ['/share/LIN-MU-DE-001', '/share/LIN-MU-DE-S001?123456', '/share/LIN-MU-DE-001?fbclid=abc', '/track/abc', '/speaker/%E6%9E%97%E6%B2%90%E5%BE%B7', '/upline/ABC123', '/rankings', '/settings', '/?track=abc', '/%E6%B2%92%E6%9C%89%E9%80%99%E9%A0%81']) {
      const response = await page('https://echo.starry.phd' + path, ua);
      assert.equal(response.status, 200, path); assert.equal(same(await response.text()), home, `${path} ${ua}`);
    }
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

/** 用假的瀏覽器執行真正的 public/gate.js，時間由測試一格一格往前推。frame：每一格幾毫秒（舊手機比較久）。 */
function openGate(app: string, ios = false, { search = '', still = false, frame = 16, broken = false } = {}) {
  let now = 0, id = 0, click = () => {};
  const timers = new Map<number, { at: number; run: () => void }>(), went: { at: number; url: string }[] = [], classes = new Set<string>(), on: Record<string, () => void> = {}, copies: number[] = [];
  let frames: ((time: number) => void)[] = [];
  const pen: any = new Proxy({}, { get: (_all, name) => /Gradient$/.test(String(name)) ? () => ({ addColorStop() {} }) : () => { if (broken && now > 100) throw new Error('畫不出來'); }, set: () => true });
  const canvas = () => ({ getContext: () => pen });
  const document: any = {
    hidden: false, body: { dataset: { app, ios: ios ? '1' : '0' }, classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) } },
    querySelector: (tag: string) => tag === 'canvas' ? canvas() : { addEventListener: (_type: string, run: () => void) => { click = run; } },
    createElement: canvas, addEventListener: (type: string, run: () => void) => { on[type] = run; }
  };
  const base = 'https://echo.starry.phd/' + search;
  runInNewContext(readFileSync(new URL('../public/gate.js', import.meta.url), 'utf8'), {
    document, innerWidth: 400, innerHeight: 800, devicePixelRatio: 2, Image: class {}, addEventListener() {}, matchMedia: () => ({ matches: still }),
    location: { host: 'echo.starry.phd', pathname: '/', search, get href() { return base; }, set href(url: string) { went.push({ at: now, url }); } },
    navigator: { clipboard: { writeText: async () => { copies.push(now); } } },
    setTimeout: (run: () => void, wait = 0) => { timers.set(++id, { at: now + wait, run }); return id; }, clearTimeout: (key: number) => timers.delete(key),
    requestAnimationFrame: (run: (time: number) => void) => { frames.push(run); }
  });
  const wait = async (ms: number) => {
    for (const end = now + ms; now < end;) {
      now += frame;
      for (const [key, timer] of [...timers]) if (timer.at <= now) { timers.delete(key); timer.run(); }
      const due = frames; frames = [];
      for (const run of due) try { run(now); } catch (error) { if (!broken) throw error; }
      await null;
    }
  };
  return { went, classes, copies, wait, press: () => click(), hide: (hidden: boolean) => { document.hidden = hidden; on.visibilitychange(); }, now: () => now };
}

test('走進繁星：動畫完整播完才跳到外部瀏覽器，舊手機也一樣', async () => {
  for (const [app, ios, target] of [['LINE', true, /openExternalBrowser=1$/], ['LINE', false, /openExternalBrowser=1$/], ['Facebook', false, /^intent:/], ['Instagram', true, /^x-safari-https:/]] as const) for (const frame of [16, 120]) {
    const page = openGate(app, ios, { frame }), t = `${app} ${ios} 每格 ${frame}`;
    await page.wait(500); page.press(); const from = page.now();
    await page.wait(1200); page.press(); // 等不及又按一次，不可以重來，也不可以提早跳
    await page.wait(1200);
    assert.equal(page.went.length, 0, t + '：還沒播完就跳了');
    await page.wait(1200);
    assert.equal(page.went.length, 1, t); assert.match(page.went[0].url, target, t);
    const took = page.went[0].at - from;
    assert.ok(took >= 2600 && took < 3100, `${t}：${took} 毫秒`); // 超過 5 秒瀏覽器會擋
  }
});

test('走進繁星：跳出去再回來會恢復原狀；沒跳成功的，再按就馬上跳', async () => {
  const good = openGate('LINE');
  good.press(); await good.wait(2700); assert.ok(good.classes.has('going')); good.hide(true); await good.wait(3000); good.hide(false);
  assert.ok(!good.classes.has('going')); good.press(); await good.wait(1000);
  assert.equal(good.went.length, 1, '跳成功過，下次還是播完整段');
  const bad = openGate('Instagram', true);
  bad.press(); await bad.wait(6000);
  assert.deepEqual(bad.copies, [0], '網址要在按下的當下複製，iPhone 才准'); assert.ok(bad.classes.has('copied'));
  bad.press(); assert.equal(bad.went.length, 2);
  const again = openGate('LINE', true, { search: '?openExternalBrowser=1' });
  again.press(); assert.equal(again.went.length, 1, '帶著標記還留在這一頁，表示上次沒跳成功');
});

test('走進繁星：微信只提示右上角；減少動態效果的人不用等；動畫壞掉也跳得出去', async () => {
  const wechat = openGate('微信', true);
  wechat.press(); await wechat.wait(2000); assert.ok(!wechat.classes.has('corner')); await wechat.wait(1500);
  assert.ok(wechat.classes.has('corner') && !wechat.classes.has('going')); assert.equal(wechat.went.length, 0); assert.equal(wechat.copies.length, 0);
  const still = openGate('LINE', false, { still: true });
  still.press(); assert.equal(still.went.length, 1);
  const broken = openGate('Facebook', false, { broken: true });
  await broken.wait(200); broken.press(); await broken.wait(4500); assert.equal(broken.went.length, 1);
});
