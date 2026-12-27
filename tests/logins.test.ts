import { settleRewards } from '../app/server/rewards';
import { viewerOf } from '../app/server/modules/session';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { HAS_WAY } from '../app/server/modules/logins';
import { GOOGLE_OWNERS } from '../app/server/modules/session';
import { WAYS } from '../app/shared/logins';
import { testApp, type TestApp } from './support/app';
import { fakeGoogle } from './support/google';
import { fakeLogins, type LoginPerson } from './support/logins';

const google = await fakeGoogle();
const center = await fakeLogins(); // 公鑰會被記住，所以整個檔案共用一個
beforeEach(() => Object.assign(center, { down: null, broken: '', claims: {}, forged: false, calls: [] }));

type Redirect = 'hglobal' | 'line' | 'apple';
const begin = (app: TestApp, as: string, link = false, way: Redirect = 'hglobal') => app.call('POST', `/api/session/${way}`, { as, body: { link } });
const result = (response: { headers: Headers }) => new URL(response.headers.get('Location')!, 'https://x').searchParams.get('login');
/** 對方把瀏覽器帶回來。Apple 是從它的網站 POST 過來，瀏覽器不會帶上我們的 Cookie，要多轉一次。 */
async function comeBack(app: TestApp, as: string, { path, form }: ReturnType<typeof center.approve>) {
  if (!form) return app.call('GET', path, { as });
  const posted = await app.call('POST', path, { as: `${as}-沒有Cookie`, body: Object.entries(form).reduce((data, [key, value]) => (data.set(key, value), data), new FormData()), headers: { Origin: 'https://appleid.apple.com' } });
  assert.equal(posted.status, 303);
  assert.deepEqual(posted.headers.getSetCookie(), [], '這一步什麼都不做');
  return app.call('GET', posted.headers.get('Location')!, { as });
}
async function go(app: TestApp, as: string, person: LoginPerson | null, link = false, error?: string, way: Redirect = 'hglobal') {
  const { data, status } = await begin(app, as, link, way);
  assert.equal(status, 200, JSON.stringify(data));
  const back = await comeBack(app, as, center.approve(data.url, person, error));
  assert.equal(back.status, 303);
  return result(back);
}
const ready = async () => { const app = await testApp(); Object.assign(app.env, center.env); return app; };
const me = async (app: TestApp, as: string) => (await app.call('GET', '/api/session', { as })).data.me;
const links = (app: TestApp) => app.central.rows("SELECT providerSubject,userId FROM identities WHERE provider='hglobal' ORDER BY createdAt,providerSubject").map((row: any) => [row.providerSubject, row.userId]);

test('前往會員中心的網址照說明：代號、轉回網址、PKCE，每次都是新的', async () => {
  const app = await testApp();
  const first = await begin(app, 'phone'), query = new URL(first.data.url).searchParams;
  assert.ok(first.data.url.startsWith('https://id.hglobal1985.com/oauth/authorize?'));
  assert.deepEqual(['client_id', 'redirect_uri', 'response_type', 'scope', 'code_challenge_method'].map(key => query.get(key)), ['echo', 'https://echo.starry.phd/auth/hglobal', 'code', 'openid profile email', 'S256']);
  const next = new URL((await begin(app, 'phone')).data.url).searchParams;
  for (const key of ['state', 'nonce', 'code_challenge']) assert.ok(query.get(key)!.length >= 40 && query.get(key) !== next.get(key), key);
  assert.match(first.headers.get('Set-Cookie')!, /^__Host-echo_login=.+Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
});

test('兩位新會員先後登入：各自一個帳號，看不到代用信箱', async () => {
  const app = await testApp();
  await app.member({ id: 'boss', role: '超級管理員' });
  assert.equal(await go(app, 'phone', { sub: 'h-1', name: '林小寰', picture: 'https://id.hglobal1985.com/p/1.jpg' }), 'new');
  assert.equal(await go(app, 'laptop', { sub: 'h-2' }), 'new');
  const [one, two] = [await me(app, 'phone'), await me(app, 'laptop')];
  assert.deepEqual([one.name, one.avatar, one.email, one.logins], ['林小寰', 'https://id.hglobal1985.com/p/1.jpg', '', ['hglobal']]);
  assert.deepEqual([two.name, two.email], ['寰宇會員', '']);
  assert.notEqual(one.id, two.id);
  assert.deepEqual(app.central.rows("SELECT primaryEmail AS e FROM users WHERE id<>'boss' ORDER BY e").map((row: any) => row.e), ['h-1@hglobal.invalid', 'h-2@hglobal.invalid']);
  const list = await app.call('GET', '/api/manage/members', { as: 'boss' });
  assert.equal(list.status, 200);
  assert.ok(JSON.stringify(list.data).includes('林小寰') && !JSON.stringify(list.data).includes('hglobal.invalid'), '後台也不顯示代用信箱');
  assert.equal(await go(app, 'tablet', { sub: 'h-1', name: '改過的名字' }), 'ok', '再登入是同一個人');
  assert.deepEqual([(await me(app, 'tablet')).id, (await me(app, 'tablet')).name], [one.id, '林小寰']);
  assert.equal(await go(app, 'tablet', { sub: 'h-2', name: '後來填的本名' }), 'ok');
  assert.equal((await me(app, 'laptop')).name, '後來填的本名', '原本沒有名字的，補上名字');
});

test('名字、信箱一樣也不會合併；原本的人登入後自己連結，之後兩種方式都是同一個帳號', async () => {
  const app = await testApp();
  await app.member({ id: 'amy', name: '小艾', batteries: 5 });
  assert.equal(await go(app, 'x', { sub: 'other', name: '小艾', email: 'amy@example.com' } as any), 'new');
  assert.notEqual((await me(app, 'x')).id, 'amy');
  assert.equal((await me(app, 'amy')).logins.length, 0);
  assert.equal(await go(app, 'amy', { sub: 'h-amy', name: '艾小姐', picture: 'https://id.hglobal1985.com/p/a.jpg' }, true), 'linked:hglobal');
  assert.deepEqual([(await me(app, 'amy')).name, (await me(app, 'amy')).logins], ['小艾', ['hglobal']], '名字照原本的');
  assert.equal(await go(app, 'phone', { sub: 'h-amy' }), 'ok');
  assert.deepEqual([(await me(app, 'phone')).id, (await me(app, 'phone')).batteries], ['amy', 5]);
  const { data } = await app.call('POST', '/api/session', { as: 'pc', body: { credential: await google({ sub: 'g-amy', email: 'amy@example.com' }) } });
  assert.equal(data.me.id, 'amy', '原本的 Google 登入照舊');
});

test('一個寰宇編號只能連到一位會員，不會改連；一位會員也只能連一個編號', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  await app.member({ id: 'bob' });
  assert.equal(await go(app, 'amy', { sub: 'h-1' }, true), 'linked:hglobal');
  assert.match((await go(app, 'bob', { sub: 'h-1' }, true))!, /兩個帳號都有正式資料/);
  assert.match((await go(app, 'amy', { sub: 'h-9' }, true))!, /已經連結了另一個寰宇帳號/);
  assert.equal(await go(app, 'amy', { sub: 'h-1' }, true), 'linked:hglobal', '同一個人重複連結沒關係');
  assert.deepEqual(links(app), [['h-1', 'amy']]);
  assert.equal((await me(app, 'bob')).id, 'bob', '被拒絕的人還是登入著');
});

test('取消、連不上、忙線：說清楚，已經登入的人不會被登出', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  assert.equal(await go(app, 'phone', null), '已經取消，沒有登入');
  assert.equal(await go(app, 'amy', null, true), '已經取消，沒有連結寰宇帳號');
  const wait = '暫時不能用寰宇帳號登入，請等一下再試';
  assert.equal(await go(app, 'amy', null, true, 'temporarily_unavailable'), wait);
  for (const down of [0, 429, 503]) {
    center.down = down;
    const { status, data } = await begin(app, 'amy', true);
    assert.deepEqual([status, data.error], [503, wait]);
    center.down = null;
    const { data: { url } } = await begin(app, 'phone');
    const back = center.approve(url, { sub: 'h-1' });
    center.down = down;
    assert.equal(result(await comeBack(app, 'phone', back)), wait, '到了會員中心以後才連不上');
    assert.equal((await me(app, 'amy')).id, 'amy');
    center.down = null;
  }
  assert.deepEqual([links(app), await me(app, 'phone')], [[], null]);
  center.broken = '/oauth/userinfo';
  assert.equal(await go(app, 'phone', { sub: 'h-1' }), 'new', '只是拿不到名字，照樣能登入');
});

test('別的瀏覽器、用過的網址、假的憑證都不能登入', async () => {
  const app = await testApp();
  const { data: { url } } = await begin(app, 'phone');
  const back = center.approve(url, { sub: 'h-1' });
  assert.match(result(await comeBack(app, 'thief', back))!, /逾時/);
  assert.match(result(await comeBack(app, 'phone', { path: back.path.replace(/state=[^&]+/, 'state=x') }))!, /逾時/);
  assert.match(result(await comeBack(app, 'phone', back))!, /逾時/, '試過一次就作廢');
  assert.match(result(await app.call('GET', '/auth/hglobal', { as: 'phone' }))!, /逾時/);
  for (const claims of [{ nonce: 'x' }, { iss: 'https://evil.example' }, { aud: 'other' }, { exp: 1000 }]) {
    center.claims = claims;
    assert.match((await go(app, 'phone', { sub: 'h-1' }))!, /驗證失敗/, JSON.stringify(claims));
  }
  Object.assign(center, { claims: {}, forged: true });
  assert.match((await go(app, 'phone', { sub: 'h-1' }))!, /驗證失敗/);
  assert.deepEqual([await me(app, 'phone'), links(app)], [null, []]);
});

test('連結要是原本登入的那個人；沒登入不能連結；別的網站不能代按', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  assert.equal((await begin(app, 'phone', true)).status, 401);
  const { data: { url } } = await begin(app, 'amy', true);
  await app.call('DELETE', '/api/session', { as: 'amy' });
  assert.match(result(await comeBack(app, 'amy', center.approve(url, { sub: 'h-1' })))!, /先用原本的方式登入/);
  assert.deepEqual(links(app), []);
  assert.equal((await app.call('POST', '/api/session/hglobal', { as: 'phone', body: { link: false }, headers: { Origin: 'https://evil.example' } })).status, 403);
});

test('停用的會員不能換一種方式登入；做到一半斷線，下次會接著完成；同時按兩次只有一個帳號', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  await go(app, 'amy', { sub: 'h-1' }, true);
  app.db.rows("UPDATE users SET isBlocked=1 WHERE id='amy'");
  assert.match((await go(app, 'phone', { sub: 'h-1' }))!, /停用/);
  app.db.insert('users', { id: 'u-half', name: '一半', email: 'h-2@hglobal.invalid', role: '繁星家人' });
  assert.equal(await go(app, 'laptop', { sub: 'h-2' }), 'new');
  assert.equal((await me(app, 'laptop')).id, 'u-half');
  const both = await Promise.all(['a', 'b'].map(as => go(app, as, { sub: 'h-3', name: '急急急' })));
  assert.ok(both.every(text => text === 'new' || text === 'ok'), both.join());
  assert.equal(app.db.rows("SELECT id FROM users WHERE email='h-3@hglobal.invalid'").length, 1);
});

test('查有沒有連結只讀這位會員的那幾列，不會讀用同一種方式的所有會員', async () => {
  const app = await testApp();
  const [step] = app.central.sqlite.prepare(`EXPLAIN QUERY PLAN ${HAS_WAY}`).all() as any[];
  assert.match(step.detail, /identities_user \(userId=\?\)/);
  for (const { detail } of app.db.sqlite.prepare(`EXPLAIN QUERY PLAN ${GOOGLE_OWNERS}`).all() as any[]) assert.doesNotMatch(detail, /^SCAN/);
});

test('LINE、Apple 沒放金鑰就不出現，也用不了；放好了才開放', async () => {
  const app = await testApp();
  assert.deepEqual((await app.call('GET', '/api/session')).data.loginWays, ['google', 'hglobal']);
  for (const way of ['line', 'apple'] as const) assert.equal((await begin(app, 'x', false, way)).status, 404);
  Object.assign(app.env, center.env);
  assert.deepEqual((await app.call('GET', '/api/session')).data.loginWays, WAYS);
  const line = new URL((await begin(app, 'x', false, 'line')).data.url), apple = new URL((await begin(app, 'x', false, 'apple')).data.url);
  assert.deepEqual([line.searchParams.get('redirect_uri'), line.searchParams.get('scope'), line.searchParams.get('disable_auto_login')], ['https://echo.starry.phd/auth/line', 'openid profile', null]);
  assert.deepEqual([apple.searchParams.get('redirect_uri'), apple.searchParams.get('scope'), apple.searchParams.get('response_mode')], ['https://echo.starry.phd/auth/apple', 'name', 'form_post']);
  const stay = await app.call('POST', '/api/session/line', { as: 'x', body: { link: false, stay: true } });
  assert.equal(new URL(stay.data.url).searchParams.get('disable_auto_login'), 'true', 'iPhone 桌面版留在原地登入');
  assert.ok(!JSON.stringify([line, apple]).includes(center.env.LINE_CHANNEL_SECRET), '網址裡沒有密碼');
});

test('四種登入都連到同一位會員：從哪一種開始都可以，紀錄共用', async () => {
  for (const first of WAYS) {
    const app = await ready();
    const googleCredential = await google({ sub: 'g-1', email: 'four@example.com', name: '小四' });
    if (first === 'google') assert.equal((await app.call('POST', '/api/session', { as: 'phone', body: { credential: googleCredential } })).data.isNew, true);
    else assert.equal(await go(app, 'phone', { sub: `${first}-1`, name: '林小四' }, false, undefined, first), 'new', first);
    const { id } = await me(app, 'phone');
    for (const way of WAYS.filter(way => way !== first)) {
      if (way === 'google') assert.equal((await app.call('POST', '/api/session/google', { as: 'phone', body: { credential: googleCredential } })).status, 200, `${first} 連結 Google`);
      else assert.equal(await go(app, 'phone', { sub: `${way}-1` }, true, undefined, way), `linked:${way}`);
    }
    assert.deepEqual((await me(app, 'phone')).logins, WAYS);
    assert.equal((await me(app, 'phone')).email, 'four@example.com');
    for (const way of WAYS) {
      if (way === 'google') await app.call('POST', '/api/session', { as: `用${way}`, body: { credential: googleCredential } });
      else assert.equal(await go(app, `用${way}`, { sub: `${way}-1` }, false, undefined, way), 'ok');
      assert.equal((await me(app, `用${way}`)).id, id, `從 ${first} 開始，用 ${way} 登入`);
    }
    assert.equal(app.db.rows('SELECT id FROM users').length, 1);
    assert.equal(app.central.rows('SELECT id FROM users').length, 1);
  }
});

test('LINE、Apple：新會員、取消、重複連結、假憑證、連不上', async () => {
  for (const [way, cancelled, wait] of [['line', '沒有連結 LINE', '暫時不能用 LINE 登入，請等一下再試'], ['apple', '沒有連結 Apple', '暫時不能用 Apple 登入，請等一下再試']] as const) {
    const app = await ready();
    await app.member({ id: 'amy' });
    await app.member({ id: 'bob' });
    const run = (as: string, person: LoginPerson | null, link = false, error?: string) => go(app, as, person, link, error, way);
    assert.equal(await run('one', { sub: 'U1', name: '林小寰' }), 'new');
    assert.equal(await run('two', { sub: 'U2' }), 'new');
    assert.deepEqual([(await me(app, 'one')).name, (await me(app, 'two')).name, (await me(app, 'two')).email], ['林小寰', `${way === 'line' ? 'LINE' : 'Apple'} 會員`, '']);
    assert.equal(await run('phone', null), '已經取消，沒有登入');
    assert.ok((await run('amy', null, true))!.endsWith(cancelled));
    assert.equal(await run('amy', { sub: 'U3' }, true), `linked:${way}`);
    assert.match((await run('bob', { sub: 'U3' }, true))!, /兩個帳號都有正式資料/);
    assert.match((await run('amy', { sub: 'U4' }, true))!, /已經連結了另一個/);
    assert.equal((await me(app, 'bob')).id, 'bob', '還是登入著');
    for (const bad of [{ claims: { nonce: 'x' } }, { claims: { aud: 'other' } }, { claims: { iss: 'https://evil.example' } }, { claims: { exp: 1000 } }, { claims: {}, forged: true }]) {
      Object.assign(center, bad);
      assert.match((await run('thief', { sub: 'U3' }))!, /驗證失敗/, `${way} ${JSON.stringify(bad)}`);
    }
    Object.assign(center, { claims: {}, forged: false });
    const { data: { url } } = await begin(app, 'amy', true, way), back = center.approve(url, { sub: 'U3' });
    center.down = 503;
    assert.equal(result(await comeBack(app, 'amy', back)), wait);
    center.down = null;
    assert.equal((await me(app, 'amy')).id, 'amy');
    app.env.LINE_CHANNEL_SECRET = 'wrong'; app.env.APPLE_KEY_ID = 'wrong';
    const { error } = console; let logged = ''; console.error = (...text) => { logged += text.join(' '); };
    try { assert.equal(await run('phone', { sub: 'U3' }), wait, '金鑰設定錯了'); } finally { console.error = error; }
    assert.equal(logged, `login misconfigured ${way}`, '紀錄裡沒有登入碼和密碼');
  }
});

test('連結 Google：是別人的、Email 是別人的、和原本登記的不同，都拒絕而且說清楚', async () => {
  const app = await ready();
  await app.member({ id: 'amy' });
  await app.member({ id: 'bob' });
  const link = async (as: string, sub: string, email: string) => app.call('POST', '/api/session/google', { as, body: { credential: await google({ sub, email }) } });
  assert.equal((await link('guest', 'g-1', 'amy@example.com')).status, 401);
  assert.equal(await go(app, 'new', { sub: 'U1', name: '林小寰' }, false, undefined, 'line'), 'new');
  assert.match((await link('amy', 'g-1', 'else@example.com')).data.error, /登記的是另一個 Email/);
  assert.equal((await link('amy', 'g-1', 'amy@example.com')).status, 200);
  assert.match((await link('amy', 'g-2', 'amy@example.com')).data.error, /已經連結了另一個 Google 帳號/);
  assert.match((await link('new', 'g-1', 'new@example.com')).data.error, /與原本綁定的不同/);
  assert.match((await link('bob', 'g-1', 'amy@example.com')).data.error, /兩個帳號都有正式資料/);
  assert.equal((await link('new', 'g-3', 'new@example.com')).status, 200);
  assert.deepEqual([(await me(app, 'new')).email, (await me(app, 'new')).logins], ['new@example.com', ['google', 'line']]);
});

const offer = async (app: TestApp, as: string) => (await app.call('GET', '/api/session/merge', { as })).data.offer;
const merge = (app: TestApp, as: string) => app.call('POST', '/api/session/merge', { as });

test('分別用寰宇和 LINE 登入變成兩個帳號：連結時問要不要合併，按了才合併，紀錄全部留著', async () => {
  const app = await ready();
  app.track({ id: 't-1' }); app.track({ id: 't-2' });
  await go(app, 'h', { sub: 'h-1', name: '寰宇的我' });
  const older = (await me(app, 'h')).id;
  app.central.rows('UPDATE users SET createdAt=1 WHERE id=?', older);
  await go(app, 'l', { sub: 'U1', name: 'LINE 的我' }, false, undefined, 'line');
  const newer = (await me(app, 'l')).id;
  const listen = (trackId: string, listener: string, row: object) => app.db.insert('listens', { trackId, listener, position: 10, duration: 100, heard: 10, progress: 10, opens: 1, firstAt: 5, lastAt: 5, ...row });
  listen('t-1', older, { heard: 20, lastAt: 9 }); listen('t-1', newer, { heard: 30, completedAt: 7 }); listen('t-2', newer, {});
  for (const id of [older, newer]) { app.db.insert('listen_days', { listener: id, day: '2026-12-26', seconds: 60 }); app.db.insert('track_likes', { trackId: 't-1', actor: id, createdAt: 1 }); app.db.insert('qa_daily', { identity: `member:${id}`, day: '2026-12-26', used: 1 }); }
  app.db.insert('track_favorites', { trackId: 't-2', userId: newer, createdAt: 1 });
  app.db.insert('comments', { id: 'c-1', trackId: 't-1', authorName: '我', authorId: newer, content: '好', createdAt: 1 });
  app.central.insert('battery_transactions', { id: 'b-1', userId: newer, deltaUnits: 45, balanceAfterUnits: 105, type: 'comment_reward', description: '心得', uniqueKey: `echostars:comment-reward:${newer}:t-1`, trackId: 't-1', createdAt: Date.now() });
  app.db.insert('sticker_comment_rewards', { commentId: 'c-1', userId: newer, trackId: 't-1', rewardUnits: 45, kind: 'comment_reward', createdAt: 1 });
  app.central.rows('UPDATE battery_accounts SET balanceUnits=105 WHERE userId=?', newer);
  app.central.rows("UPDATE profiles SET residence='臺中' WHERE userId=?", newer);

  assert.equal(await offer(app, 'h'), null);
  assert.equal(await go(app, 'h', { sub: 'U1' }, true, undefined, 'line'), 'merge');
  const asked = await offer(app, 'h');
  assert.deepEqual([asked.way, asked.keep.name, asked.keep.logins, asked.gone.name, asked.gone.batteries, asked.gone.listens, asked.moving], ['line', '寰宇的我', ['hglobal'], 'LINE 的我', 10.5, 2, 4.5]);
  assert.equal(app.db.rows('SELECT id FROM users').length, 2, '還沒按同意，什麼都不動');
  assert.equal((await merge(app, 'h')).status, 200);

  for (const as of ['h', 'l']) assert.equal((await me(app, as)).id, older, '兩邊都還登入著，而且是同一個人');
  const mine = await me(app, 'h');
  assert.deepEqual([mine.logins, mine.name, mine.batteries], [['line', 'hglobal'], '寰宇的我', 10.5], '新會員送的 6 顆只算一次');
  assert.deepEqual(app.db.rows('SELECT trackId,listener,heard,progress,completedAt,opens FROM listens ORDER BY trackId'), [
    { trackId: 't-1', listener: older, heard: 50, progress: 100, completedAt: 7, opens: 2 }, { trackId: 't-2', listener: older, heard: 10, progress: 10, completedAt: null, opens: 1 }]);
  assert.deepEqual(app.db.rows('SELECT listener,seconds FROM listen_days'), [{ listener: older, seconds: 120 }]);
  assert.deepEqual(app.db.rows('SELECT actor FROM track_likes'), [{ actor: older }]);
  assert.deepEqual(app.db.rows('SELECT identity,used FROM qa_daily'), [{ identity: `member:${older}`, used: 2 }]);
  assert.equal(app.db.rows('SELECT authorId FROM comments')[0].authorId, older);
  assert.equal(app.db.rows('SELECT userId FROM track_favorites')[0].userId, older);
  assert.equal(app.central.rows('SELECT residence FROM profiles WHERE userId=?', older)[0].residence, '臺中');
  assert.deepEqual(app.central.rows('SELECT status FROM users WHERE id=?', newer), [{ status: 'merged' }]);
  assert.equal(await go(app, 'new-phone', { sub: 'U1' }, false, undefined, 'line'), 'ok');
  assert.equal((await me(app, 'new-phone')).id, older);
  assert.equal((await merge(app, 'h')).status, 409, '只能合併一次');
  assert.equal(await settleRewards(app.env, (await viewerOf(app.env, older))), 0, '另一個帳號領過的心得獎勵，合併後不會再發一次');
  assert.deepEqual(app.central.rows('SELECT uniqueKey,balanceAfterUnits AS left FROM battery_transactions WHERE userId=? ORDER BY createdAt,id', older), [{ uniqueKey: `global:initial:${older}`, left: 60 }, { uniqueKey: `echostars:comment-reward:${older}:t-1`, left: 105 }]);
  for (const { table, column } of [['auth_sessions', 'userId'], ['member_notifications', 'userId'], ['sticker_unlocks', 'userId']].map(([table, column]) => ({ table, column }))) assert.equal(app.db.rows(`SELECT 1 FROM ${table} WHERE ${column}=?`, newer).length, 0);
});

test('另一個帳號花得比賺得多：留下的帳號電池不會變少', async () => {
  const app = await ready();
  await go(app, 'h', { sub: 'h-1' }); await go(app, 'l', { sub: 'U1' }, false, undefined, 'line');
  const [keep, gone] = [(await me(app, 'h')).id, (await me(app, 'l')).id];
  app.central.rows('UPDATE users SET createdAt=1 WHERE id=?', keep);
  app.central.insert('battery_transactions', { id: 'b-1', userId: gone, deltaUnits: -50, balanceAfterUnits: 10, type: 'track_unlock_cost', description: '解鎖', uniqueKey: `echostars:track-unlock:${gone}:t-1`, createdAt: Date.now() });
  assert.equal(await go(app, 'h', { sub: 'U1' }, true, undefined, 'line'), 'merge');
  assert.equal((await offer(app, 'h')).moving, 0);
  assert.equal((await merge(app, 'h')).status, 200);
  assert.deepEqual([(await me(app, 'h')).id, (await me(app, 'h')).batteries], [keep, 6]);
});

const mailOf = (app: TestApp, sub: string) => app.central.rows('SELECT providerEmail AS email,emailVerified AS verified FROM identities WHERE providerSubject=?', sub)[0];

test('寰宇給的登入信箱只存著聯絡用：不拿來認人、不顯示；換了會更新，沒有給不會清掉', async () => {
  const app = await ready();
  await app.member({ id: 'amy' });
  assert.equal(await go(app, 'x', { sub: 'h-1', email: 'amy@example.com', email_verified: true }), 'new', '信箱一樣也是新的人');
  assert.notEqual((await me(app, 'x')).id, 'amy');
  assert.equal((await me(app, 'x')).email, '');
  assert.deepEqual(mailOf(app, 'h-1'), { email: 'amy@example.com', verified: 1 });
  await go(app, 'x', { sub: 'h-1', email: 'abc@privaterelay.appleid.com' });
  assert.deepEqual(mailOf(app, 'h-1'), { email: 'abc@privaterelay.appleid.com', verified: 0 });
  await go(app, 'x', { sub: 'h-1' }); await go(app, 'x', { sub: 'h-1', email: '壞掉的 信箱' });
  assert.equal(mailOf(app, 'h-1').email, 'abc@privaterelay.appleid.com');
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM users WHERE email='amy@example.com'")[0].n, 1);
  await go(app, 'y', { sub: 'h-2' });
  assert.deepEqual(mailOf(app, 'h-2'), { email: null, verified: 0 });
});

test('以前的編號：只有一個有帳號就直接用那個，現在的編號也連上去', async () => {
  const app = await ready();
  await go(app, 'a', { sub: 'old', name: '小寰' });
  const { id } = await me(app, 'a');
  assert.equal(await go(app, 'b', { sub: 'now', previous_subs: ['old', 'now', 'never', 7, '壞 的'] }), 'ok');
  assert.deepEqual([(await me(app, 'b')).id, (await me(app, 'b')).logins], [id, ['hglobal']]);
  assert.deepEqual(new Set(links(app).map(([sub]: any) => sub)), new Set(['old', 'now']));
  assert.equal(await go(app, 'c', { sub: 'now' }), 'ok');
  assert.equal((await me(app, 'c')).id, id, '之後沒有給以前的編號，也是同一個人');
  // 沒有給以前的編號，就還是不同的人；欄位格式不對當作沒有
  assert.equal(await go(app, 'd', { sub: 'z', previous_subs: 'old' }), 'new');
  // 正在連結：以前的編號是自己的，現在的也連得上
  await go(app, 'e', { sub: 'e-old' });
  assert.equal(await go(app, 'e', { sub: 'e-now', previous_subs: ['e-old'] }, true), 'linked:hglobal');
  assert.match((await go(app, 'e', { sub: 'e-other' }, true))!, /不能再連第二個/);
});

test('以前的編號：兩個都有帳號就登入現在的，再問要不要合併；先不要就不動，同意才合併並留下紀錄', async () => {
  const app = await ready();
  await go(app, 'n', { sub: 'now', name: '現在' }); await go(app, 'o', { sub: 'old', name: '以前' });
  const [now, old] = [(await me(app, 'n')).id, (await me(app, 'o')).id];
  app.central.rows('UPDATE users SET createdAt=1 WHERE id=?', now);
  app.track({ id: 't-1' });
  app.db.insert('listens', { trackId: 't-1', listener: old, position: 10, duration: 100, heard: 10, progress: 10, opens: 1, firstAt: 5, lastAt: 5 });
  const person = { sub: 'now', previous_subs: ['old'] };
  assert.equal(await go(app, 'p', person), 'ok:merge');
  assert.equal((await me(app, 'p')).id, now);
  const asked = await offer(app, 'p');
  assert.deepEqual([asked.confirmed, asked.keep.name, asked.gone.name], [true, '現在', '以前']);
  await app.call('DELETE', '/api/session/merge', { as: 'p' });
  assert.deepEqual([(await me(app, 'p')).id, (await merge(app, 'p')).status, app.db.rows('SELECT id FROM users').length], [now, 409, 2]);

  assert.equal(await go(app, 'p', person), 'ok:merge');
  const put = app.backups.put; app.backups.put = async () => { throw new Error('r2'); };
  const { error } = console; console.error = () => {};
  try { assert.equal((await merge(app, 'p')).status, 500); } finally { app.backups.put = put; console.error = error; }
  assert.equal(app.db.rows('SELECT listener FROM listens')[0].listener, old, '紀錄存不成就不合併');
  assert.equal((await merge(app, 'p')).status, 200);
  assert.equal(app.db.rows('SELECT listener FROM listens')[0].listener, now);
  assert.deepEqual(links(app).map(([, user]: any) => user), [now, now]);
  assert.equal(await go(app, 'q', person), 'ok', '合併過就不再問');
  const [key] = [...app.backups.files.keys()].filter(key => key.startsWith('echo-merges/'));
  const text = new TextDecoder().decode(app.backups.files.get(key)!.bytes), saved = JSON.parse(text);
  assert.deepEqual([saved.gone.id, saved.keep.id, saved.gone.local.listens[0].trackId, saved.gone.central.identities[0].providerSubject, saved.gone.central.profiles[0].name], [old, now, 't-1', 'old', '以前']);
  assert.ok(!text.includes('tokenHash'), '不存登入狀態');
});

test('以前的編號：不能合併也照樣登入，並說明原因；沒有會員中心確認，不同編號不能合併', async () => {
  const app = await ready();
  for (const id of ['amy', 'bob']) { await app.member({ id }); await go(app, id, { sub: `h-${id}` }, true); }
  assert.match((await go(app, 'p', { sub: 'h-amy', previous_subs: ['h-bob'] }))!, /^ok:.*兩個帳號都有正式資料/);
  assert.equal((await me(app, 'p')).id, 'amy');
  app.db.rows("UPDATE users SET isBlocked=1 WHERE id='bob'");
  assert.equal(await go(app, 'p', { sub: 'h-amy', previous_subs: ['h-bob'] }), 'ok');
  // 沒有會員中心確認，兩個不同的寰宇編號不能合併
  await go(app, 'x', { sub: 'x-1' }); await go(app, 'y', { sub: 'y-1' });
  assert.match((await go(app, 'x', { sub: 'y-1' }, true))!, /不同的寰宇帳號/);
  assert.equal(await go(app, 'x', { sub: 'y-1', previous_subs: ['x-1'] }, true), 'merge');
  assert.equal((await offer(app, 'x')).confirmed, true);
});

test('正式的帳號一定留著：從新帳號連結 Google 或原本的寰宇，都併進原本的，電池、獎銜不變', async () => {
  const app = await ready();
  await app.member({ id: 'boss', role: '超級管理員', rank: '鑽石', batteries: 50 });
  const credential = await google({ sub: 'g-1', email: 'boss@example.com' });
  await app.call('POST', '/api/session', { as: 'pc', body: { credential } });
  await go(app, 'phone', { sub: 'h-1', name: '新的' });
  const { data, status } = await app.call('POST', '/api/session/google', { as: 'phone', body: { credential } });
  assert.deepEqual([status, data.merge], [200, true]);
  assert.deepEqual([(await offer(app, 'phone')).keep.name, (await offer(app, 'phone')).moving], ['boss', 0]);
  assert.equal((await merge(app, 'phone')).status, 200);
  const mine = await me(app, 'phone');
  assert.deepEqual([mine.id, mine.role, mine.rank, mine.batteries, mine.logins, mine.email], ['boss', 'owner', '鑽石', 50, ['google', 'hglobal'], 'boss@example.com']);
  await go(app, 'pad', { sub: 'U1' }, false, undefined, 'line');
  assert.equal(await go(app, 'boss', { sub: 'U1' }, true, undefined, 'line'), 'merge');
  assert.equal((await merge(app, 'boss')).status, 200);
  assert.deepEqual([(await me(app, 'pad')).id, (await me(app, 'pad')).logins], ['boss', ['google', 'line', 'hglobal']]);
});

test('合併：先不要就不動；別人拿不到；過期、停用、同一種連了兩個都擋下；中途斷線可以重來', async () => {
  const app = await ready();
  await go(app, 'h', { sub: 'h-1' });
  await go(app, 'l', { sub: 'U1' }, false, undefined, 'line');
  const ask = () => go(app, 'h', { sub: 'U1' }, true, undefined, 'line');
  assert.equal((await app.call('GET', '/api/session/merge', { as: 'nobody' })).status, 401);
  assert.equal(await ask(), 'merge');
  assert.equal((await app.call('DELETE', '/api/session/merge', { as: 'h' })).status, 200);
  assert.deepEqual([await offer(app, 'h'), (await merge(app, 'h')).status], [null, 409]);
  // 問到一半登出、換另一個人登入：不可以合併到那個人
  assert.equal(await ask(), 'merge');
  await app.call('DELETE', '/api/session', { as: 'h' });
  await go(app, 'h', { sub: 'h-2' });
  assert.deepEqual([await offer(app, 'h'), (await merge(app, 'h')).status], [null, 409]);
  await go(app, 'h', { sub: 'h-1' });
  assert.equal(await ask(), 'merge');
  app.db.rows('UPDATE auth_sessions SET expiresAt=1 WHERE expiresAt<?', Date.now() + 3600_000);
  assert.equal((await merge(app, 'h')).status, 409, '過期');
  // 中央資料庫斷線：兩個帳號都還在，再按一次就完成
  assert.equal(await ask(), 'merge');
  const real = app.central.batch.bind(app.central), { error } = console; console.error = () => {};
  app.central.batch = async (statements: any[]) => { if (statements.some(({ sql }) => sql.includes("status='merged'"))) throw new Error('network'); return real(statements); };
  try { assert.equal((await merge(app, 'h')).status, 500); } finally { app.central.batch = real; console.error = error; }
  assert.equal(await go(app, 'h', { sub: 'h-1' }), 'ok');
  assert.equal(await ask(), 'merge');
  assert.equal((await merge(app, 'h')).status, 200);
  assert.deepEqual((await me(app, 'h')).logins, ['line', 'hglobal']);
  assert.equal((await me(app, 'h')).batteries, 6);
  // 另一個帳號也連了不同的 LINE
  await go(app, 'x', { sub: 'h-2' });
  assert.equal(await go(app, 'x', { sub: 'U2' }, true, undefined, 'line'), 'linked:line');
  assert.match((await go(app, 'x', { sub: 'U1' }, true, undefined, 'line'))!, /不同的 LINE 帳號/);
  app.db.rows('UPDATE users SET isBlocked=1 WHERE id=?', (await me(app, 'h')).id);
  await go(app, 'y', { sub: 'a-1' }, false, undefined, 'apple');
  assert.match((await go(app, 'y', { sub: 'U1' }, true, undefined, 'line'))!, /停用/);
});

test('iPhone 連結 Google 會整頁跳轉：回來時連到原本登入的人；沒有要連結就照常登入', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  const post = async (as: string, sub: string, email: string) => {
    const form = new FormData(); form.set('g_csrf_token', 't'); form.set('credential', await google({ sub, email }));
    // 從 Google 送過來的請求只看得到 SameSite=None 的 Cookie，看不到登入狀態
    const mark = marked ? '; __Host-echo_link=1' : '';
    return app.call('POST', '/', { as, body: form, headers: { Origin: 'https://accounts.google.com', Cookie: `g_csrf_token=t${mark}` } });
  };
  let marked = false;
  const start = await app.call('POST', '/api/session/google/start', { as: 'amy' });
  assert.match(start.headers.get('Set-Cookie')!, /^__Host-echo_link=1; .*Secure; SameSite=None$/);
  marked = true;
  const back = await post('amy', 'g-amy', 'amy@example.com');
  assert.equal(back.headers.get('Location'), '/auth/google');
  assert.equal(result(await app.call('GET', '/auth/google', { as: 'amy' })), 'linked:google');
  assert.deepEqual((await me(app, 'amy')).logins, ['google']);
  assert.match(result(await app.call('GET', '/auth/google', { as: 'amy' }))!, /逾時/, '只能用一次');
  await post('phone', 'g-amy', 'amy@example.com');
  assert.equal(result(await app.call('GET', '/auth/google', { as: 'phone' })), 'ok', '沒有人登入著，就是一般登入');
  marked = false;
  assert.equal(result(await post('pad', 'g-amy', 'amy@example.com')), 'ok');
});

test('紀錄裡不留網址後面的參數（登入碼）', () => {
  assert.match(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /\[observability\][^[]*redact_query_string = true/);
});
