/* 系統通知與離線提示。網頁檔案不快取，確保永遠是最新版。 */
const OFFLINE = `<!doctype html><html lang="zh-Hant-TW"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>目前離線｜繁星捕手</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;padding:24px;background:#cdeaff;color:#1a1e4a;font:18px/1.7 system-ui,"PingFang TC","Noto Sans TC",sans-serif}a{color:inherit;font-weight:700}</style>
<h1>現在沒有網路</h1><p>連上網路後，<a href="/">重新整理</a>就能繼續。</p>`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => new Response(OFFLINE, {headers: {'Content-Type': 'text/html; charset=utf-8'}})));
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data.json(); } catch { /* 空白通知仍顯示預設文字 */ }
  event.waitUntil(self.registration.showNotification(data.title || '繁星捕手', {
    body: data.body || '', icon: '/app-icon.svg', data: {url: data.url || '/'},
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL(event.notification.data.url, self.location.origin)));
});
