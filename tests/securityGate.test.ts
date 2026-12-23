import test from 'node:test';
import assert from 'node:assert/strict';
import { secureFetch, resetTrackIndex } from '../worker/securityGate.ts';
import { testDatabase } from './helpers/database.ts';

const TOKENS = { owner: 'O'.repeat(43), member: 'M'.repeat(43), platinum: 'P'.repeat(43) };
const hash = async (value: string) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))).toString('hex');

async function setup() {
  resetTrackIndex();
  const db: any = testDatabase();
  const sql = db.sqlite;
  sql.exec(`CREATE TABLE IF NOT EXISTS auth_sessions (tokenHash TEXT PRIMARY KEY, userId TEXT, expiresAt INTEGER, createdAt INTEGER);
    CREATE TABLE IF NOT EXISTS vip_share_access (trackId TEXT PRIMARY KEY, password TEXT, updatedAt INTEGER);
    CREATE TABLE IF NOT EXISTS sticker_unlocks (userId TEXT, trackId TEXT);
    CREATE TABLE IF NOT EXISTS track_visibility_settings (trackId TEXT PRIMARY KEY, authorizedOnlyVisible INTEGER, hiddenShareAllowed INTEGER, updatedAt INTEGER);`);
  const columns = sql.prepare('PRAGMA table_info(tracks)').all().map((c: any) => c.name);
  if (!columns.includes('stickerUnlockCost')) sql.exec('ALTER TABLE tracks ADD COLUMN stickerUnlockCost INTEGER DEFAULT 0');
  if (!columns.includes('vipExpiresAt')) sql.exec('ALTER TABLE tracks ADD COLUMN vipExpiresAt INTEGER');
  sql.exec(`INSERT INTO users(id,email,name,rank,approvedRank,rankApproved) VALUES
    ('u-owner','yukidu@gmail.com','O','白金','白金',1),('u-m','m@x.com','M','無','無',1),('u-p','p@x.com','P','白金','白金',1)`);
  for (const [id, token] of [['u-owner', TOKENS.owner], ['u-m', TOKENS.member], ['u-p', TOKENS.platinum]]) {
    sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,1)').run(await hash(token), id, Date.now() + 1e9);
  }
  const add = (id: string, rank: string, vip = 0, cost = 0) => sql.prepare(
    'INSERT INTO tracks(id,title,speaker,audioUrl,requiredRank,isPrivateVip,uploaderEmail,stickerUnlockCost) VALUES(?,?,?,?,?,?,?,?)'
  ).run(id, id, 's', `/api/r2/file/uploads%2F${id}.mp3`, rank, vip, 'up@x.com', cost);
  add('open', '無'); add('gold', '白金'); add('vip', '無', 1); add('paid', '無', 0, 5);
  sql.exec("INSERT INTO vip_share_access VALUES('vip','123456',1)");
  return db;
}

async function call(db: any, method: string, path: string, options: { as?: keyof typeof TOKENS; body?: any; reply?: any } = {}) {
  const seen: Request[] = [];
  const next = async (request: Request) => {
    seen.push(request);
    return path.startsWith('/api/r2/file/')
      ? new Response('bytes', { headers: { 'Content-Type': 'audio/mpeg' } })
      : new Response(JSON.stringify(options.reply ?? { ok: true }), { headers: { 'Content-Type': 'application/json' } });
  };
  const response = await secureFetch(new Request('https://echo.starry.phd' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(options.as ? { Cookie: `echostars_session=${TOKENS[options.as]}` } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  }), { DB: db } as any, {}, next);
  return { status: response.status, headers: response.headers, seen, data: await response.text().then(t => { try { return JSON.parse(t); } catch { return t; } }) };
}

test('批次修改會員與改版紀錄只有超級管理員能寫', async () => {
  const db = await setup();
  for (const [method, path] of [['POST', '/api/admin/users/batch'], ['PUT', '/api/admin/users/batch'], ['PUT', '/api/changelog']]) {
    for (const as of [undefined, 'member', 'platinum'] as const) {
      const result = await call(db, method, path, { as, body: { users: [] } });
      assert.equal(result.seen.length, 0, `${method} ${path} as ${as}`);
      assert.equal(result.status, as ? 403 : 401);
    }
  }
  assert.equal((await call(db, 'POST', '/api/admin/users/batch', { as: 'owner', body: {} })).status, 410);
  assert.equal((await call(db, 'PUT', '/api/changelog', { as: 'owner', body: {} })).status, 200);
});

test('音檔依獎銜、VIP 密碼、電池解鎖逐檔放行', async () => {
  const db = await setup();
  const file = async (id: string, as?: keyof typeof TOKENS, query = '') => (await call(db, 'GET', `/api/r2/file/uploads%2F${id}.mp3${query}`, { as })).status;
  assert.equal(await file('open'), 200);
  assert.equal(await file('gold'), 401);
  assert.equal(await file('gold', 'member'), 403);
  assert.equal(await file('gold', 'platinum'), 200);
  assert.equal(await file('vip'), 401);
  assert.equal(await file('vip', undefined, '?vip=000000'), 401);
  assert.equal(await file('vip', undefined, '?vip=123456'), 200);
  assert.equal(await file('paid', 'member'), 403);
  db.sqlite.exec("INSERT INTO sticker_unlocks(userId,trackId,costUnits,createdAt) VALUES('u-m','paid',5,1)");
  assert.equal(await file('paid', 'member'), 200);
  assert.equal(await file('unknown', 'member'), 403);
  assert.equal(await file('vip', 'owner'), 200);
  const path = async (key: string) => (await call(db, 'GET', '/api/r2/file/' + encodeURIComponent(key))).status;
  for (const key of ['cover/a.jpg', 'Pin-Level/15 EDC.png', 'Success_Crown/01.jpg']) assert.equal(await path(key), 200, key);
  for (const key of ['transcripts/open/transcript.json', 'cover/../uploads/gold.mp3', 'cover/a.html']) assert.equal(await path(key), 401, key);
});

test('公開清單不含別人的 Email 與裝置代碼', async () => {
  const db = await setup();
  const tracks = [{ id: 'a', uploaderEmail: 'up@x.com', likedBy: ['m@x.com', 'v@x.com', 'dev-1'], favoritedBy: JSON.stringify(['v@x.com', 'm@x.com']), ratings: { 'v@x.com': 5 }, authorizedOnlyVisible: false },
    { id: 'h', authorizedOnlyVisible: true, requiredRank: '白金' }];
  const guest = await call(db, 'GET', '/api/tracks', { reply: tracks });
  assert.equal(guest.data.length, 1);
  assert.doesNotMatch(JSON.stringify(guest.data), /@|dev-1/);
  assert.deepEqual(guest.data[0].likedBy.length, 3);
  const member = await call(db, 'GET', '/api/tracks', { as: 'member', reply: tracks });
  assert.deepEqual(member.data[0].likedBy.filter((x: string) => x.includes('@')), ['m@x.com']);
  assert.deepEqual(JSON.parse(member.data[0].favoritedBy).filter((x: string) => x.includes('@')), ['m@x.com']); // 正式資料是 JSON 字串
  assert.equal((await call(db, 'GET', '/api/tracks', { as: 'platinum', reply: tracks })).data.length, 2);

  const comments = [{ id: 'c', authorName: 'V', authorEmail: 'v@x.com', deviceId: 'dev-secret', likedBy: ['v@x.com'] }];
  for (const path of ['/api/comments', '/api/tracks/a/comments']) {
    assert.doesNotMatch(JSON.stringify((await call(db, 'GET', path, { reply: comments })).data), /@|dev-secret/);
  }
  const board = await call(db, 'GET', '/api/leaderboard', { reply: { recentlyUpdated: [{ user: { id: '1', name: 'V', email: 'v@x.com', phone: '09' } }] } });
  assert.deepEqual(board.data, { recentlyUpdated: [{ user: { id: '1', name: 'V' } }] });
  const users = await call(db, 'GET', '/api/users', { as: 'member', reply: [{ id: 'x', name: 'X', phone: '09', birthday: '1980', email: 'x@x.com' }] });
  assert.deepEqual(users.data, [{ id: 'x', name: 'X' }]);
});

test('寫入身分只認登入憑證', async () => {
  const db = await setup();
  const guest = await call(db, 'POST', '/api/tracks/a/rate', { body: { userEmail: 'v@x.com', identifier: 'v@x.com', userId: 'u-v', score: 1 } });
  assert.deepEqual(await guest.seen[0].json(), { score: 1 });
  const device = await call(db, 'POST', '/api/playback/record', { body: { userIdOrDeviceId: 'dev-abcdef12', trackId: 'a' } });
  assert.deepEqual(await device.seen[0].json(), { userIdOrDeviceId: 'dev-abcdef12', trackId: 'a' });
  const member = await call(db, 'POST', '/api/tracks/a/like', { as: 'member', body: { userEmail: 'v@x.com', identifier: 'v@x.com' } });
  assert.deepEqual(await member.seen[0].json(), { userEmail: 'm@x.com', identifier: 'u-m' });
});

test('收聽紀錄只能看自己的', async () => {
  const db = await setup();
  assert.equal((await call(db, 'GET', '/api/playback/history/m%40x.com')).status, 401);
  assert.equal((await call(db, 'GET', '/api/playback/history/p%40x.com', { as: 'member' })).status, 403);
  assert.equal((await call(db, 'GET', '/api/playback/history/m%40x.com', { as: 'member' })).status, 200);
  assert.equal((await call(db, 'GET', '/api/playback/history/m%40x.com', { as: 'owner' })).status, 200);
});
