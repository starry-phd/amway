// 上線後檢查：只用訪客看得到的東西，不登入、不寫入。node scripts/smoke.mjs [網址]
const site = process.argv[2] || 'https://echo.starry.phd';
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const LINE = `${PHONE.replace(' Safari/604.1', '')} Safari Line/14.0.0`;
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `　${detail}`}`); };
const get = (path, headers = {}, options = {}) => fetch(site + path, { headers: { 'User-Agent': PHONE, ...headers }, redirect: 'manual', ...options });

const home = await get('/', { Accept: 'text/html' });
const html = await home.text();
check('首頁打得開', home.status === 200 && html.includes('/assets/'), home.status);
check('首頁有安全標頭', home.headers.get('content-security-policy')?.includes("default-src 'self'"));
const scripts = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map(match => match[1]);
const loaded = await Promise.all(scripts.map(async path => { const response = await get(path); return response.status === 200 && !response.headers.get('content-type').includes('html'); }));
check(`網頁程式 ${scripts.length} 個檔案都在`, scripts.length > 1 && loaded.every(Boolean));
check('不存在的檔案回 404', (await get('/assets/no-such-file.js')).status === 404);

const line = await (await get('/', { Accept: 'text/html', 'User-Agent': LINE })).text();
check('LINE 內建瀏覽器出現引導頁', line.includes('gate-faces') && !line.includes('/assets/'));

const list = await get('/api/tracks');
const { tracks = [] } = await list.json().catch(() => ({}));
check(`錄音清單（${tracks.length} 場）`, list.status === 200 && tracks.length > 50, list.status);
const text = JSON.stringify(tracks);
check('清單沒有 Email、檔案位置', !/@[\w-]+\.\w+/.test(text) && !text.includes('uploads'));

const session = await (await get('/api/session')).json().catch(() => ({}));
check('訪客狀態正常', session.me === null && Boolean(session.googleClientId));

const backs = await Promise.all(['google', 'line', 'apple', 'hglobal'].map(way => get(`/auth/${way}?code=x&state=x`)));
check('四種登入方式：來路不明的網址登入不了', backs.every(back => back.status === 303 && !/echostars_session/.test(back.headers.get('set-cookie') || '')), backs.map(back => back.status).join());

const free = tracks.find(track => track.access === 'play');
if (free) {
  const ticket = await (await get(`/api/tracks/${encodeURIComponent(free.id)}/play`, { Origin: site, 'Content-Type': 'application/json' }, { method: 'POST', body: '{}' })).json().catch(() => ({}));
  const audio = ticket.url ? await get(ticket.url, { Range: 'bytes=0-1023' }) : null;
  check('訪客可聽的錄音能播放', audio?.status === 206 && (await audio.arrayBuffer()).byteLength === 1024, audio?.status ?? JSON.stringify(ticket));
  if (ticket.url) check('播放網址不能直接打開或下載', (await get(ticket.url, { 'Sec-Fetch-Dest': 'document' })).status === 403);
  if (ticket.url) check('竄改播放網址會被擋', [401, 403].includes((await get(ticket.url.replace(/\.[^.?]+(?=\?|$)/, '.AAAA'))).status));
}
const locked = tracks.find(track => track.access === 'login');
if (locked) check('要登入的錄音，訪客拿不到播放網址', (await get(`/api/tracks/${encodeURIComponent(locked.id)}/play`, { Origin: site, 'Content-Type': 'application/json' }, { method: 'POST', body: '{}' })).status === 401);
const pictures = tracks.slice(0, 3).flatMap(track => [track.thumb, track.cover]).filter(Boolean);
const shown = await Promise.all(pictures.map(async path => (await get(path)).headers.get('content-type')?.startsWith('image/')));
check('封面與縮圖', pictures.length > 0 && shown.every(Boolean));
check('後台 API 需要登入', (await get('/api/app-access')).status === 401);

if (site === 'https://echo.starry.phd') {
  const id = await fetch('https://id.starry.phd/api/ecosystem/session', { headers: { Origin: 'https://go.starry.phd' } });
  check('其他繁星 App 的登入服務', id.status === 200 && id.headers.get('access-control-allow-origin') === 'https://go.starry.phd', id.status);
  check('任意門登入頁', (await (await fetch('https://id.starry.phd/auth/gostarry')).text()).includes('登入繁星任意門'));
}
console.log(failed ? `\n${failed} 項沒有通過` : '\n全部通過');
process.exit(failed ? 1 : 0);
