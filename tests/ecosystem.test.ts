import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import worker from '../app/server/index';
import { testApp, type TestApp } from './support/app';
import { fakeGoogle } from './support/google';

const google = await fakeGoogle();
const ID = 'https://id.starry.phd';
const NEW = Date.now();

/** 站在別的繁星 App 網頁上呼叫 id.starry.phd。 */
const from = (app: TestApp, origin: string, as: string) => (method: string, path: string, body?: unknown) =>
  app.call(method, path, { as: `id:${as}`, host: ID, headers: { Origin: origin }, body });
const signIn = async (app: TestApp, id: string, appId: string, origin = 'https://starry.phd') =>
  from(app, origin, id)('POST', '/api/google-sync', { credential: await google({ sub: `g-${id}`, email: `${id}@example.com` }), appId });

test('繁星主站：登入、讀會員、登出', async () => {
  const app = await testApp();
  await app.member({ id: 'amy', name: '小艾', batteries: 5 });
  const main = from(app, 'https://starry.phd', 'amy');
  assert.equal((await main('OPTIONS', '/api/google-sync')).status, 204);
  assert.deepEqual((await main('GET', '/api/ecosystem/session')).data, { authenticated: false });
  const login = await signIn(app, 'amy', 'starryphd');
  assert.equal(login.data.success, true);
  assert.equal(login.headers.get('Access-Control-Allow-Origin'), 'https://starry.phd');
  assert.equal(login.headers.get('Access-Control-Allow-Credentials'), 'true');
  assert.match(login.headers.get('Set-Cookie')!, /starry_id_session=.+HttpOnly; Secure; SameSite=Lax/);
  assert.deepEqual((await main('GET', '/api/ecosystem/session')).data, { authenticated: true, user: { id: 'amy', email: 'amy@example.com', name: '小艾', avatar: '', rank: '無' } });
  assert.equal((await main('POST', '/api/logout')).data.success, true);
  assert.equal((await main('GET', '/api/ecosystem/session')).data.authenticated, false);
});

test('一次性登入碼：檢查 App 權限，用過就失效', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  await app.member({ id: 'bob' });
  app.central.insert('starry_app_access_decisions', { userId: 'bob', appId: 'gostarry', decision: 'deny', updatedAt: 1, updatedBy: 'x' });
  await signIn(app, 'amy', 'starryphd');
  await signIn(app, 'bob', 'starryphd');
  const go = (as: string, name = 'gostarry', origin = 'https://go.starry.phd') => from(app, origin, as)('POST', `/api/apps/${name}/ticket`, {});
  const ticket = await go('amy');
  assert.match(ticket.data.redirect, /^https:\/\/go\.starry\.phd\/auth\/callback\?code=[\w-]{40,}$/);
  const stored = app.central.rows('SELECT * FROM starry_app_auth_codes WHERE userId=?', 'amy')[0];
  assert.equal(stored.codeHash, createHash('sha256').update(ticket.data.code).digest('hex'));
  assert.equal(stored.appId, 'gostarry');
  assert.equal((await go('bob')).status, 403, '被關閉權限的人，用別的 App 登入也換不到登入碼');
  assert.equal((await go('amy', 'gostarry', 'https://sync.starry.phd')).status, 403);
  assert.equal((await go('amy', 'gostarry', 'https://evil.example')).status, 403);
  assert.equal((await go('nobody')).status, 401);

  const { data } = await go('amy', 'echostars', 'https://echo.starry.phd');
  assert.equal((await app.call('POST', '/api/session/ticket', { as: 'phone', body: { code: data.code } })).data.me.id, 'amy');
  assert.equal((await app.call('GET', '/api/session', { as: 'phone' })).data.me.id, 'amy');
  assert.equal((await app.call('POST', '/api/session/ticket', { as: 'other', body: { code: data.code } })).status, 401);
  assert.equal((await app.call('GET', `/auth/callback?code=${data.code}`, { as: 'other' })).status, 303);
});

test('新會員要先開通；沒註冊過的人不會自動建立', async () => {
  const app = await testApp();
  await app.member({ id: 'new' });
  app.central.rows('UPDATE users SET createdAt=? WHERE id=?', NEW, 'new');
  assert.equal((await signIn(app, 'new', 'gostarry')).status, 403);
  app.central.insert('starry_app_access_decisions', { userId: 'new', appId: 'gostarry', decision: 'allow', updatedAt: 1, updatedBy: 'x' });
  assert.equal((await signIn(app, 'new', 'gostarry')).status, 200);
  assert.equal((await signIn(app, 'stranger', 'gostarry')).status, 403);
  assert.equal(app.central.rows("SELECT 1 FROM users WHERE primaryEmail='stranger@example.com'").length, 0);
  assert.equal((await signIn(app, 'new', 'unknown-app')).status, 403);
});

test('Email 對得上但 Google 帳號不同，不會被換綁', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  await signIn(app, 'amy', 'starryphd');
  const credential = await google({ sub: 'someone-else', email: 'amy@example.com' });
  assert.equal((await from(app, 'https://starry.phd', 'x')('POST', '/api/google-sync', { credential })).status, 409);
});

test('隕石遊戲：同一顆只算一次、累積進帳、每日上限', async () => {
  const app = await testApp();
  await app.member({ id: 'amy', batteries: 1 });
  await signIn(app, 'amy', 'starryphd');
  const game = from(app, 'https://starry.phd', 'amy');
  const hit = async (n: number, sizeLevel = 1) => {
    app.central.rows('UPDATE battery_hundredth_transactions SET createdAt=createdAt-1000');
    return game('POST', '/api/starry-game/battery', { targetId: `meteor-${1000 + n}`, sizeLevel });
  };
  assert.deepEqual((({ added, balance, balanceUnits }) => ({ added, balance, balanceUnits }))((await hit(1, 5)).data), { added: 0.08, balance: 1.08, balanceUnits: 10 });
  assert.equal((await hit(2, 5)).data.balance, 1.16);
  assert.equal((await hit(2, 5)).data.duplicate, true);
  await hit(9, 12);
  assert.equal((await game('POST', '/api/starry-game/battery', { targetId: 'meteor-quick', sizeLevel: 1 })).status, 429);
  assert.equal((await hit(3, 99)).status, 400);
  assert.equal((await from(app, 'https://go.starry.phd', 'amy')('POST', '/api/starry-game/battery', { targetId: 'meteor-9999', sizeLevel: 1 })).status, 403);
  let last: any;
  for (let i = 10; i < 65; i++) last = await hit(i);
  assert.equal(last.data.capped, true);
  assert.equal(last.data.balance, 51);
  assert.equal(app.central.rows('SELECT balanceUnits FROM battery_accounts WHERE userId=?', 'amy')[0].balanceUnits, 510);
});

test('心鏡：通行碼、會員資料、記電池只能小額且不重複', async () => {
  const app = await testApp();
  await app.member({ id: 'amy', name: '小艾', batteries: 1 });
  await signIn(app, 'amy', 'starry-mirror', 'https://mirror.starry.phd');
  const session = await from(app, 'https://mirror.starry.phd', 'amy')('GET', '/api/apps/starry-mirror/session');
  assert.equal(session.data.identity.name, '小艾');
  const internal = async (action: string, body = {}, token = session.data.token) => {
    const response = await worker.fetch(new Request(`https://starry-id.internal/internal/starry-mirror/${action}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), app.env, { waitUntil() {} });
    return { status: response.status, data: await response.json() as any };
  };
  assert.equal((await internal('verify')).data.identity.balanceUnits, 10);
  assert.equal((await internal('verify', {}, 'x'.repeat(43))).status, 401);
  assert.equal((await internal('birthday', { birthday: '1990-02-30' })).status, 400);
  assert.equal((await internal('birthday', { birthday: '1990-05-17' })).data.numerology.lifeNumber, '5');
  assert.equal((await internal('birthday', { birthday: '1991-01-01' })).data.birthday, '1990-05-17');
  const spend = { deltaUnits: -5, type: 'mirror_ai', uniqueKey: 'mirror:ai:amy:1', description: '解讀' };
  assert.equal((await internal('battery', spend)).data.balanceUnits, 5);
  assert.equal((await internal('battery', spend)).data.duplicate, true);
  assert.deepEqual(await internal('battery', { ...spend, deltaUnits: -50, uniqueKey: 'mirror:ai:amy:2' }), { status: 402, data: { error: 'insufficient_battery', balanceUnits: 5 } });
  assert.equal((await internal('battery', { ...spend, deltaUnits: 99999, uniqueKey: 'mirror:x' })).status, 400);
  assert.equal(app.central.rows("SELECT sourceApp FROM battery_transactions WHERE uniqueKey='mirror:ai:amy:1'")[0].sourceApp, 'starry-mirror');
  app.track({ id: 't1', title: '成功之路' });
  app.db.insert('listens', { trackId: 't1', listener: 'amy', firstAt: 1, lastAt: 2 });
  assert.deepEqual((await internal('context')).data.listenedTitles, ['成功之路']);
  assert.equal((await internal('ai-activity')).data.ok, true);
});

test('登入頁：只有登記過的 App，且不能被其他網站嵌入', async () => {
  const app = await testApp();
  for (const [path, label] of [['/auth/gostarry', '繁星任意門'], ['/auth/starry-eye', '繁星視界'], ['/auth/gratitude', '繁星感恩日記'], ['/starry-main-login', '繁星入口']]) {
    const page = await app.call('GET', path, { host: ID });
    assert.match(page.data, new RegExp(`登入${label}`));
    assert.match(page.headers.get('Content-Security-Policy')!, /frame-ancestors 'none'/);
  }
  assert.equal((await app.call('GET', '/auth/nothing', { host: ID })).status, 404);
  assert.equal((await app.call('GET', '/auth/constructor', { host: ID })).status, 404);
  assert.equal((await app.call('GET', '/starry-main-login', { host: ID })).headers.get('Cross-Origin-Opener-Policy'), 'unsafe-none');
});

test('App 使用權：超級管理員開通與關閉，立即生效', async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員' });
  await app.member({ id: 'auditor', role: '獎銜審核員' });
  await app.member({ id: 'new', name: '新會員' });
  app.central.rows('UPDATE users SET createdAt=? WHERE id=?', NEW, 'new');
  const set = (as: string, allowed: boolean) => app.call('PUT', '/api/app-access', { as, body: { member: 'new', app: 'gostarry', allowed } });
  assert.equal((await set('auditor', true)).status, 403);
  const { data } = await app.call('GET', '/api/app-access', { as: 'owner' });
  assert.deepEqual(data.members.find((row: any) => row.name === '新會員').apps, []);
  assert.ok(data.members.find((row: any) => row.id === 'owner').apps.includes('gostarry'));
  assert.equal((await set('owner', true)).status, 200);
  assert.equal((await signIn(app, 'new', 'gostarry')).status, 200);
  await set('owner', false);
  assert.equal((await from(app, 'https://go.starry.phd', 'new')('POST', '/api/apps/gostarry/ticket', {})).status, 403);
});
