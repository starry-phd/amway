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
  return { state, disk, offer: () => events.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })), done: () => events.dispatchEvent(new Event('appinstalled')) };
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

test('移除過 App：瀏覽器又說可以安裝，就重新問', async () => {
  const { state, offer } = await visit({ agent: ANDROID, touch: 5, disk: new Map([['echo_app_installed', '1']]) });
  assert.equal(state.canSuggestInstall(), false);
  offer();
  assert.equal(state.canSuggestInstall(), true);
});
