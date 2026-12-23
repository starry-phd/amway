import assert from 'node:assert/strict';
import test from 'node:test';
import { modules } from '../app/server/modules';
import { balanceOf, record } from '../app/server/core/ledger';
import { rateLimit } from '../app/server/core/guest';
import { randomDigits } from '../app/shared/random';
import { testApp } from './support/app';

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上' });
  await app.member({ id: 'silver', rank: '銀章', batteries: 10 });
  await app.member({ id: 'platinum', rank: '白金' });
  await app.member({ id: 'waiting', rank: '白金', approved: false });
  app.track({ id: 'open' });
  app.track({ id: 'gold', requiredRank: '金章' });
  app.track({ id: 'paid', stickerUnlockCost: 5 });
  app.track({ id: 'vip', isPrivateVip: 1, shareSlug: 'vip-S001' });
  app.track({ id: 'hidden', requiredRank: '白金' });
  app.db.insert('track_visibility_settings', { trackId: 'hidden', authorizedOnlyVisible: 1, hiddenShareAllowed: 0, updatedAt: 1 });
  for (const id of ['open', 'gold', 'paid', 'vip', 'hidden']) await app.files.put(`uploads/${id}.mp3`, `audio-of-${id}`);
  return app;
};

test('清單照身分標示權限，隱藏錄音只有到獎銜的人看得到', async () => {
  const app = await setup();
  const seen = async (as?: string) => Object.fromEntries((await app.call('GET', '/api/tracks', { as })).data.tracks.map((t: any) => [t.id, t.access]));
  assert.deepEqual(await seen(), { open: 'play', gold: 'login', paid: 'login', vip: 'vip' });
  assert.deepEqual(await seen('silver'), { open: 'play', gold: 'rank', paid: 'battery', vip: 'vip' });
  assert.deepEqual(await seen('platinum'), { open: 'play', gold: 'play', paid: 'battery', vip: 'vip', hidden: 'play' });
  assert.deepEqual(await seen('waiting'), { open: 'play', gold: 'rank', paid: 'battery', vip: 'vip' });
  assert.deepEqual(await seen('owner'), { open: 'play', gold: 'play', paid: 'play', vip: 'play', hidden: 'play' });
  assert.equal((await app.call('GET', '/api/tracks/hidden', { as: 'silver' })).status, 404);
});

test('公開資料不夾帶 Email、檔案位置與別人的代碼', async () => {
  const app = await setup();
  app.db.sqlite.exec(`UPDATE tracks SET uploaderEmail='owner@example.com', likedBy='["silver@example.com","dev-1"]', ratings='{"silver@example.com":4}', favoritedBy='["silver@example.com"]' WHERE id='open'`);
  const list = await app.call('GET', '/api/tracks');
  const open = list.data.tracks.find((t: any) => t.id === 'open');
  assert.deepEqual([open.likes, open.liked, open.rating, open.ratingCount], [2, false, 4, 1]);
  assert.doesNotMatch(JSON.stringify(list.data), /@|dev-1|uploads|r2\/file/);
  const mine = (await app.call('GET', '/api/tracks/open', { as: 'silver' })).data;
  assert.deepEqual([mine.liked, mine.myRating, mine.favorited, mine.uploader.name], [true, 4, true, 'owner']);
});

test('錄音只能用通過權限檢查的期限網址下載', async () => {
  const app = await setup();
  for (const [as, id, status] of [['guest', 'open', 200], ['guest', 'gold', 401], ['silver', 'gold', 403], ['silver', 'paid', 402], ['silver', 'vip', 403], ['platinum', 'gold', 200], ['owner', 'vip', 200]] as const) {
    assert.equal((await app.call('POST', `/api/tracks/${id}/play`, { as, body: {} })).status, status, `${as} ${id}`);
  }
  const { data: ticket } = await app.call('POST', '/api/tracks/open/play', { body: {} });
  const full = await app.call('GET', ticket.url);
  assert.deepEqual([full.status, full.data, full.headers.get('Content-Type')], [200, 'audio-of-open', 'audio/mpeg']);
  const part = await app.call('GET', ticket.url, { headers: { Range: 'bytes=0-4' } });
  assert.deepEqual([part.status, part.data, part.headers.get('Content-Range')], [206, 'audio', 'bytes 0-4/13']);
  assert.equal((await app.call('GET', ticket.url.replace('/open/', '/gold/'))).status, 403);
  // 只給播放器播：把網址貼到網址列、用程式整個抓下來都拿不到；Safari 的 empty 分不清楚，照常給
  const as = async (dest: string, agent: string) => (await app.call('GET', ticket.url, { headers: { 'Sec-Fetch-Dest': dest, 'User-Agent': agent } })).status;
  const CHROME = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  assert.deepEqual([await as('audio', CHROME), await as('document', CHROME), await as('empty', CHROME), await as('iframe', CHROME)], [200, 403, 403, 403]);
  assert.deepEqual([await as('audio', SAFARI), await as('empty', SAFARI), await as('document', SAFARI)], [200, 200, 403]);
  // 離線存檔：會員才能存、只給程式抓、網址不能拿來播，每天有上限
  assert.equal((await app.call('POST', '/api/tracks/open/save', { body: {} })).status, 401);
  assert.equal((await app.call('POST', '/api/tracks/gold/save', { as: 'silver', body: {} })).status, 403);
  const save = (await app.call('POST', '/api/tracks/open/save', { as: 'silver', body: {} })).data.url;
  const grab = async (address: string, dest: string) => (await app.call('GET', address, { headers: { 'Sec-Fetch-Dest': dest, 'User-Agent': CHROME, Range: 'bytes=0-4' } })).status;
  assert.deepEqual([await grab(save, 'empty'), await grab(save, 'document'), await grab(save, 'audio'), await grab(save.replace('/save/', '/audio/'), 'audio'), await grab(ticket.url.replace('/audio/', '/save/'), 'empty')], [206, 403, 403, 403, 403]);
  for (let i = 1; i < 30; i++) assert.equal((await app.call('POST', '/api/tracks/open/save', { as: 'silver', body: {} })).status, 200);
  assert.equal((await app.call('POST', '/api/tracks/open/save', { as: 'silver', body: {} })).status, 429);
  assert.equal((await app.call('GET', '/api/r2/file/uploads%2Fgold.mp3')).status, 404);
  assert.equal(app.db.rows("SELECT playCount FROM tracks WHERE id='open'")[0].playCount, 1);
  await app.files.put('uploads/open-2.mp3', 'new-audio');
  app.db.sqlite.exec("UPDATE tracks SET audioUrl='/api/r2/file/uploads%2Fopen-2.mp3' WHERE id='open'");
  const { data: next } = await app.call('POST', '/api/tracks/open/play', { body: {} });
  assert.notEqual(next.url, ticket.url, '換過錄音檔，網址就要不同，瀏覽器才不會播到舊的');
  assert.equal((await app.call('GET', next.url)).data, 'new-audio');
});

test('每條 API 都登記了權限；沒登入、別的網站冒用都會被擋', async () => {
  const app = await setup();
  const seen = new Set<string>();
  for (const { routes = [], name } of modules) for (const { method, path, access } of routes) {
    assert.ok(!seen.has(`${method} ${path}`), `${name} 重複登記 ${method} ${path}`);
    seen.add(`${method} ${path}`);
    if (access === 'public') continue;
    const target = path.replace(/:\w+/g, 'x');
    assert.equal((await app.call(method, target, method === 'GET' ? {} : { body: {} })).status, 401, `${method} ${path} 沒登入`);
    if (access === 'staff' || access === 'owner') assert.equal((await app.call(method, target, { as: 'silver', ...(method === 'GET' ? {} : { body: {} }) })).status, 403, `${method} ${path} 一般會員`);
  }
  assert.equal((await app.call('POST', '/api/tracks/open/play', { as: 'silver', body: {}, headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await app.call('GET', '/api/nope')).status, 404);
  assert.equal((await app.call('GET', '/missing.js')).status, 404);
  assert.match((await app.call('GET', '/')).headers.get('Content-Security-Policy') || '', /script-src 'self'/);
});

test('帳本：同一件事只記一次、不超扣、上限補到滿、第二筆跟著第一筆', async () => {
  const app = await setup();
  await app.call('GET', '/api/session', { as: 'silver' });
  const base = { account: 'silver', type: 'x', description: '測試' };
  assert.deepEqual(await balanceOf(app.env, 'silver'), 100);
  assert.equal((await record(app.env, { ...base, units: -70, key: 'a' })).status, 'applied');
  assert.deepEqual(await record(app.env, { ...base, units: -70, key: 'a' }).then(r => [r.status, r.balance]), ['duplicate', 30]);
  assert.deepEqual(await record(app.env, { ...base, units: -70, key: 'b' }).then(r => [r.status, r.balance]), ['insufficient', 30]);
  const both = await Promise.all([record(app.env, { ...base, units: -20, key: 'c' }), record(app.env, { ...base, units: -20, key: 'd' })]);
  assert.deepEqual(both.map(r => r.status).sort(), ['applied', 'insufficient']);
  const capped = { ...base, type: 'like', trackId: 'open', cap: { units: 25, types: ['like'] } };
  assert.equal((await record(app.env, { ...capped, units: 20, key: 'e' })).units, 20);
  assert.equal((await record(app.env, { ...capped, units: 20, key: 'f' })).units, 5);
  assert.equal((await record(app.env, { ...capped, units: 20, key: 'g' })).status, 'capped');
  const gift = (key: string, units: number) => record(app.env, { ...base, units: -units, key: `${key}-out` }, { account: 'platinum', type: 'gift', description: '送', units, key: `${key}-in` });
  assert.equal((await gift('big', 9999)).status, 'insufficient');
  assert.equal(await balanceOf(app.env, 'platinum'), 60);
  assert.equal((await gift('ok', 5)).status, 'applied');
  assert.equal(await balanceOf(app.env, 'platinum'), 65);
  assert.deepEqual(app.central.rows('SELECT userId FROM battery_accounts a WHERE balanceUnits<>(SELECT SUM(deltaUnits) FROM battery_transactions WHERE userId=a.userId)'), []);
});

test('升級搬移舊資料：按讚、評分、收藏、收聽進度換成會員代碼，並可重複執行', async () => {
  const app = await setup();
  app.db.sqlite.exec(`UPDATE tracks SET likedBy='["silver@example.com","silver","dev-9"]', ratings='{"dev-9":5,"silver":3}', favoritedBy='["SILVER@example.com"]',
    externalFiles='[{"name":"講義","url":"https://x.com/a.pdf"},{"name":"__ECHOSTARS_V185_META__","url":"{\\"authorizedOnlyVisible\\":false,\\"socialLinks\\":[{\\"platform\\":\\"IG\\",\\"name\\":\\"n\\",\\"url\\":\\"https://ig\\"}]}"}]' WHERE id='open'`);
  app.db.insert('comments', { id: 'c1', trackId: 'open', authorName: 'S', authorEmail: 'silver@example.com', content: '好', likedBy: '["owner@example.com"]' });
  const memory = { trackId: 'open', duration: 100, isDeleted: 0, firstListenDate: '2026/10/05' };
  app.db.insert('playback_memories', { ...memory, key: 'k1', userIdentifier: 'silver@example.com', memberId: 'silver', currentTime: 20, progressPercent: 20, lastPlayedAt: 2000, completed: 0 });
  app.db.insert('playback_memories', { ...memory, key: 'k2', userIdentifier: 'silver', memberId: 'silver', currentTime: 96, progressPercent: 96, lastPlayedAt: 1791300000000, completed: 1, finishDate: '2026/10/06' });
  app.db.insert('auth_sessions', { tokenHash: 'forever', userId: 'silver', expiresAt: 253402300799999, createdAt: 1 });
  const { data } = await app.call('GET', '/api/tracks/open', { as: 'silver' });
  assert.deepEqual([data.likes, data.liked, data.myRating, data.rating, data.favorited, data.comments], [2, true, 3, 4, true, 1]);
  assert.deepEqual([data.listen.position, data.listen.progress, data.listen.completed], [96, 96, true]);
  assert.deepEqual([data.files, data.socials.length], [[{ name: '講義', url: 'https://x.com/a.pdf' }], 1]);
  assert.deepEqual(app.db.rows("SELECT authorId FROM comments")[0].authorId, 'silver');
  assert.deepEqual(app.db.rows('SELECT actor FROM comment_likes'), [{ actor: 'owner' }]);
  assert.equal(app.db.rows('SELECT firstAt,completedAt FROM listens')[0].completedAt, Date.parse('2026-10-06T00:00:00+08:00'));
  assert.ok(app.db.rows("SELECT expiresAt FROM auth_sessions WHERE tokenHash='forever'")[0].expiresAt < Date.now() + 91 * 86400_000);
});

test('次數限制到了就擋，時間過了重新計算', async () => {
  const app = await setup();
  await app.call('GET', '/api/tracks');
  await rateLimit(app.env, 'k', 2, 60);
  await rateLimit(app.env, 'k', 2, 60);
  await assert.rejects(rateLimit(app.env, 'k', 2, 60), /太頻繁/);
  app.db.sqlite.exec("UPDATE rate_limits SET resetAt=0 WHERE key='k'");
  await rateLimit(app.env, 'k', 2, 60);
});

test('隨機數字：位數固定、保留開頭的 0，超出整數倍的值會重抽', context => {
  const draws = [4_294_967_295, 4_294_000_000, 42];
  const fake = context.mock.method(crypto, 'getRandomValues', (array: Uint32Array) => { array[0] = draws.shift()!; return array; });
  assert.equal(randomDigits(6), '000042');
  assert.equal(fake.mock.callCount(), 3);
  fake.mock.restore();
  assert.match(randomDigits(7), /^\d{7}$/);
});
