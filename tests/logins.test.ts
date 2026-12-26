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
  assert.deepEqual(['client_id', 'redirect_uri', 'response_type', 'scope', 'code_challenge_method'].map(key => query.get(key)), ['echo', 'https://echo.starry.phd/auth/hglobal', 'code', 'openid profile', 'S256']);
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
  assert.match((await go(app, 'bob', { sub: 'h-1' }, true))!, /已經連到另一位會員/);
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
    assert.match((await run('bob', { sub: 'U3' }, true))!, /已經連到另一位會員/);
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
  assert.match((await link('new', 'g-1', 'amy@example.com')).data.error, /已經連到另一位會員/, '不會因為 Email 一樣就合併');
  assert.match((await link('amy', 'g-1', 'else@example.com')).data.error, /登記的是另一個 Email/);
  assert.equal((await link('amy', 'g-1', 'amy@example.com')).status, 200);
  assert.match((await link('amy', 'g-2', 'amy@example.com')).data.error, /已經連結了另一個 Google 帳號/);
  assert.match((await link('new', 'g-1', 'new@example.com')).data.error, /已經連到另一位會員/);
  assert.equal((await link('new', 'g-3', 'new@example.com')).status, 200);
  assert.deepEqual([(await me(app, 'new')).email, (await me(app, 'new')).logins], ['new@example.com', ['google', 'line']]);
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
