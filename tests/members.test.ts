import assert from 'node:assert/strict';
import test from 'node:test';
import { testApp, type TestApp } from './support/app';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const photo = (bytes: Uint8Array, name = 'a.png') => { const form = new FormData(); form.set('file', new File([bytes as BlobPart], name, { type: 'image/png' })); return form; };
const save = (app: TestApp, as: string, values: Record<string, string>) => app.call('PUT', '/api/me/profile', { as, body: { values } });
const profileOf = (app: TestApp, id: string) => app.central.rows('SELECT * FROM profiles WHERE userId=?', id)[0];
const COMPLETE = {
  name: '王小銀', amwayId: '1234567', residence: '臺北', center: '台中', rank: '銀章', joinReason: '事業', stayReason: '助人', birthday: '1990-05-15', sponsor: '李大華', platinumUpline: '陳白金', diamondUpline: '杜杜龍'
};

test('基本資料：欄位與選項以中央資料庫為準，沒有設定時用後備', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章' });
  const fallback = await app.call('GET', '/api/me/profile', { as: 'silver' });
  assert.equal(fallback.status, 200);
  assert.equal(fallback.data.fields.length, 13);
  assert.equal(fallback.data.editsLeft, 5);
  assert.equal(fallback.data.values.rank, '銀章');

  app.central.insert('profile_field_schema', { fieldKey: 'name', label: '暱稱', maxLength: 5, required: 1, sortOrder: 1 });
  app.central.insert('profile_field_schema', { fieldKey: 'residence', label: '住哪', inputType: 'select', optionCategory: 'city', sortOrder: 2 });
  app.central.insert('profile_field_schema', { fieldKey: 'hobby', label: '興趣', storageMode: 'extension', maxLength: 10, sortOrder: 3, validationJson: '{"pattern":"^[^0-9]+$"}' });
  app.central.insert('profile_field_schema', { fieldKey: 'secret', label: '不給改', userEditable: 0, sortOrder: 4 });
  app.central.insert('profile_option_values', { category: 'city', value: '火星', sortOrder: 1, updatedAt: 1 });
  const central = await app.call('GET', '/api/me/profile', { as: 'silver' });
  assert.deepEqual(central.data.fields.map((field: any) => field.key), ['name', 'residence', 'hobby']);
  assert.deepEqual(central.data.fields[1].options, ['火星']);
  assert.equal((await save(app, 'silver', { residence: '臺北' })).status, 400);
  assert.equal((await save(app, 'silver', { name: '這個名字太長了' })).status, 400);
  assert.equal((await save(app, 'silver', { name: '' })).data.error, '請填寫暱稱');
  assert.equal((await save(app, 'silver', { hobby: '123' })).status, 400);
  assert.equal((await save(app, 'silver', { residence: '火星', hobby: '爬山', secret: 'x' })).status, 200);
  assert.equal(profileOf(app, 'silver').residence, '火星');
  assert.equal(app.central.rows('SELECT value FROM profile_extension_values')[0].value, '爬山');
  assert.deepEqual(app.central.rows('SELECT fieldName FROM profile_audit_logs ORDER BY fieldName').map(row => row.fieldName), ['hobby', 'residence']);
});

test('舊資料裡已經不在選單的選項，沒改到就不會擋住存檔；日期要真的存在', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章' });
  app.central.sqlite.exec("UPDATE profiles SET center='很久以前的中心' WHERE userId='silver'");
  assert.equal((await save(app, 'silver', { center: '很久以前的中心', motto: '努力\n再努力' })).status, 200);
  assert.equal(profileOf(app, 'silver').motto, '努力\n再努力');
  for (const birthday of ['2023-02-30', '1800-01-01', '2999-01-01', '1990/05/15']) assert.equal((await save(app, 'silver', { birthday })).status, 400, birthday);
  assert.equal((await save(app, 'silver', { birthday: '1990-05-15' })).status, 200);
  assert.deepEqual((({ zodiac, talentNumber, lifeNumber }) => ({ zodiac, talentNumber, lifeNumber }))(profileOf(app, 'silver')), { zodiac: '金牛座', talentNumber: 30, lifeNumber: 3 });
});

test('桌面 App：帳號記下用過的蘋果裝置，重複告知不會多寫，訪客不能記', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章' });
  const known = async () => (await app.call('GET', '/api/session', { as: 'silver' })).data.me.homeApps;
  const tell = (device: string, as?: string) => app.call('POST', '/api/me/home-app', { as, body: { device } });
  assert.deepEqual(await known(), []);
  for (const device of ['ipad', 'iphone', 'iphone']) assert.ok((await tell(device, 'silver')).status < 300);
  assert.deepEqual(await known(), ['iphone', 'ipad']);
  assert.equal(app.db.rows("SELECT homeApps FROM users WHERE id='silver'")[0].homeApps, 'ipad,iphone');
  assert.equal((await tell('android', 'silver')).status, 400);
  assert.equal((await tell('iphone')).status, 401);
});

test('改獎銜：立刻變成待審核，原本聽得到的錄音馬上聽不到', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章' });
  await app.member({ id: 'owner', rank: '鑽石級以上', role: '超級管理員' });
  app.track({ id: 't1', requiredRank: '銀章' });
  assert.equal((await app.call('POST', '/api/tracks/t1/play', { as: 'silver' })).status, 200);
  const saved = await save(app, 'silver', { rank: '鑽石級以上' });
  assert.equal(saved.data.rankPending, true);
  const me = (await app.call('GET', '/api/session', { as: 'silver' })).data.me;
  assert.deepEqual([me.rank, me.claimedRank, me.rankStatus], ['無', '鑽石級以上', 'pending']);
  assert.equal((await app.call('POST', '/api/tracks/t1/play', { as: 'silver' })).status, 403);
  assert.deepEqual([profileOf(app, 'silver').rankAuditStatus, profileOf(app, 'silver').rankAuditType], ['pending', 'rank_change']);
  assert.equal((await app.call('GET', '/api/batteries/targets', { as: 'silver' })).status, 403);

  await save(app, 'owner', { rank: '白金' });
  assert.deepEqual([profileOf(app, 'owner').rankApproved, profileOf(app, 'owner').approvedRank], [1, '白金']);
});

test('每月最多改 5 次；同時送出不會多用，沒有改變或存檔失敗不算次數，下個月重新計算', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章' });
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上' });
  await save(app, 'silver', { name: 'silver' });
  await save(app, 'silver', { center: '不存在' });
  assert.equal((await app.call('GET', '/api/me/profile', { as: 'silver' })).data.editsLeft, 5);
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => save(app, 'silver', { motto: `第 ${i} 次` })));
  assert.equal(results.filter(({ status }) => status === 200).length, 5);
  assert.equal(results.filter(({ status, data }) => status === 429 && data.code === 'MONTHLY_LIMIT').length, 3);
  app.db.sqlite.exec("UPDATE users SET profileEditMonth='2020-01' WHERE id='silver'");
  assert.equal((await save(app, 'silver', { motto: '新的月份' })).status, 200);
  for (let i = 0; i < 7; i += 1) assert.equal((await save(app, 'owner', { motto: `無限 ${i}` })).status, 200);
});

test('資料填完整送一次獎勵：重複存檔、同時送出都只發一次；審核中不加倍', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章', batteries: 6 });
  await app.call('POST', '/api/me/avatar', { as: 'silver', body: photo(PNG) });
  const { sponsor, ...rest } = COMPLETE;
  assert.deepEqual((await save(app, 'silver', rest)).data, { reward: 0, missing: ['推薦人'], rankPending: false });
  const both = await Promise.all([save(app, 'silver', { sponsor }), save(app, 'silver', { sponsor })]);
  assert.deepEqual(both.map(({ data }) => data.reward).sort(), [0, 1]);
  await save(app, 'silver', { motto: '再改一次' });
  assert.deepEqual(app.central.rows("SELECT deltaUnits,uniqueKey FROM battery_transactions WHERE type='profile_reward'"), [{ deltaUnits: 10, uniqueKey: 'echostars:profile-complete:silver' }]);
  assert.deepEqual((await app.call('GET', '/api/session', { as: 'silver' })).data.me.missingProfile, []);

  await app.member({ id: 'boss', rank: '白金' });
  await app.call('POST', '/api/me/avatar', { as: 'boss', body: photo(PNG) });
  assert.equal((await save(app, 'boss', { ...COMPLETE, amwayId: '7654321', rank: '翡翠' })).data.reward, 1);
});

test('頭像：真的是圖片才收，存完整網址，每月 5 次，可以改回 Google 頭像', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章' });
  assert.equal((await app.call('POST', '/api/me/avatar', { as: 'silver', body: photo(new TextEncoder().encode('<script>alert(1)</script>')) })).status, 400);
  assert.equal((await app.call('POST', '/api/me/avatar', { as: 'silver', body: photo(new Uint8Array(2_000_001).fill(1)) })).status, 413);
  assert.equal((await app.call('POST', '/api/me/avatar', { as: 'silver' })).status, 400);
  assert.equal((await app.call('POST', '/api/me/avatar', { as: 'silver', body: photo(PNG, '../../evil.html') })).status, 200);
  const { avatar } = profileOf(app, 'silver');
  assert.match(avatar, /^https:\/\/echo\.starry\.phd\/media\/upload\/[0-9a-f-]{36}\.png$/);
  const served = await app.call('GET', new URL(avatar).pathname);
  assert.deepEqual([served.status, served.headers.get('Content-Type')], [200, 'image/png']);
  assert.equal((await app.call('DELETE', '/api/me/avatar', { as: 'silver' })).status, 409);
  app.central.sqlite.exec("UPDATE profiles SET googleAvatar='https://lh3.googleusercontent.com/a' WHERE userId='silver'");
  assert.equal((await app.call('GET', '/api/me/profile', { as: 'silver' })).data.canResetAvatar, true);
  assert.equal((await app.call('DELETE', '/api/me/avatar', { as: 'silver' })).status, 200);
  assert.equal(profileOf(app, 'silver').avatar, 'https://lh3.googleusercontent.com/a');
  const more = await Promise.all(Array.from({ length: 6 }, () => app.call('POST', '/api/me/avatar', { as: 'silver', body: photo(PNG) })));
  assert.equal(more.filter(({ status }) => status === 200).length, 4);
});

test('直銷商編號：格式、重複、第三人，錯誤訊息不透露對方是誰', async () => {
  const app = await testApp();
  for (const id of ['a', 'b', 'c']) await app.member({ id, name: `會員${id}`, rank: '銀章' });
  assert.equal((await save(app, 'a', { amwayId: 'ABC' })).status, 400);
  assert.equal((await save(app, 'a', { amwayId: 'n1234567' })).status, 400);
  assert.equal((await save(app, 'a', { amwayId: '111' })).status, 200);
  const duplicate = await save(app, 'b', { amwayId: '111', motto: '一起存' });
  assert.deepEqual([duplicate.status, duplicate.data.code], [409, 'SPOUSE_CONFIRM']);
  assert.ok(!JSON.stringify(duplicate.data).includes('會員a'));
  assert.equal(profileOf(app, 'b').motto, null);
  app.central.sqlite.exec("UPDATE profiles SET amwayId='111' WHERE userId='c'");
  assert.equal((await save(app, 'b', { amwayId: '111' })).data.code, undefined);
});

test('夫妻共同經營：要對方在自己的帳號確認才生效，確認後編號不能單獨改', async () => {
  const app = await testApp();
  for (const id of ['a', 'b', 'c']) await app.member({ id, name: `會員${id}`, rank: '銀章' });
  await save(app, 'a', { amwayId: '111' });
  await save(app, 'b', { amwayId: '222' });
  const request = (as: string, dealerId = '111') => app.call('POST', '/api/team/spouse', { as, body: { dealerId } });
  assert.equal((await request('b', '999')).status, 409);
  assert.equal((await request('b')).status, 200);
  assert.equal(profileOf(app, 'b').amwayId, '222');
  assert.deepEqual((await app.call('GET', '/api/team', { as: 'b' })).data.spouse, { status: 'sent', person: null });
  assert.equal((await app.call('GET', '/api/team', { as: 'a' })).data.spouse.person.name, '會員b');
  assert.equal(app.db.rows("SELECT link FROM member_notifications WHERE userId='a'")[0].link, '/me/team');

  assert.equal((await app.call('PUT', '/api/team/spouse', { as: 'b', body: { accept: true } })).status, 404, '不能自己確認自己的邀請');
  assert.equal((await app.call('PUT', '/api/team/spouse', { as: 'c', body: { accept: true } })).status, 404);
  assert.equal((await request('c')).status, 409, '對方已經有等待確認的邀請');
  assert.equal((await save(app, 'a', { amwayId: '333' })).data.code, 'SPOUSE_LINKED');

  const answers = await Promise.all([1, 2].map(() => app.call('PUT', '/api/team/spouse', { as: 'a', body: { accept: true } })));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 404]);
  assert.equal(profileOf(app, 'b').amwayId, '111');
  assert.equal(app.central.rows("SELECT status FROM spouse_links")[0].status, 'active');
  assert.equal((await save(app, 'b', { amwayId: '444' })).status, 409);

  const unlink = await Promise.all([1, 2].map(() => app.call('POST', '/api/team/spouse/unlink', { as: 'b', body: { keep: 'partner' } })));
  assert.deepEqual(unlink.map(({ status }) => status).sort(), [200, 404]);
  assert.equal(profileOf(app, 'a').amwayId, '111');
  assert.match(profileOf(app, 'b').amwayId, /^n\d{7}$/);
  assert.equal(app.central.rows('SELECT number FROM non_distributor_ids')[0].number, profileOf(app, 'b').amwayId);
  assert.equal(app.central.rows('SELECT COUNT(*) AS n FROM spouse_slots')[0].n, 0);
  assert.equal((await app.call('GET', '/api/team', { as: 'a' })).data.spouse, null);
});

test('夫妻邀請可以拒絕、取消；互相同時邀請只會成立一個', async () => {
  const app = await testApp();
  for (const id of ['a', 'b']) { await app.member({ id, rank: '銀章' }); await save(app, id, { amwayId: id === 'a' ? '111' : '222' }); }
  const request = (as: string, dealerId: string) => app.call('POST', '/api/team/spouse', { as, body: { dealerId } });
  const both = await Promise.all([request('a', '222'), request('b', '111')]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [200, 409]);
  const [asker, other] = both[0].status === 200 ? ['a', 'b'] : ['b', 'a'];
  assert.equal((await app.call('DELETE', '/api/team/spouse', { as: other })).status, 404);
  assert.equal((await app.call('DELETE', '/api/team/spouse', { as: asker })).status, 200);
  await request('b', '111');
  assert.equal((await app.call('PUT', '/api/team/spouse', { as: 'a', body: { accept: false } })).status, 200);
  assert.equal(app.central.rows('SELECT COUNT(*) AS n FROM spouse_links')[0].n + app.central.rows('SELECT COUNT(*) AS n FROM spouse_slots')[0].n, 0);
  assert.equal(profileOf(app, 'b').amwayId, '222');
});

test('組織：邀請連結不含編號、改不了別人，接受後算進下線；舊連結要登入', async () => {
  const app = await testApp();
  await app.member({ id: 'platinum', name: '陳白金', rank: '白金' });
  await app.member({ id: 'silver', name: '王小銀', rank: '銀章' });
  await app.member({ id: 'pending', rank: '白金', approved: false });
  await save(app, 'platinum', { amwayId: '555' });
  assert.equal((await app.call('GET', '/api/team', { as: 'silver' })).data.leader, null);
  assert.equal((await app.call('GET', '/api/team', { as: 'pending' })).data.leader, null);
  const { leader } = (await app.call('GET', '/api/team', { as: 'platinum' })).data;
  assert.equal(leader.kind, 'platinum');
  assert.ok(!leader.inviteUrl.includes('555'));
  const code = leader.inviteUrl.split('/upline/')[1];
  assert.deepEqual((await app.call('GET', `/api/invites/${code}`)).data, { inviter: '陳白金', avatar: '', rank: '白金', kind: 'platinum', current: '' });
  assert.equal((await app.call('GET', `/api/invites/${code.replace('platinum', 'silver')}`)).status, 404);
  assert.equal((await app.call('GET', '/api/invites/555')).status, 401);
  assert.equal((await app.call('GET', '/api/invites/555', { as: 'silver' })).data.inviter, '陳白金');
  assert.equal((await app.call('POST', `/api/invites/${code}`)).status, 401);
  assert.equal((await app.call('POST', `/api/invites/${code}`, { as: 'platinum' })).status, 409);
  assert.equal((await app.call('POST', `/api/invites/${code}`, { as: 'silver' })).status, 200);
  const after = (await app.call('GET', '/api/team', { as: 'platinum' })).data.leader.downlines;
  assert.deepEqual(after, [{ person: { id: 'silver', name: '王小銀', avatar: '', rank: '銀章' }, kinds: ['platinum'] }]);
  // 自己改填別人以後，就離開原本的名單
  await save(app, 'silver', { platinumUpline: '別人' });
  assert.deepEqual((await app.call('GET', '/api/team', { as: 'platinum' })).data.leader.downlines, []);
});

test('下線名單：自己填的姓名（含夫妻寫法）、舊版綁定都算；後台指定過的姓名不會給同名的人', async () => {
  const app = await testApp();
  await app.member({ id: 'platinum', name: '陳白金', rank: '白金' });
  await app.member({ id: 'fake', name: '陳白金', rank: '白金' });
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上' });
  for (const id of ['x', 'y', 'z']) await app.member({ id, rank: '3%' });
  await save(app, 'x', { platinumUpline: '林太太& 陳白金' });
  app.db.insert('organization_groups', { id: 'g', dealerId: '1', createdAt: 1, updatedAt: 1 });
  app.db.insert('organization_members', { groupId: 'g', userId: 'platinum', joinedAt: 1 });
  app.db.insert('upline_bindings', { memberId: 'y', kind: 'platinum', groupId: 'g', createdAt: 1, updatedAt: 1 });
  const list = async (as: string) => (await app.call('GET', '/api/team', { as })).data.leader.downlines.map((row: any) => row.person.id).sort();
  assert.deepEqual(await list('platinum'), ['x', 'y']);
  assert.deepEqual(await list('fake'), ['x']);
  app.db.insert('upline_owners', { kind: 'platinum', name: '陳白金', userId: 'platinum' });
  assert.deepEqual(await list('fake'), []);

  await save(app, 'z', { platinumUpline: '陳百金' });
  assert.equal((await app.call('PUT', '/api/uplines', { as: 'x', body: { kind: 'platinum', names: ['陳百金'], target: '陳白金' } })).status, 403);
  assert.equal((await app.call('PUT', '/api/uplines', { as: 'owner', body: { kind: 'platinum', names: ['陳百金'], target: '陳白金' } })).status, 200);
  assert.deepEqual(await list('platinum'), ['x', 'y', 'z']);
  assert.equal((await app.call('GET', '/api/uplines', { as: 'owner' })).data.uplines.find((row: any) => row.name === '陳白金').members, 1);
  assert.equal((await app.call('PUT', '/api/uplines', { as: 'owner', body: { kind: 'platinum', names: ['陳白金'] } })).status, 200);
  assert.deepEqual(await list('platinum'), ['x', 'y'], '夫妻寫法是另一個名字，不受影響');
});

test('任何會員 API 都不會夾帶別人的 Email、電話、生日、直銷商編號', async () => {
  const app = await testApp();
  const secrets = ['secret@example.com', '0912999888', '1977-07-07', '88887777'];
  await app.member({ id: 'platinum', name: '陳白金', rank: '白金', email: secrets[0], batteries: 100 });
  app.central.sqlite.exec(`UPDATE profiles SET phone='${secrets[1]}',birthday='${secrets[2]}',amwayId='${secrets[3]}' WHERE userId='platinum'`);
  await app.member({ id: 'boss', name: '杜鑽石', rank: '鑽石級以上' });
  await app.member({ id: 'silver', rank: '銀章' });
  await save(app, 'platinum', { diamondUpline: '杜鑽石' });
  await app.call('POST', '/api/team/spouse', { as: 'silver', body: { dealerId: secrets[3] } });
  const code = (await app.call('GET', '/api/team', { as: 'platinum' })).data.leader.inviteUrl.split('/upline/')[1];
  const paths = ['/api/team', '/api/team/upline-names', '/api/me/profile', '/api/batteries', '/api/batteries/history', '/api/batteries/targets', '/api/batteries/rules', '/api/rankings', '/api/rankings/people', `/api/invites/${code}`, `/api/invites/${secrets[3]}`];
  for (const as of ['silver', 'boss', 'guest']) for (const path of paths) {
    const { data } = await app.call('GET', path, { as });
    for (const secret of secrets) assert.ok(!JSON.stringify(data).includes(secret), `${as} ${path} 洩漏 ${secret}`);
  }
});
