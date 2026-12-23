import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const ORIGIN = 'https://echo.test';
const html = (body: string, headers = {}) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
const js = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/javascript' } });
const APP = (version: string) => `<div id="app"></div><script src="/assets/index-${version}.js"></script>`;

/** 在假的瀏覽器環境裡跑 public/sw.js；site 是「現在網站上有什麼」。 */
function browser(site: Record<string, () => Response>, existing: string[] = [], files = new Map<string, unknown>()) {
  const stores = new Map<string, Map<string, Response>>(existing.map(name => [name, new Map()]));
  const key = (request: any) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname;
  const open = async (name: string) => {
    const store = stores.get(name) || stores.set(name, new Map()).get(name)!;
    return {
      match: async (request: any) => store.get(key(request))?.clone(),
      put: async (request: any, response: Response) => { store.set(key(request), response); },
      delete: async (request: any) => store.delete(key(request)),
      keys: async () => [...store.keys()].map(path => ({ url: ORIGIN + path }))
    };
  };
  const settle = (result: unknown) => { const request = { result, onsuccess: () => undefined }; setTimeout(() => request.onsuccess()); return request; };
  const state = { online: true, requests: [] as string[], reloaded: [] as string[] };
  const handlers = new Map<string, (event: any) => void>();
  const fetch = async (request: any) => {
    if (!state.online) throw new TypeError('offline');
    state.requests.push(key(request));
    const response = site[key(request)]?.() || new Response('找不到', { status: 404 });
    Object.defineProperty(response, 'type', { value: 'basic' });
    const clone = response.clone.bind(response);
    response.clone = () => Object.defineProperty(clone(), 'type', { value: 'basic' });
    return response;
  };
  // 重新整理要等新版啟用完才會有結果，所以啟用時不能等它
  const windows = [{ url: `${ORIGIN}/`, navigate: (url: string) => { state.reloaded.push(url); return new Promise(() => undefined); } }];
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
    self: { location: new URL(ORIGIN), addEventListener: (name: string, run: any) => handlers.set(name, run), skipWaiting: async () => undefined, clients: { claim: async () => undefined, matchAll: async () => windows } },
    caches: { open, keys: async () => [...stores.keys()], delete: async (name: string) => stores.delete(name) }, fetch, URL, Response, Set, Promise, crypto, Uint8Array, DataView,
    indexedDB: { open: () => settle({ close: () => undefined, transaction: () => ({ objectStore: () => ({ get: (at: unknown) => settle(files.get(JSON.stringify(at))) }) }) }) }
  });
  const dispatch = async (name: string, extra = {}) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    handlers.get(name)!({ waitUntil: (task: Promise<unknown>) => waits.push(task), respondWith: (task: Promise<Response>) => { answer = task; }, ...extra });
    const response = await answer?.catch((error: Error) => error);
    await Promise.all(waits);
    return response;
  };
  return {
    state, stores,
    install: async () => { await dispatch('install'); await dispatch('activate'); },
    /** 播放器或別人來要存在裝置裡的錄音。 */
    audio: (range: string, destination = 'audio') => dispatch('fetch', { request: { url: `${ORIGIN}/offline/a%2Fb`, method: 'GET', mode: 'cors', destination, headers: new Headers({ Range: range }) } }) as Promise<Response>,
    /** 回應內容；null 代表 SW 不處理，交給瀏覽器。 */
    get: async (path: string, mode = 'cors', method = 'GET') => {
      const response = await dispatch('fetch', { request: { url: ORIGIN + path, method, mode } });
      return response === undefined ? null : response instanceof Response ? response.text() : 'failed';
    }
  };
}
const site = () => ({
  '/': () => html(APP('v1')), '/assets/index-v1.js': () => js('import("./History-aaa.js");const deps=["assets/Home-bbb.css"]'), '/assets/History-aaa.js': () => js('history'),
  '/assets/Home-bbb.css': () => new Response('css', { headers: { 'Content-Type': 'text/css' } }), '/boot.js': () => js('boot')
} as Record<string, () => Response>);

test('安裝時存好外殼與每一頁的程式檔；斷線時任何網址都打得開', async () => {
  const app = browser(site());
  await app.install();
  assert.deepEqual([...app.stores.get('echo-assets')!.keys()].sort(), ['/assets/History-aaa.js', '/assets/Home-bbb.css', '/assets/index-v1.js']);
  app.state.online = false;
  assert.equal(await app.get('/me/history', 'navigate'), APP('v1'));
  assert.equal(await app.get('/assets/History-aaa.js'), 'history');
});

test('有網路時一定拿新版網頁，並換掉存下來的外殼', async () => {
  const content = site();
  const app = browser(content);
  await app.install();
  content['/'] = () => html(APP('v2'));
  content['/assets/index-v2.js'] = () => js('two');
  assert.equal(await app.get('/', 'navigate'), APP('v2'));
  app.state.online = false;
  assert.equal(await app.get('/track/x', 'navigate'), APP('v2'));
  assert.equal(await app.get('/assets/index-v2.js'), 'two');
});

test('引導頁、分享頁不當成外殼；程式檔網址回來的是網頁就不存', async () => {
  const content = site();
  const app = browser(content);
  await app.install();
  content['/'] = () => html('<main>用瀏覽器開啟</main>', { Vary: 'User-Agent', 'Cache-Control': 'no-store' });
  content['/share/a'] = () => html(`${APP('v1')}<title>分享</title>`);
  content['/assets/gone-ccc.js'] = () => html('<div id="app">');
  assert.match(await app.get('/', 'navigate') as string, /用瀏覽器開啟/);
  await app.get('/share/a', 'navigate');
  await app.get('/assets/gone-ccc.js');
  assert.equal(app.stores.get('echo-assets')!.has('/assets/gone-ccc.js'), false);
  app.state.online = false;
  assert.equal(await app.get('/share/a', 'navigate'), APP('v1'));
  assert.equal(await app.get('/assets/gone-ccc.js'), 'failed');
});

test('錄音與其他 API 不經過 SW；清單與身分只在斷線時用上次的，登出就清掉', async () => {
  const content = site();
  let count = 0;
  content['/api/tracks'] = () => new Response(`list-${++count}`);
  const app = browser(content);
  await app.install();
  for (const path of ['/media/audio/open/abc', '/api/notifications', '/api/tracks/open']) assert.equal(await app.get(path), null, path);
  assert.equal(await app.get('/api/tracks/open/play', 'cors', 'POST'), null);
  assert.equal(await app.get('/api/tracks'), 'list-1');
  assert.equal(await app.get('/api/tracks'), 'list-2');
  app.state.online = false;
  assert.equal(await app.get('/api/tracks'), 'list-2');
  assert.equal(await app.get('/api/session', 'cors', 'DELETE'), null);
  assert.equal(await app.get('/api/tracks'), 'failed');
});

test('從舊版升級：清掉舊快取並把還開著的舊畫面換成新版；平常更新不打擾', async () => {
  const upgrade = browser(site(), ['echostars-shell-v190', 'echostars-audio-v3', 'echo-audio']);
  await upgrade.install();
  assert.deepEqual([...upgrade.stores.keys()].sort(), ['echo-assets', 'echo-shell']);
  assert.deepEqual(upgrade.state.reloaded, [`${ORIGIN}/`]);
  const usual = browser(site(), ['echo-shell']);
  await usual.install();
  assert.deepEqual(usual.state.reloaded, []);
  const broken = browser({}, ['echostars-shell-v1']);
  await broken.install();
  assert.equal(broken.stores.has('echostars-shell-v1'), false, '外殼沒存成功也要換掉舊版');
});

test('存在裝置裡的錄音是加密的；只解開播放器要的那一段，其他人拿不到', async () => {
  const PART = 4 * 1024 * 1024, size = PART + 1000;
  const whole = Uint8Array.from({ length: size }, (_, i) => i % 251);
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const salt = crypto.getRandomValues(new Uint8Array(8));
  const files = new Map<string, unknown>([['"key"', key], ['["file","a/b"]', { size, type: 'audio/mp4', salt }]]);
  for (const part of [0, 1]) {
    const iv = new Uint8Array([...salt, 0, 0, 0, part]);
    files.set(`["part","a/b",${part}]`, await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, whole.slice(part * PART, (part + 1) * PART)));
  }
  const app = browser(site(), [], files);
  const ask = async (range: string) => { const response = await app.audio(range); return [response.status, response.headers.get('Content-Range'), Buffer.from(await response.arrayBuffer())] as const; };
  const expect = async (range: string, start: number, end: number) => {
    const [status, sent, bytes] = await ask(range);
    assert.deepEqual([status, sent], [206, `bytes ${start}-${end}/${size}`], range);
    assert.ok(bytes.equals(Buffer.from(whole.slice(start, end + 1))), range);
  };
  await expect('bytes=0-', 0, PART - 1);
  await expect('bytes=0-1', 0, 1);
  await expect(`bytes=${PART - 5}-${PART + 5}`, PART - 5, PART - 1);
  await expect(`bytes=${PART + 3}-`, PART + 3, size - 1);
  await expect('bytes=-10', size - 10, size - 1);
  assert.equal((await ask(`bytes=${size}-`))[0], 416);
  for (const other of ['document', '', 'iframe']) assert.equal((await app.audio('bytes=0-', other)).status, 403);
  files.delete('["file","a/b"]');
  assert.equal((await app.audio('bytes=0-')).status, 404);
});
