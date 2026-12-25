import assert from 'node:assert/strict';
import test from 'node:test';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143 Mobile Safari/537.36', MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/143 Safari/537.36';
let version = 0;
/** 每次都像重新打開網頁：換一台裝置、重新載入一次。 */
async function visit({ agent, touch = 0, standalone = false, disk = new Map<string, string>() }: { agent: string; touch?: number; standalone?: boolean; disk?: Map<string, string> }) {
  const events = new EventTarget();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: agent, maxTouchPoints: touch } });
  Object.assign(globalThis, {
    window: {}, matchMedia: () => ({ matches: standalone }), addEventListener: events.addEventListener.bind(events),
    localStorage: { getItem: (key: string) => disk.get(key) ?? null, setItem: (key: string, value: string) => { disk.set(key, value); }, removeItem: (key: string) => { disk.delete(key); } }
  });
  const state: typeof import('../app/web/install/state') = await import(`../app/web/install/state?${version += 1}`);
  state.watchInstall();
  return { state, disk, offer: (prompt = {}) => events.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), prompt)), done: () => events.dispatchEvent(new Event('appinstalled')) };
}

test('還沒安裝就要問：iPhone、iPad、Android 都問，已經用 App 打開就不問', async () => {
  assert.equal((await visit({ agent: IPHONE, touch: 5 })).state.canSuggestInstall(), true);
  assert.equal((await visit({ agent: MAC, touch: 5 })).state.canSuggestInstall(), true, 'iPad 自稱 Mac');
  assert.equal((await visit({ agent: ANDROID, touch: 5 })).state.canSuggestInstall(), true);
  assert.equal((await visit({ agent: IPHONE, touch: 5, standalone: true })).state.canSuggestInstall(), false);
});

test('電腦：瀏覽器支援安裝才問，不然按了也裝不了', async () => {
  const { state, offer } = await visit({ agent: MAC });
  assert.equal(state.canSuggestInstall(), false);
  offer();
  assert.equal(state.canSuggestInstall(), true);
  assert.equal(state.oneTap(), true);
});

test('裝好了，或 iPhone 上說已經裝好，之後都不再問', async () => {
  const android = await visit({ agent: ANDROID, touch: 5 });
  android.offer(); android.done();
  assert.equal(android.state.canSuggestInstall(), false);
  const iphone = await visit({ agent: IPHONE, touch: 5 });
  iphone.state.markInstalled();
  assert.equal((await visit({ agent: IPHONE, touch: 5, disk: iphone.disk })).state.canSuggestInstall(), false);
});

test('iPhone 上用 App 登入過的會員：帳號記一次，之後用網頁打開不再問', async () => {
  const app = await visit({ agent: IPHONE, touch: 5, standalone: true });
  assert.equal(app.state.recognise([]), 'iphone', '第一次用 App 打開要記到帳號上');
  assert.equal(app.state.recognise(['iphone']), null, '記過就不重複寫');
  const web = await visit({ agent: IPHONE, touch: 5 });
  assert.equal(web.state.recognise(['ipad']), null);
  assert.equal(web.state.canSuggestInstall(), true, '只在 iPad 裝過，iPhone 還是要問');
  assert.equal(web.state.recognise(['iphone']), null);
  assert.equal(web.state.canSuggestInstall(), false);
  assert.equal((await visit({ agent: MAC, touch: 5, standalone: true })).state.recognise([]), 'ipad');
  const android = await visit({ agent: ANDROID, touch: 5 });
  assert.equal(android.state.recognise(['iphone']), null);
  assert.equal(android.state.canSuggestInstall(), true, 'Android 沒裝，不能因為 iPhone 裝過就不問');
});

test('移除過 App：瀏覽器又說可以安裝，就重新問', async () => {
  const { state, offer } = await visit({ agent: ANDROID, touch: 5, disk: new Map([['echo_app_installed', '1']]) });
  assert.equal(state.canSuggestInstall(), false);
  offer();
  assert.equal(state.canSuggestInstall(), true);
});

test('按「安裝」：能一鍵安裝就裝，不能裝或裝不成，就在同一個視窗換成圖解', async () => {
  const { close, dialog, install } = await import('../app/web/install/dialog'), { watchInstall } = await import('../app/web/install/state');
  const press = async (phone: string, prompt?: object) => {
    const { offer } = await visit({ agent: phone, touch: 5 });
    watchInstall(); // 視窗用的是這一份，不是 visit 每次重新載入的那一份
    if (prompt) offer(prompt);
    dialog.set({ view: 'ask', must: true });
    await install();
    return dialog.get();
  };
  assert.deepEqual(await press(IPHONE), { view: 'steps', must: true });
  let asked = 0;
  for (const outcome of ['accepted', 'dismissed']) assert.deepEqual(await press(ANDROID, { prompt: async () => { asked += 1; }, userChoice: Promise.resolve({ outcome }) }), { view: null, must: false }, outcome);
  assert.equal(asked, 2);
  assert.equal((await press(ANDROID, { prompt: async () => { throw new Error('NotAllowedError'); } })).view, 'steps');
  close();
});
