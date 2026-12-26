import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { beforeEach } from 'node:test';
import { HGLOBAL_LINKED } from '../app/shared/hglobal';
import { testApp, type TestApp } from './support/app';
import { fakeGoogle } from './support/google';
import { fakeHglobal, type HglobalPerson } from './support/hglobal';

const google = await fakeGoogle();
const center = await fakeHglobal(); // 公鑰會被記住，所以整個檔案共用一個
beforeEach(() => Object.assign(center, { down: null, broken: '', claims: {}, forged: false, calls: [] }));

const begin = (app: TestApp, as: string, link = false) => app.call('POST', '/api/session/hglobal', { as, body: { link } });
const result = (response: { headers: Headers }) => new URL(response.headers.get('Location')!, 'https://x').searchParams.get('login');
async function go(app: TestApp, as: string, person: HglobalPerson | null, link = false, error?: string) {
  const { data, status } = await begin(app, as, link);
  assert.equal(status, 200, JSON.stringify(data));
  const back = await app.call('GET', center.approve(data.url, person, error), { as });
  assert.equal(back.status, 303);
  return result(back);
}
const me = async (app: TestApp, as: string) => (await app.call('GET', '/api/session', { as })).data.me;
const links = (app: TestApp) => app.central.rows("SELECT providerSubject,userId FROM identities WHERE provider='hglobal' ORDER BY createdAt,providerSubject").map((row: any) => [row.providerSubject, row.userId]);

test('前往會員中心的網址照說明：代號、轉回網址、PKCE，每次都是新的', async () => {
  const app = await testApp();
  const first = await begin(app, 'phone'), query = new URL(first.data.url).searchParams;
  assert.ok(first.data.url.startsWith('https://id.hglobal1985.com/oauth/authorize?'));
  assert.deepEqual(['client_id', 'redirect_uri', 'response_type', 'scope', 'code_challenge_method'].map(key => query.get(key)), ['echo', 'https://echo.starry.phd/auth/hglobal', 'code', 'openid profile', 'S256']);
  const next = new URL((await begin(app, 'phone')).data.url).searchParams;
  for (const key of ['state', 'nonce', 'code_challenge']) assert.ok(query.get(key)!.length >= 40 && query.get(key) !== next.get(key), key);
  assert.match(first.headers.get('Set-Cookie')!, /^__Host-echo_hglobal=.+Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
});

test('兩位新會員先後登入：各自一個帳號，看不到代用信箱', async () => {
  const app = await testApp();
  await app.member({ id: 'boss', role: '超級管理員' });
  assert.equal(await go(app, 'phone', { sub: 'h-1', name: '林小寰', picture: 'https://id.hglobal1985.com/p/1.jpg' }), 'new');
  assert.equal(await go(app, 'laptop', { sub: 'h-2' }), 'new');
  const [one, two] = [await me(app, 'phone'), await me(app, 'laptop')];
  assert.deepEqual([one.name, one.avatar, one.email, one.hglobalLinked], ['林小寰', 'https://id.hglobal1985.com/p/1.jpg', '', true]);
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
  assert.equal((await me(app, 'amy')).hglobalLinked, false);
  assert.equal(await go(app, 'amy', { sub: 'h-amy', name: '艾小姐', picture: 'https://id.hglobal1985.com/p/a.jpg' }, true), 'linked');
  assert.deepEqual([(await me(app, 'amy')).name, (await me(app, 'amy')).hglobalLinked], ['小艾', true], '名字照原本的');
  assert.equal(await go(app, 'phone', { sub: 'h-amy' }), 'ok');
  assert.deepEqual([(await me(app, 'phone')).id, (await me(app, 'phone')).batteries], ['amy', 5]);
  const { data } = await app.call('POST', '/api/session', { as: 'pc', body: { credential: await google({ sub: 'g-amy', email: 'amy@example.com' }) } });
  assert.equal(data.me.id, 'amy', '原本的 Google 登入照舊');
});

test('一個寰宇編號只能連到一位會員，不會改連；一位會員也只能連一個編號', async () => {
  const app = await testApp();
  await app.member({ id: 'amy' });
  await app.member({ id: 'bob' });
  assert.equal(await go(app, 'amy', { sub: 'h-1' }, true), 'linked');
  assert.match((await go(app, 'bob', { sub: 'h-1' }, true))!, /已經連到另一位會員/);
  assert.match((await go(app, 'amy', { sub: 'h-9' }, true))!, /已經連結了另一個寰宇帳號/);
  assert.equal(await go(app, 'amy', { sub: 'h-1' }, true), 'linked', '同一個人重複連結沒關係');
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
    assert.equal(result(await app.call('GET', back, { as: 'phone' })), wait, '到了會員中心以後才連不上');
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
  assert.match(result(await app.call('GET', back, { as: 'thief' }))!, /逾時/);
  assert.match(result(await app.call('GET', back.replace(/state=[^&]+/, 'state=x'), { as: 'phone' }))!, /逾時/);
  assert.match(result(await app.call('GET', back, { as: 'phone' }))!, /逾時/, '試過一次就作廢');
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
  assert.match(result(await app.call('GET', center.approve(url, { sub: 'h-1' }), { as: 'amy' }))!, /先用原本的方式登入/);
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

test('查有沒有連結只讀這位會員的那幾列，不會讀所有寰宇會員', async () => {
  const app = await testApp();
  const [step] = app.central.sqlite.prepare(`EXPLAIN QUERY PLAN ${HGLOBAL_LINKED}`).all() as any[];
  assert.match(step.detail, /identities_user \(userId=\?\)/);
});

test('紀錄裡不留網址後面的參數（登入碼）', () => {
  assert.match(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /\[observability\][^[]*redact_query_string = true/);
});
