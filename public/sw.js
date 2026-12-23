/*
 * 斷線也能打開，程式檔只下載一次。
 * - 網頁一律先問網路，斷線才用存下來的，所以不會卡在舊版，這裡也不需要寫版本號。
 * - /assets/ 的檔名含內容雜湊：內容一變檔名就變，存一次永久有效。
 * - 存下來的網頁必須真的是這個網站的外殼；內建瀏覽器的引導頁、分享頁、錯誤頁都不存。
 * - 錄音與其他 API 完全不經過這裡；離線錄音由 app/web/player/offline.ts 自己存取 echo-audio。
 */
const SHELL = 'echo-shell';
const ASSETS = 'echo-assets';
const IMAGES = 'echo-images';
const DATA = 'echo-data';
const KEEP = [SHELL, ASSETS, IMAGES, DATA, 'echo-audio'];
const EXTRAS = ['/boot.js', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png'];
/** 斷線時首頁和播放器要用的資料，保留最近一次；其他 API 一律不存。 */
const KEPT_DATA = ['/api/session', '/api/tracks', '/api/categories', '/api/hidden-speakers'];
const LIMITS = { [ASSETS]: 200, [IMAGES]: 300 };

const isHtml = response => (response.headers.get('Content-Type') || '').includes('text/html');
const isFile = response => response.status === 200 && response.type === 'basic' && !isHtml(response);

async function put(name, key, response) {
  const cache = await caches.open(name);
  await cache.put(key, response);
  const keys = LIMITS[name] ? await cache.keys() : [];
  await Promise.all(keys.slice(0, Math.max(0, keys.length - LIMITS[name])).map(old => cache.delete(old)));
}

async function saved(name, key) {
  return (await caches.open(name)).match(key, { ignoreVary: true });
}

/** 存下網站外殼，並把它用到的程式檔（包含每一頁的）都先下載好，斷線時每一頁才打得開。 */
async function saveShell(response) {
  if (response.status !== 200 || !isHtml(response)) return;
  const html = await response.text();
  if (!html.includes('id="app"')) return;
  const before = await saved(SHELL, '/');
  if (before && await before.text() === html) return;
  await put(SHELL, '/', new Response(html, { headers: response.headers }));
  const entries = [...new Set(html.match(/\/assets\/[\w.-]+/g))];
  const pages = await Promise.all(entries.map(path => saveAsset(path)));
  const names = pages.flatMap(code => [...code.matchAll(/(?:\.\/|assets\/)([\w.-]+\.(?:js|css))/g)].map(match => `/assets/${match[1]}`));
  await Promise.all([...new Set(names)].map(path => saveAsset(path)));
}

async function saveAsset(path) {
  try {
    const known = await saved(ASSETS, path);
    const response = known || await fetch(path);
    if (!known && !isFile(response)) return '';
    if (!known) await put(ASSETS, path, response.clone());
    return path.endsWith('.js') ? await response.text() : '';
  } catch { return ''; }
}

async function page(event) {
  try {
    const response = await fetch(event.request);
    if (new URL(event.request.url).pathname === '/') event.waitUntil(saveShell(response.clone()).catch(() => undefined));
    return response;
  } catch {
    return await saved(SHELL, '/') || new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>繁星回聲</title><body style="font:20px sans-serif;text-align:center;padding:30vh 24px">目前沒有網路，連上後再打開一次。', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

async function cacheFirst(event, name) {
  const hit = await saved(name, event.request);
  if (hit) return hit;
  const response = await fetch(event.request);
  if (isFile(response)) event.waitUntil(put(name, event.request, response.clone()));
  return response;
}

async function networkFirst(event, name) {
  try {
    const response = await fetch(event.request);
    if (response.ok && !isHtml(response)) event.waitUntil(put(name, event.request, response.clone()));
    return response;
  } catch (error) {
    const hit = await saved(name, event.request);
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener('install', event => {
  // 沒存成功也要裝起來，才能換掉舊版；下次打開首頁會再存一次
  event.waitUntil(Promise.allSettled([
    fetch('/').then(saveShell),
    ...EXTRAS.map(async path => { const response = await fetch(path); if (isFile(response)) await put(SHELL, path, response); })
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(name => !KEEP.includes(name));
    await Promise.all(old.map(name => caches.delete(name)));
    await self.clients.claim();
    // 從改版前升級上來：還開著的舊畫面要的 API 已經不在了，重新整理一次就是新版
    if (!old.some(name => name.startsWith('echostars-'))) return;
    // 不能等它重新整理完：重新整理要等這裡啟用完成，互相等會讓畫面一直轉圈
    for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url).catch(() => undefined);
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  // 登出：這台裝置上別留著上一個人的資料
  if (request.method === 'DELETE' && path.startsWith('/api/session')) event.waitUntil(caches.delete(DATA));
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') event.respondWith(page(event));
  else if (path.startsWith('/assets/')) event.respondWith(cacheFirst(event, ASSETS));
  else if (/^\/media\/(?:thumb|cover)\//.test(path)) event.respondWith(cacheFirst(event, IMAGES));
  else if (KEPT_DATA.includes(path)) event.respondWith(networkFirst(event, DATA));
  else if (EXTRAS.includes(path)) event.respondWith(networkFirst(event, SHELL));
});
