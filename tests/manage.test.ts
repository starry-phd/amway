import assert from 'node:assert/strict';
import test from 'node:test';
import { logAdmin } from '../app/server/modules/manage';
import { toCsv } from '../app/shared/manage';
import { taiwanDay } from '../app/shared/time';
import { testApp, type TestApp } from './support/app';

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上', name: '杜杜龍' });
  await app.member({ id: 'auditor', role: '獎銜審核員', rank: '白金', name: '林審核' });
  await app.member({ id: 'mia', rank: '銀章', name: '米亞', batteries: 5 });
  await app.member({ id: 'new', rank: '白金', approved: false, name: '新同學', batteries: 1 });
  for (const [i, name] of ['事業', '營養', '美容'].entries()) app.db.insert('categories', { name, createdAt: i + 1 });
  app.track({ id: 'a', categories: '["事業","營養"]', keywords: '["夢想","目標","夢想家"]', keywordMeta: '{"目標":{"creatorId":"mia"}}' });
  app.track({ id: 'b', categories: '["營養"]', keywords: '["目標"]' });
  app.track({ id: 'c', categories: '["美容"]', keywords: '壞掉的資料', uploaderId: 'mia', uploaderEmail: 'mia@example.com' });
  await app.call('GET', '/api/session', { as: 'mia' });
  return app;
};
const profile = (app: TestApp, id: string) => app.central.rows('SELECT rank,approvedRank,rankApproved,rankAuditStatus,auditedBy FROM profiles WHERE userId=?', id)[0];
const approve = (app: TestApp, as: string, id: string, rank: string, claimed = '白金') => app.call('POST', `/api/manage/ranks/${id}/approve`, { as, body: { claimed, rank } });
const logs = (app: TestApp) => app.db.rows('SELECT actorId,action,target FROM admin_logs ORDER BY createdAt,rowid');

test('核定的是審核員選的獎銜，不是會員自填的；獎勵只發一次並通知本人', async () => {
  const app = await setup();
  const { requests } = (await app.call('GET', '/api/manage/ranks', { as: 'auditor' })).data;
  assert.deepEqual(requests.map((item: any) => [item.person.id, item.claimed, item.mine]), [['new', '白金', false]]);
  const results = await Promise.all([approve(app, 'auditor', 'new', '銀章'), approve(app, 'owner', 'new', '白金')]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409], '兩個人同時審，只有先按的算數');
  await app.central.sqlite.exec("UPDATE profiles SET rank='白金',approvedRank='銀章',rankApproved=0,rankAuditStatus='pending' WHERE userId='new'");
  assert.equal((await approve(app, 'auditor', 'new', '銀章', '翡翠')).data.code, 'STALE', '會員改了申請內容');
  assert.equal((await approve(app, 'auditor', 'new', '銀章')).status, 200);
  assert.deepEqual(profile(app, 'new'), { rank: '銀章', approvedRank: '銀章', rankApproved: 1, rankAuditStatus: 'approved', auditedBy: 'auditor@example.com' });
  assert.equal((await app.call('GET', '/api/session', { as: 'new' })).data.me.rank, '銀章');
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM member_notifications WHERE userId='new' AND type='rank_approved'")[0].n, 2);

  const rewards = () => app.central.rows("SELECT deltaUnits AS units FROM battery_transactions WHERE userId='new' AND type='rank_approval_reward'");
  const before = rewards().length;
  for (let i = 0; i < 2; i += 1) await app.call('PUT', '/api/manage/members/new', { as: 'owner', body: { rank: '白金' } });
  assert.deepEqual(rewards(), [{ units: 1000 }], `原本 ${before} 筆，最後只會有一筆`);
  assert.ok(app.central.rows("SELECT 1 FROM profile_audit_logs WHERE userId='new' AND fieldName='approvedRank' AND newValue='白金'").length);
});

test('退回會恢復成上次核定的獎銜並告訴會員原因；審核員不能審自己', async () => {
  const app = await setup();
  app.central.sqlite.exec("UPDATE profiles SET rank='翡翠',rankApproved=0,rankAuditStatus='pending' WHERE userId IN ('mia','auditor')");
  const reject = (as: string, id: string, reason: string) => app.call('POST', `/api/manage/ranks/${id}/reject`, { as, body: { claimed: '翡翠', reason } });
  assert.equal((await reject('auditor', 'mia', ' ')).status, 400);
  assert.equal((await reject('auditor', 'mia', '請附上證明')).status, 200);
  assert.deepEqual([profile(app, 'mia').rank, profile(app, 'mia').rankApproved, profile(app, 'mia').rankAuditStatus], ['銀章', 1, 'rejected']);
  assert.match(app.db.rows("SELECT message FROM member_notifications WHERE userId='mia'")[0].message, /請附上證明.*銀章/);
  assert.equal((await approve(app, 'auditor', 'auditor', '翡翠', '翡翠')).status, 403);
  assert.equal((await app.call('GET', '/api/manage/ranks', { as: 'auditor' })).data.requests.find((item: any) => item.person.id === 'auditor').mine, true);
  assert.equal((await approve(app, 'owner', 'auditor', '翡翠', '翡翠')).status, 200);
});

test('審核員不能動角色、名冊、分類與報表，看到的會員資料也不含個資', async () => {
  const app = await setup();
  app.central.sqlite.exec("UPDATE profiles SET phone='0912345678',amwayId='7654321',birthday='1990-01-02' WHERE userId='mia'");
  for (const [method, path, body] of [
    ['PUT', '/api/manage/members/auditor', { role: 'auditor', canUpload: true }], ['PUT', '/api/manage/members/mia', { blocked: true }], ['DELETE', '/api/manage/members/mia', { confirm: '刪除' }],
    ['PUT', '/api/manage/members', { ids: ['mia'], change: { canUpload: true } }], ['POST', '/api/manage/members/export', { ids: ['mia'] }], ['POST', '/api/manage/categories', { name: 'x' }],
    ['PUT', '/api/manage/keywords', { names: ['夢想'], target: '' }], ['GET', '/api/manage/members/mia', undefined], ['GET', '/api/manage/reports/members', undefined], ['GET', '/api/manage/logs', undefined]
  ] as const) assert.equal((await app.call(method, path, { as: 'auditor', body })).status, 403, `${method} ${path}`);
  assert.equal((await app.call('GET', '/api/manage/overview', { as: 'mia' })).status, 403);
  const seen = JSON.stringify((await app.call('GET', '/api/manage/members', { as: 'auditor' })).data);
  assert.doesNotMatch(seen, /@example|0912345678|7654321|1990/);
  assert.match(JSON.stringify((await app.call('GET', '/api/manage/members', { as: 'owner' })).data), /0912345678/);
  assert.equal(app.db.rows("SELECT role FROM users WHERE id='auditor'")[0].role, '獎銜審核員');
});

test('設定角色、上傳、停用；最後一位超級管理員不能降級或刪除', async () => {
  const app = await setup();
  const change = (id: string, body: object, as = 'owner') => app.call('PUT', `/api/manage/members/${id}`, { as, body });
  assert.equal((await change('mia', { role: 'auditor', canUpload: true })).data.role, 'auditor');
  assert.equal((await app.call('GET', '/api/manage/ranks', { as: 'mia' })).status, 200);
  assert.deepEqual(app.central.rows("SELECT role,isAdminUser,canUpload,status FROM app_memberships WHERE userId='mia'"), [{ role: '獎銜審核員', isAdminUser: 1, canUpload: 1, status: 'active' }]);
  assert.equal((await change('mia', { blocked: true })).status, 200);
  assert.equal((await app.call('GET', '/api/manage/ranks', { as: 'mia' })).status, 401, '停用後馬上登出');
  assert.equal((await change('mia', { blocked: false, role: 'member' })).data.blocked, false);

  assert.equal((await change('owner', { role: 'member' })).status, 409);
  assert.equal((await app.call('DELETE', '/api/manage/members/owner', { as: 'owner', body: { confirm: '刪除' } })).data.code, 'LAST_OWNER');
  await app.member({ id: 'second', role: '超級管理員', rank: '白金' });
  assert.equal((await change('second', { blocked: true })).status, 200, '有兩位時可以停用其中一位');
  assert.equal((await change('second', { role: 'member' })).data.code, 'LAST_OWNER', '沒停用的只剩一位');
  assert.equal((await change('second', { blocked: false })).status, 200);
  assert.equal((await change('second', { role: 'member' })).data.role, 'member');
  assert.equal((await change('nobody', { role: 'member' })).status, 404);
});

test('代改會員資料會檢查格式與重複編號，並留下紀錄', async () => {
  const app = await setup();
  app.central.sqlite.exec("UPDATE profiles SET amwayId='111' WHERE userId='auditor'");
  const save = (values: object) => app.call('PUT', '/api/manage/members/mia', { as: 'owner', body: { profile: values } });
  for (const bad of [{ name: ' ' }, { center: '火星' }, { birthday: '1990-02-30' }, { amwayId: 'abc' }]) assert.equal((await save(bad)).status, 400, JSON.stringify(bad));
  assert.match((await save({ amwayId: '111' })).data.error, /林審核/);
  const saved = (await save({ name: '米亞 陳', center: '桃園', birthday: '1990-01-02', amwayId: '222' })).data;
  assert.deepEqual([saved.person.name, saved.center, saved.lifeNumber, saved.amwayId], ['米亞 陳', '桃園', 4, '222']);
  assert.ok(saved.history.some((item: any) => item.field === 'center' && item.after === '桃園'));
  assert.equal((await app.call('PUT', '/api/manage/members', { as: 'owner', body: { ids: ['mia', 'new'], change: { center: '台中', canUpload: true } } })).data.changed, 2);
  assert.deepEqual(app.central.rows("SELECT DISTINCT center FROM profiles WHERE userId IN ('mia','new')"), [{ center: '台中' }]);
  assert.equal(app.db.rows('SELECT COUNT(*) AS n FROM users WHERE canUpload=1')[0].n, 2);
});

test('刪除會員：站內資料清空、心得匿名、錄音轉移、中央只停用會籍，重新加入是新的會員', async () => {
  const app = await setup();
  app.db.insert('comments', { id: 'c1', trackId: 'a', authorId: 'mia', authorName: '米亞', authorEmail: 'mia@example.com', content: '很好', createdAt: 1 });
  app.db.insert('comments', { id: 'c2', trackId: 'a', authorId: 'new', authorName: '新同學', content: '對啊', createdAt: 2, replyToId: 'c1', replyToAuthor: '米亞' });
  app.db.insert('listens', { trackId: 'a', listener: 'mia', firstAt: 1, lastAt: 1 });
  app.db.insert('track_likes', { trackId: 'a', actor: 'mia', createdAt: 1 });
  app.db.insert('track_likes', { trackId: 'a', actor: 'new', createdAt: 1 });
  app.db.insert('comment_likes', { commentId: 'c2', actor: 'mia', createdAt: 1 });
  app.db.insert('share_events', { id: 's', userId: 'mia', userEmail: 'mia@example.com', trackId: 'a', createdAt: 1 });
  app.db.insert('playback_memories', { key: 'k', trackId: 'a', userIdentifier: 'MIA@example.com' });
  app.db.insert('user_ui_preferences', { userId: 'mia', updatedAt: 1 });
  app.db.insert('transcript_corrections', { id: 'x', trackId: 'a', segmentId: '1', oldText: 'a', newText: 'b', userId: 'mia', createdAt: 1 });
  app.db.sqlite.exec(`UPDATE tracks SET likedBy='["mia@example.com","keep@example.com"]' WHERE id='a'`);

  const preview = (await app.call('GET', '/api/manage/members/mia/removal', { as: 'owner' })).data;
  assert.deepEqual([preview.deletes[0].count, preview.deletes[1].count, preview.keeps.map((item: any) => item.count)], [1, 1, [1, 1]]);
  assert.equal((await app.call('DELETE', '/api/manage/members/mia', { as: 'owner', body: {} })).status, 400);
  assert.equal((await app.call('DELETE', '/api/manage/members/mia', { as: 'owner', body: { confirm: '刪除' } })).status, 200);

  for (const { name: table } of app.db.rows("SELECT name FROM sqlite_master WHERE type='table' AND name<>'admin_logs'")) for (const { name: column } of app.db.rows(`SELECT name FROM pragma_table_info('${table}')`)) {
    assert.equal(app.db.rows(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${column}"='mia' OR LOWER("${column}") LIKE '%mia@example%'`)[0].n, 0, `${table}.${column}`);
  }
  assert.deepEqual(app.db.rows('SELECT authorName,replyToAuthor,content FROM comments ORDER BY id'), [{ authorName: '已離開的會員', replyToAuthor: null, content: '很好' }, { authorName: '新同學', replyToAuthor: '已離開的會員', content: '對啊' }]);
  assert.equal(app.db.rows("SELECT uploaderId FROM tracks WHERE id='c'")[0].uploaderId, 'owner');
  assert.equal(app.db.rows('SELECT COUNT(*) AS n FROM track_likes')[0].n, 1);
  assert.deepEqual(app.central.rows("SELECT status,canUpload FROM app_memberships WHERE userId='mia'"), [{ status: 'blocked', canUpload: 0 }]);
  assert.deepEqual([app.central.rows("SELECT 1 FROM legacy_links WHERE sourceUserId='mia'").length, app.central.rows("SELECT name FROM profiles WHERE userId='mia'").length, app.central.rows("SELECT balanceUnits AS n FROM battery_accounts WHERE userId='mia'")[0].n], [0, 1, 50]);
  assert.equal((await app.call('DELETE', '/api/manage/members/mia', { as: 'owner', body: { confirm: '刪除' } })).status, 404);
});

test('分類改名、刪除、排序會同步所有錄音', async () => {
  const app = await setup();
  const categories = () => Object.fromEntries(app.db.rows('SELECT id,categories FROM tracks').map(row => [row.id, JSON.parse(row.categories)]));
  const names = async () => (await app.call('GET', '/api/categories')).data.categories.map((item: any) => item.name);
  const call = (method: string, path: string, body?: object) => app.call(method, `/api/manage/categories${path}`, { as: 'owner', body });
  assert.equal((await call('PUT', `/${encodeURIComponent('營養')}`, { name: '事業' })).status, 409);
  assert.equal((await call('PUT', `/${encodeURIComponent('營養')}`, { name: '健康' })).status, 200);
  assert.deepEqual(categories(), { a: ['事業', '健康'], b: ['健康'], c: ['美容'] });
  assert.equal((await call('POST', '', { name: ' 心態 ' })).status, 200);
  assert.equal((await call('POST', '', { name: '心態' })).status, 409);
  assert.equal((await call('POST', '', { name: '' })).status, 400);
  assert.deepEqual(await names(), ['事業', '健康', '美容', '心態']);
  await call('PUT', '', { order: ['心態', '美容', '健康', '事業'] });
  assert.deepEqual(await names(), ['心態', '美容', '健康', '事業']);
  assert.equal((await call('DELETE', `/${encodeURIComponent('健康')}`)).status, 200);
  assert.deepEqual(categories(), { a: ['事業'], b: [], c: ['美容'] });
  assert.equal((await call('DELETE', `/${encodeURIComponent('健康')}`)).status, 404);
  assert.deepEqual(logs(app).map(({ action }) => action), ['修改分類名稱', '新增分類', '調整分類順序', '刪除分類']);
});

test('關鍵字合併、改名、刪除：順序不變、不重複、加入的人跟著搬', async () => {
  const app = await setup();
  const keywords = () => app.db.rows("SELECT id,keywords,keywordMeta FROM tracks WHERE id<>'c' ORDER BY id").map(row => [JSON.parse(row.keywords), Object.keys(JSON.parse(row.keywordMeta || '{}'))]);
  const save = (names: string[], target: string) => app.call('PUT', '/api/manage/keywords', { as: 'owner', body: { names, target } });
  const list = (await app.call('GET', '/api/manage/keywords', { as: 'owner' })).data.keywords;
  assert.deepEqual(list.find((item: any) => item.name === '目標'), { name: '目標', count: 2 });
  assert.equal((await save(['夢想家', '目標'], '#夢想')).data.changed, 2);
  assert.deepEqual(keywords(), [[['夢想'], ['夢想']], [['夢想'], []]]);
  await save(['夢想'], '夢');
  assert.deepEqual(keywords()[0], [['夢'], ['夢']]);
  await save(['夢'], '');
  assert.deepEqual(keywords(), [[[], []], [[], []]]);
  assert.equal(app.db.rows("SELECT keywords FROM tracks WHERE id='c'")[0].keywords, '壞掉的資料');
  assert.equal((await save([], 'x')).status, 400);
});

test('總覽、報表、匯出與稽核紀錄', async () => {
  const app = await setup();
  const now = Date.now();
  app.db.insert('listens', { trackId: 'a', listener: 'mia', heard: 3600, progress: 100, firstAt: now, lastAt: now, completedAt: now });
  app.db.insert('listens', { trackId: 'a', listener: 'guest-1', heard: 100, firstAt: now, lastAt: now });
  for (const listener of ['mia', 'guest-1']) app.db.insert('listen_days', { listener, day: taiwanDay(now), seconds: 1800 });
  app.db.insert('share_events', { id: 's', userId: 'mia', userEmail: 'x', trackId: 'a', createdAt: now });
  app.db.insert('comments', { id: 'c1', trackId: 'a', authorId: 'mia', authorName: '米亞', content: '=1+1', createdAt: now });
  const overview = (await app.call('GET', '/api/manage/overview', { as: 'auditor' })).data;
  assert.deepEqual([overview.members, overview.active, overview.pendingRanks, overview.tracks, overview.weekComments, overview.weekHours], [4, 1, 1, 3, 1, .5], '訪客不算');

  const backup = async (as: string) => (await app.call('GET', '/api/manage/overview', { as })).data.backup;
  assert.equal(await backup('owner'), null, '還沒備份過');
  app.db.insert('app_config', { key: 'backup', value: JSON.stringify({ copied: 2, left: 3, full: true, at: now }) });
  assert.deepEqual([await backup('owner'), await backup('auditor')], [{ left: 3, full: true, at: now }, undefined], '只有超級管理員看得到');

  const report = async (name: string, before = '') => (await app.call('GET', `/api/manage/reports/${name}${before && `?before=${before}`}`, { as: 'owner' })).data;
  for (const name of ['tracks', 'members', 'comments', 'keywords', 'shares']) {
    const { columns, rows } = await report(name);
    assert.ok(rows.length && rows.every((row: any[]) => row.length === columns.length), name);
  }
  const track = await report('tracks');
  const cell = (label: string) => track.rows.find((row: any[]) => row[0] === 'a')[track.columns.indexOf(label)];
  assert.deepEqual([cell('聽過的會員'), cell('聽完比例（%）'), cell('收聽時數'), cell('分享')], [1, 100, 1, 1], '訪客不算會員');
  assert.equal((await report('members')).rows[0][0], '米亞');
  assert.deepEqual((await report('keywords')).rows.slice(0, 2).map(([name, tracks, , finished]: any[]) => [name, tracks, finished]), [['目標', 2, 1], ['夢想', 1, 1]]);

  for (let i = 0; i < 150; i += 1) app.db.insert('share_events', { id: `s${i}`, userId: 'mia', userEmail: 'x', trackId: 'a', createdAt: now - 1 });
  const first = await report('shares');
  const second = await report('shares', first.next);
  assert.deepEqual([first.rows.length, second.rows.length, second.next], [100, 51, ''], '同一時間的紀錄換頁時不會漏掉或重複');
  assert.equal((await app.call('GET', '/api/manage/reports/constructor', { as: 'owner' })).status, 404);

  app.central.sqlite.exec("UPDATE profiles SET phone='0912345678' WHERE userId='mia'");
  const { csv } = (await app.call('POST', '/api/manage/members/export', { as: 'owner', body: { ids: ['mia'] } })).data;
  assert.ok(csv.startsWith('\uFEFF"姓名"') && csv.includes('"=""0912345678"""') && !csv.includes('林審核'));
  assert.equal(toCsv({ columns: ['a'], rows: [['=1+1'], ['說"好"'], [-5]] }), '\uFEFF"a"\r\n"\'=1+1"\r\n"說""好"""\r\n-5');

  for (let i = 0; i < 60; i += 1) app.db.insert('admin_logs', { id: `l${i}`, actorId: 'owner', actorName: '杜杜龍', action: '測試', target: `第 ${i} 筆`, detail: '', createdAt: i });
  await logAdmin(app.env, { id: 'owner', name: '杜杜龍' }, '刪除錄音', '夢想的起點');
  const page = (await app.call('GET', '/api/manage/logs', { as: 'owner' })).data;
  assert.deepEqual([page.logs.length, page.logs[0].action, page.logs[1].action], [50, '刪除錄音', '匯出會員名冊']);
  const rest = (await app.call('GET', `/api/manage/logs?before=${page.next}`, { as: 'owner' })).data;
  assert.deepEqual([rest.logs.length, rest.next], [12, 0]);
  assert.equal((await app.call('GET', `/api/manage/logs?search=${encodeURIComponent('夢想')}`, { as: 'owner' })).data.logs.length, 1);
});
