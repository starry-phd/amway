import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { romanize, sharePage } from '../app/server/modules/share';
import { shareText, trackText } from '../app/shared/discussion';
import { qrMatrix } from '../app/web/features/share/card/qr';
import { LINES } from '../app/web/features/share/card/lines';
import { phrase, wrap } from '../app/web/features/share/card/text';
import { testApp, type TestApp } from './support/app';

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上' });
  await app.member({ id: 'auditor', role: '獎銜審核員' });
  await app.member({ id: 'uploader', rank: '銀章', canUpload: true });
  await app.member({ id: 'silver', rank: '銀章' });
  app.track({ id: 'open', title: '從零開始', speaker: '胡志鋼', speakerRank: '皇冠大使', speakerAvatar: '/api/r2/file/cover%2F%E8%83%A1.jpg', durationSeconds: 2400 });
  app.track({ id: 'paid', speaker: '胡志鋼', stickerUnlockCost: 5 });
  app.track({ id: 'vip', title: '私密', speaker: '李育瑞', isPrivateVip: 1, uploaderId: 'uploader' });
  app.track({ id: 'hidden', title: '隱藏', speaker: '胡志鋼', requiredRank: '無' });
  app.track({ id: 'shared-hidden', title: '隱藏可分享', speaker: '胡志鋼' });
  app.db.insert('track_visibility_settings', { trackId: 'hidden', authorizedOnlyVisible: 1, hiddenShareAllowed: 0, updatedAt: 1 });
  app.db.insert('track_visibility_settings', { trackId: 'shared-hidden', authorizedOnlyVisible: 1, hiddenShareAllowed: 1, updatedAt: 1 });
  return app;
};
const share = (app: TestApp, id: string, as = 'silver') => app.call('POST', `/api/tracks/${id}/share`, { as, body: {} });
const open = (app: TestApp, slug: string, password?: string, as = 'visitor') => app.call('POST', `/api/share/${slug}/open`, { as, body: { password } });
const html = async (app: TestApp, path: string) => {
  const url = new URL(path, 'https://echo.starry.phd');
  app.env.ASSETS = { fetch: async () => new Response(readFileSync('app/web/index.html', 'utf8'), { headers: { 'Content-Type': 'text/html' } }) };
  const response = await sharePage(new Request(url), app.env, url);
  return { status: response?.status, text: await response?.text() || '' };
};

test('分享碼沿用舊格式：講師拼音加流水號，編過的不再變', async () => {
  assert.deepEqual(['鍾宜宏', '曾繡珍', '李育瑞', '陳維德 & 呂素如Ruby'].map(romanize), ['ZHONG-YI-HONG', 'ZENG-XIU-ZHEN', 'LI-YU-RUI', 'CHEN-WEI-DE-LU-SU-RU-RUBY']);
  const app = await setup();
  assert.deepEqual((await share(app, 'open')).data, { url: 'https://echo.starry.phd/share/HU-ZHI-GANG-001', text: 'Podcast演講：胡志鋼《從零開始》' });
  assert.equal(shareText((await share(app, 'open')).data), 'Podcast演講：胡志鋼《從零開始》 https://echo.starry.phd/share/HU-ZHI-GANG-001', '文字在前、網址在後，中間一個空格');
  assert.equal((await share(app, 'paid', 'visitor')).data.url, 'https://echo.starry.phd/share/HU-ZHI-GANG-002');
  app.db.sqlite.exec("UPDATE tracks SET speaker='改名了' WHERE id='open'");
  assert.equal((await share(app, 'open')).data.url, 'https://echo.starry.phd/share/HU-ZHI-GANG-001');
  assert.deepEqual(app.db.rows('SELECT userId,trackId FROM share_events'), [{ userId: 'silver', trackId: 'open' }]);
});

test('同時按分享也只會有一個號碼', async () => {
  const app = await setup();
  const urls = await Promise.all(Array.from({ length: 5 }, () => share(app, 'open').then(r => r.data.url)));
  assert.equal(new Set(urls).size, 1);
});

test('隱藏的錄音要開放分享才能分享；開放時訪客拿著連結就能聽', async () => {
  const app = await setup();
  assert.equal((await share(app, 'hidden', 'owner')).status, 403);
  const { url } = (await share(app, 'shared-hidden', 'owner')).data;
  const slug = url.split('/').at(-1);
  assert.equal((await app.call('GET', '/api/tracks/shared-hidden', { as: 'visitor' })).status, 404);
  const { trackId, grant } = (await open(app, slug)).data;
  assert.equal((await app.call('GET', `/api/tracks/${trackId}`, { as: 'visitor', headers: { 'X-Echo-Grant': grant } })).data.access, 'play');
  app.db.sqlite.exec("UPDATE tracks SET hiddenShareAllowed=0 WHERE id='shared-hidden'");
  assert.equal((await open(app, slug)).data.code, 'SHARE_GONE');
});

test('從分享連結進來的訪客可以聽要電池的公開錄音', async () => {
  const app = await setup();
  const slug = (await share(app, 'paid')).data.url.split('/').at(-1);
  assert.equal((await app.call('POST', '/api/tracks/paid/play', { as: 'visitor', body: {} })).status, 401);
  const { grant } = (await open(app, slug)).data;
  assert.equal((await app.call('POST', '/api/tracks/paid/play', { as: 'visitor', body: {}, headers: { 'X-Echo-Grant': grant } })).status, 200);
  assert.equal((await app.call('POST', '/api/tracks/open/play', { as: 'visitor', body: {}, headers: { 'X-Echo-Grant': grant } })).status, 200);
});

test('私密分享只有上傳者與超級管理員能管理；密碼、期限、重設', async () => {
  const app = await setup();
  assert.equal((await share(app, 'vip', 'uploader')).status, 403);
  const vip = (method: string, as: string, body?: object) => app.call(method, '/api/tracks/vip/vip', { as, body });
  for (const as of ['silver', 'auditor']) for (const method of ['GET', 'PUT']) assert.equal((await vip(method, as, method === 'PUT' ? {} : undefined)).status, 403, `${as} ${method}`);
  assert.equal((await app.call('PUT', '/api/tracks/open/vip', { as: 'owner', body: {} })).status, 409);
  assert.equal((await vip('GET', 'uploader')).data.url, '');
  const first = (await vip('PUT', 'uploader', { days: 7 })).data;
  assert.match(first.url, /^https:\/\/echo\.starry\.phd\/share\/LI-YU-RUI-S001\?\d{6}$/);
  assert.ok(Math.abs(first.expiresAt - Date.now() - 7 * 86400_000) < 5000);
  assert.deepEqual((await vip('GET', 'owner')).data, first);
  const custom = (await vip('PUT', 'owner', { password: '88886666' })).data;
  assert.deepEqual([custom.url.split('?')[1], custom.days, custom.expiresAt], ['88886666', 7, first.expiresAt]);
  for (const body of [{ password: '12ab' }, { password: '123' }, { days: 5 }]) assert.equal((await vip('PUT', 'owner', body)).status, 400);
  assert.equal((await vip('PUT', 'owner', { days: 0 })).data.expiresAt, null);
});

test('私密密碼：對的才放行、重設後舊通行證失效、過期說明清楚', async () => {
  const app = await setup();
  const set = async (body: object) => (await app.call('PUT', '/api/tracks/vip/vip', { as: 'owner', body })).data;
  await set({ password: '2468', days: 3 });
  assert.equal((await open(app, 'LI-YU-RUI-S001')).data.code, 'PASSWORD_REQUIRED');
  assert.equal((await open(app, 'LI-YU-RUI-S001', '1111')).data.code, 'PASSWORD_WRONG');
  const { grant } = (await open(app, 'LI-YU-RUI-S001', '2468')).data;
  const play = () => app.call('POST', '/api/tracks/vip/play', { as: 'visitor', body: {}, headers: { 'X-Echo-Grant': grant } });
  assert.equal((await play()).status, 200);
  assert.equal((await app.call('POST', '/api/tracks/vip/vip/open', { as: 'silver', body: { password: '2468' } })).data.trackId, 'vip');
  await set({});
  assert.equal((await play()).status, 403);
  await set({ password: '2468' });
  app.db.sqlite.exec("UPDATE tracks SET vipExpiresAt=1000 WHERE id='vip'");
  const late = await open(app, 'LI-YU-RUI-S001', '2468');
  assert.deepEqual([late.status, late.data.code], [410, 'SHARE_EXPIRED']);
  assert.match(late.data.error, /過期/);
});

test('猜密碼有次數限制，兩個入口合併計算，超過後正確的密碼也不透露', async () => {
  const app = await setup();
  await app.call('PUT', '/api/tracks/vip/vip', { as: 'owner', body: { password: '2468' } });
  for (let i = 0; i < 10; i += 1) assert.equal((await (i % 2 ? open(app, 'LI-YU-RUI-S001', `10${i}0`) : app.call('POST', '/api/tracks/vip/vip/open', { body: { password: `10${i}0` } }))).status, 403);
  assert.equal((await open(app, 'LI-YU-RUI-S001', '2468')).status, 429);
  assert.equal((await app.call('POST', '/api/share/LI-YU-RUI-S001/open', { as: 'visitor', body: { password: '2468' }, headers: { 'CF-Connecting-IP': '9.9.9.9' } })).status, 200);
});

test('公開改成私密後，舊的公開連結失效並換成私密格式', async () => {
  const app = await setup();
  await share(app, 'open');
  app.db.sqlite.exec("UPDATE tracks SET isPrivateVip=1 WHERE id='open'");
  assert.equal((await open(app, 'HU-ZHI-GANG-001')).status, 404);
  assert.match((await app.call('PUT', '/api/tracks/open/vip', { as: 'owner', body: {} })).data.url, /HU-ZHI-GANG-S001/);
  assert.equal((await open(app, 'nothing')).status, 404);
});

test('分享頁：預覽標題與圖片正確、內容跳脫、找不到是 404', async () => {
  const app = await setup();
  await share(app, 'open');
  app.db.sqlite.exec(`UPDATE tracks SET title='A"><script>alert(1)</script>$& 故事' WHERE id='open'`);
  const { status, text } = await html(app, '/share/HU-ZHI-GANG-001');
  assert.equal(status, 200);
  assert.doesNotMatch(text, /<script>alert/);
  assert.match(text, /<meta property="og:title" content="A&#34;&#62;&#60;script&#62;alert\(1\)&#60;\/script&#62;\$&#38; 故事" \/>/);
  assert.match(text, /og:image" content="https:\/\/echo\.starry\.phd\/media\/cover\/%E8%83%A1\.jpg"/);
  assert.match(text, /胡志鋼（皇冠大使）・約 40 分鐘/);
  assert.equal(text.match(/og:title/g)?.length, 1);
  assert.equal(text.match(/<title>/g)?.length, 1);
  assert.match(text, /src="\/main\.tsx"/);
  assert.equal((await html(app, '/share/HU-ZHI-GANG-999')).status, 404);
  assert.equal((await html(app, '/share/%E0%A4%A')).status, 404);
  assert.equal(await sharePage(new Request('https://echo.starry.phd/track/x'), app.env, new URL('https://echo.starry.phd/track/x')), null);
});

test('分享頁：私密連結的預覽網址帶著密碼，但不透露密碼對錯', async () => {
  const app = await setup();
  await app.call('PUT', '/api/tracks/vip/vip', { as: 'owner', body: { password: '2468' } });
  const [right, wrong] = [await html(app, '/share/LI-YU-RUI-S001?2468'), await html(app, '/share/LI-YU-RUI-S001?1357')];
  assert.match(right.text, /og:url" content="https:\/\/echo\.starry\.phd\/share\/LI-YU-RUI-S001\?2468"/);
  assert.equal(right.text.replace('2468', ''), wrong.text.replace('1357', ''));
  assert.match((await html(app, '/share/LI-YU-RUI-S001?2468&fbclid=abc')).text, /og:url" content="[^"]+S001\?2468"/);
  app.db.sqlite.exec("UPDATE tracks SET authorizedOnlyVisible=1,hiddenShareAllowed=1 WHERE id='vip'");
  const secret = (await html(app, '/share/LI-YU-RUI-S001?2468')).text;
  assert.doesNotMatch(secret, /李育瑞|私密<|content="私密"/);
  assert.match(secret, /一場私密分享的錄音/);
});

test('圖卡的 QR code：尺寸與定位圖形正確，太長會自動換大一號', () => {
  const short = qrMatrix('https://echo.starry.phd/share/HU-ZHI-GANG-001');
  assert.equal((short.length - 17) % 4, 0);
  assert.ok(short.every(row => row.length === short.length));
  assert.deepEqual(short[0].slice(0, 8), [true, true, true, true, true, true, true, false]);
  assert.ok(qrMatrix(`https://echo.starry.phd/share/${'LONG-NAME-'.repeat(8)}001`).length > short.length);
});

test('圖卡的換行：標點不在行首、引號不在行尾、英文不拆開', () => {
  const lines = (text: string, width: number) => wrap(text, width, value => [...value].reduce((sum, char) => sum + (char.charCodeAt(0) < 256 ? 1 : 2), 0));
  assert.deepEqual(lines('一二三四，五六', 8), ['一二三', '四，五六']);
  assert.deepEqual(lines('一二三「四五」', 8), ['一二三', '「四五」']);
  assert.deepEqual(lines('我愛 Amway 夥伴', 8), ['我愛', 'Amway 夥', '伴']);
  assert.deepEqual(lines('第一行\n\n第三行', 20), ['第一行', '', '第三行']);
  assert.deepEqual(lines('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  assert.equal(lines('長，'.repeat(300), 10).join(''), '長，'.repeat(300));
});

test('圖卡的標題：不把一個詞拆成兩行，能在標點後面換就在那裡換', () => {
  const lines = (text: string, width: number) => phrase(text, width, value => [...value].reduce((sum, char) => sum + (char.charCodeAt(0) < 256 ? 1 : 2), 0));
  assert.deepEqual(lines('成功之路', 20), ['成功之路']);
  assert.deepEqual(lines('每個人心裡都有一片星空，只是需要有人一起抬頭。', 30), ['每個人心裡都有一片星空，', '只是需要有人一起抬頭。']);
  assert.deepEqual(lines('如何做好自身建設與建設團隊', 18), ['如何做好自身', '建設與建設團隊']);
  for (const text of ['聊天不卡關 回應有方法', '「先把自己照顧好」，才有力氣', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '長'.repeat(200)]) {
    const all = lines(text, 12);
    assert.equal(all.join('').replace(/\s/g, ''), text.replace(/\s/g, ''), '一個字都不能少');
    assert.ok(all.every(line => !/^[，。」！？]/.test(line)));
  }
});

test('圖卡上溫暖的話：夠多、不重複、不太長，也不談錢和保證', () => {
  assert.ok(LINES.length >= 50);
  assert.equal(new Set(LINES).size, LINES.length);
  for (const line of LINES) {
    assert.ok([...line].length <= 30 && /[。！]$/.test(line), line);
    assert.doesNotMatch(line, /賺|收入|獎金|致富|保證|療效|(?:这|来|说|话|们|时|会|对|个|为|给|开|还|让|听)/, line);
  }
});

test('用分享碼查錄音一定走索引，機器人一直試也只讀一列', async () => {
  const app = await setup();
  await share(app, 'open');
  const seen: string[] = [];
  const prepare = app.db.prepare.bind(app.db);
  app.db.prepare = sql => { seen.push(sql); return prepare(sql); };
  await html(app, '/share/HU-ZHI-GANG-001');
  await html(app, '/share/not-a-code');
  const lookups = seen.filter(sql => sql.includes('shareSlug'));
  assert.equal(lookups.length, 1, '格式不對的分享碼連查都不用查');
  assert.match(app.db.rows(`EXPLAIN QUERY PLAN ${lookups[0]}`).map(row => row.detail).join(), /^SEARCH tracks USING INDEX tracks_share_slug_unique/);
});

test('傳出去的格式只有一種：文字、一個空格、網址，沒有換行', () => {
  assert.equal(shareText({ text: trackText('林沐德', '聊天不卡關 回應有方法'), url: 'https://echo.starry.phd/share/LIN-MU-DE-001' }), 'Podcast演講：林沐德《聊天不卡關 回應有方法》 https://echo.starry.phd/share/LIN-MU-DE-001');
  assert.equal(shareText({ text: ' 標題裡\n有換行  ', url: 'https://x.y/a?1234' }), '標題裡 有換行 https://x.y/a?1234');
  // 網址分開交給手機的話，誰先誰後會由各個 App 自己決定
  const files = readdirSync(new URL('../app/web/', import.meta.url), { recursive: true, encoding: 'utf8' }).filter(name => /\.tsx?$/.test(name));
  for (const name of files) assert.doesNotMatch(readFileSync(new URL(`../app/web/${name}`, import.meta.url), 'utf8'), /navigator\.share\(\{[^}]*\burl\b/, name);
});
