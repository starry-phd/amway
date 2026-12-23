import assert from 'node:assert/strict';
import test from 'node:test';
import { awardRank } from '../app/server/members/rank-reward';
import { testApp, type TestApp } from './support/app';

const balance = (app: TestApp, id: string) => app.central.rows('SELECT balanceUnits/10.0 AS n FROM battery_accounts WHERE userId=?', id)[0]?.n;
const gift = (app: TestApp, as: string, change: Record<string, unknown> = {}) =>
  app.call('POST', '/api/batteries/gifts', { as, body: { to: 'silver', amount: 5, reason: '加油', operationId: 'operation-1', ...change } });

async function world() {
  const app = await testApp();
  await app.member({ id: 'owner', name: '杜杜龍', rank: '鑽石級以上', role: '超級管理員', batteries: 1 });
  await app.member({ id: 'auditor', rank: '翡翠', role: '獎銜審核員' });
  await app.member({ id: 'platinum', name: '陳白金', rank: '白金', batteries: 8 });
  await app.member({ id: 'silver', name: '王小銀', rank: '銀章', batteries: 6 });
  await app.member({ id: 'other', rank: '銀章', batteries: 6 });
  app.central.insert('member_relationships', { userId: 'silver', relationType: 'platinum_upline', legacyLabel: '陳白金', updatedAt: 1 });
  return app;
}

test('規則公開，獎銜獎勵只有自己看得到', async () => {
  const app = await world();
  const rules = (await app.call('GET', '/api/batteries/rules')).data;
  assert.equal(rules.initial, 6);
  assert.equal(rules.luckyDaily, 3);
  assert.equal(JSON.stringify(rules).includes('100'), false);
  assert.deepEqual((await app.call('GET', '/api/batteries', { as: 'silver' })).data, { balance: 6, multiplier: 1, rankReward: null, canGift: false, freeGift: false });
  assert.deepEqual((await app.call('GET', '/api/batteries', { as: 'platinum' })).data, { balance: 8, multiplier: 2, rankReward: { label: '白金以上', amount: 100 }, canGift: true, freeGift: false });
});

test('送電池：只能送自己的下線，扣自己、給對方、通知一次', async () => {
  const app = await world();
  assert.deepEqual((await app.call('GET', '/api/batteries/targets', { as: 'platinum' })).data.people.map((person: any) => person.id), ['silver']);
  assert.equal((await gift(app, 'platinum', { to: 'other' })).status, 403);
  assert.equal((await gift(app, 'platinum', { to: 'platinum' })).status, 403);
  assert.equal((await gift(app, 'silver', { to: 'other' })).status, 403);
  assert.equal((await gift(app, 'guest')).status, 401);
  for (const amount of [0, -5, 0.15, 1001, Number.NaN, '5']) assert.equal((await gift(app, 'platinum', { amount })).status, 400, String(amount));
  assert.equal((await gift(app, 'platinum', { reason: '  ' })).status, 400);

  const twice = await Promise.all([gift(app, 'platinum'), gift(app, 'platinum')]);
  assert.deepEqual(twice.map(({ status, data }) => [status, data.balance]), [[200, 3], [200, 3]]);
  assert.deepEqual([balance(app, 'platinum'), balance(app, 'silver')], [3, 11]);
  assert.equal((await gift(app, 'platinum', { amount: 1 })).status, 409, '同一個識別碼換內容要擋');
  assert.deepEqual(app.db.rows("SELECT title,message,link FROM member_notifications WHERE userId='silver'"), [{ title: '收到電池', message: '陳白金送你 5 顆電池：加油', link: '/battery' }]);
  assert.deepEqual(app.central.rows("SELECT uniqueKey FROM battery_transactions WHERE type LIKE 'manual_grant%' ORDER BY uniqueKey").map(row => row.uniqueKey),
    ['echostars:manual-grant-debit:platinum:operation-1', 'echostars:manual-grant:platinum:operation-1']);
});

test('送電池：同時送出好幾筆也不會超扣；不夠就都不動', async () => {
  const app = await world();
  const results = await Promise.all(Array.from({ length: 4 }, (_, i) => gift(app, 'platinum', { operationId: `operation-${i}` })));
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 402, 402, 402]);
  assert.deepEqual([balance(app, 'platinum'), balance(app, 'silver')], [3, 11]);
});

test('送電池：超級管理員可以送任何人，不扣自己；獎銜變成審核中就立刻不能送', async () => {
  const app = await world();
  assert.equal((await gift(app, 'owner', { to: 'other', amount: 100 })).status, 200);
  assert.deepEqual([balance(app, 'owner'), balance(app, 'other')], [1, 106]);
  assert.equal((await gift(app, 'auditor', { to: 'other' })).status, 403, '審核員不是下線的上手');
  await app.call('PUT', '/api/me/profile', { as: 'platinum', body: { values: { rank: '翡翠' } } });
  assert.equal((await gift(app, 'platinum')).status, 403);
  const { entries } = (await app.call('GET', '/api/batteries/adjustments', { as: 'owner' })).data;
  assert.deepEqual([entries[0].to, entries[0].by, entries[0].amount], ['other', '杜杜龍', 100]);
  assert.equal((await app.call('GET', '/api/batteries/adjustments', { as: 'auditor' })).status, 403);
  assert.deepEqual((await app.call('GET', '/api/batteries/locked', { as: 'owner' })).data.members.map((row: any) => [row.person.id, row.claimedRank, row.pending]), [['platinum', '翡翠', true]]);
});

test('解鎖錄音：同時按兩次只扣一次，解鎖後聽得到，價格變了要重新確認', async () => {
  const app = await world();
  app.track({ id: 't1', stickerUnlockCost: 2.5, speaker: '胡志鋼', title: '成功之路' });
  const unlock = (as: string, id = 't1', cost = 2.5) => app.call('POST', `/api/tracks/${id}/unlock`, { as, body: { cost } });
  assert.equal((await unlock('guest')).status, 401);
  assert.equal((await unlock('silver', 't1', 1)).data.code, 'PRICE_CHANGED');
  assert.equal((await app.call('POST', '/api/tracks/t1/play', { as: 'silver' })).status, 402);
  const twice = await Promise.all([unlock('silver'), unlock('silver')]);
  assert.deepEqual(twice.map(({ data }) => data.charged).sort(), [0, 2.5]);
  assert.equal(balance(app, 'silver'), 3.5);
  assert.equal((await app.call('POST', '/api/tracks/t1/play', { as: 'silver' })).status, 200);
  assert.deepEqual((await unlock('silver')).data, { charged: 0, balance: 3.5 });
  assert.equal(app.central.rows("SELECT uniqueKey FROM battery_transactions WHERE type='track_unlock_cost'")[0].uniqueKey, 'echostars:track-unlock:silver:t1');
  const { entries } = (await app.call('GET', '/api/batteries/history?type=out', { as: 'silver' })).data;
  assert.deepEqual([entries[0].title, entries[0].note, entries[0].amount, entries[0].balance, entries[0].trackId], ['解鎖錄音', '胡志鋼－成功之路', -2.5, 3.5, 't1']);
});

test('解鎖錄音：扣款成功但沒寫到解鎖紀錄，再按一次會補上而且不重扣', async () => {
  const app = await world();
  app.track({ id: 't1', stickerUnlockCost: 2 });
  await app.call('POST', '/api/tracks/t1/unlock', { as: 'silver', body: { cost: 2 } });
  app.db.sqlite.exec('DELETE FROM sticker_unlocks');
  assert.equal((await app.call('GET', '/api/tracks/t1', { as: 'silver' })).data.access, 'battery');
  assert.deepEqual((await app.call('POST', '/api/tracks/t1/unlock', { as: 'silver', body: { cost: 2 } })).data, { charged: 0, balance: 4 });
  assert.equal((await app.call('GET', '/api/tracks/t1', { as: 'silver' })).data.access, 'play');
});

test('解鎖錄音：電池不夠、獎銜不夠、私密、隱藏的都不能用電池越過', async () => {
  const app = await world();
  app.track({ id: 'pricey', stickerUnlockCost: 60 });
  app.track({ id: 'rank', stickerUnlockCost: 1, requiredRank: '白金' });
  app.track({ id: 'vip', stickerUnlockCost: 1, isPrivateVip: 1 });
  app.track({ id: 'hidden', stickerUnlockCost: 1, requiredRank: '白金', authorizedOnlyVisible: 1 });
  const unlock = async (id: string, cost: number) => (await app.call('POST', `/api/tracks/${id}/unlock`, { as: 'silver', body: { cost } })).status;
  assert.deepEqual([await unlock('pricey', 60), await unlock('rank', 1), await unlock('vip', 1), await unlock('hidden', 1), await unlock('none', 1)], [402, 403, 403, 404, 404]);
  assert.equal(balance(app, 'silver'), 6);
  assert.equal(app.db.rows('SELECT COUNT(*) AS n FROM sticker_unlocks')[0].n, 0);
});

test('獎銜審核獎勵：每個級距一次，升級再領，降級不重領，不加倍', async () => {
  const app = await world();
  await app.call('GET', '/api/session');
  const rank = (approvedRank: string, rankApproved = 1) => app.central.sqlite.exec(`UPDATE profiles SET approvedRank='${approvedRank}',rankApproved=${rankApproved} WHERE userId='silver'`);
  assert.equal(await awardRank(app.env, 'silver', 'owner'), 0);
  rank('白金', 0);
  assert.equal(await awardRank(app.env, 'silver', 'owner'), 0, '還沒通過不發');
  rank('白金');
  assert.deepEqual((await Promise.all([awardRank(app.env, 'silver', 'owner'), awardRank(app.env, 'silver', 'owner')])).sort(), [0, 100]);
  rank('鑽石級以上');
  assert.equal(await awardRank(app.env, 'silver', 'owner'), 500);
  rank('翡翠');
  assert.equal(await awardRank(app.env, 'silver', 'owner'), 0);
  assert.equal(balance(app, 'silver'), 606);
  assert.deepEqual(app.central.rows("SELECT uniqueKey FROM battery_transactions WHERE type='rank_approval_reward' ORDER BY createdAt,rowid").map(row => row.uniqueKey), ['global:rank-approval:silver:platinum', 'global:rank-approval:silver:diamond']);
});

test('收支紀錄：分頁不重複不漏掉，舊紀錄的貼紙改叫電池，看不到別人的', async () => {
  const app = await world();
  for (let i = 0; i < 65; i += 1) app.central.insert('battery_transactions', { id: `old-${i}`, userId: 'silver', deltaUnits: i % 2 ? 1 : -1, balanceAfterUnits: 60, type: i ? 'like_reward' : 'balance_correction', sourceApp: 'echostars', description: '貼紙 3 張補發', uniqueKey: `old-${i}`, createdAt: 1000 + Math.floor(i / 10) });
  const seen: any[] = [];
  let next = '';
  do { const { data } = await app.call('GET', `/api/batteries/history?before=${encodeURIComponent(next)}`, { as: 'silver' }); seen.push(...data.entries); next = data.next; } while (next);
  assert.equal(seen.length, 66);
  assert.equal(new Set(seen.map(({ id }) => id)).size, 66);
  assert.equal(seen.find(({ id }) => id === 'old-0').note, '電池 3 顆補發');
  assert.ok((await app.call('GET', '/api/batteries/history?type=in', { as: 'silver' })).data.entries.every((entry: any) => entry.amount > 0));
  assert.equal((await app.call('GET', '/api/batteries/history', { as: 'other' })).data.entries.length, 1);
  assert.equal((await app.call('GET', '/api/batteries/history?type=x', { as: 'silver' })).status, 400);
});

test('電池設定：審核員改得動一般規則，獎銜獎勵只有超級管理員', async () => {
  const app = await world();
  const put = (as: string, body: Record<string, unknown>) => app.call('PUT', '/api/batteries/settings', { as, body });
  assert.equal((await app.call('GET', '/api/batteries/settings', { as: 'silver' })).status, 403);
  assert.equal((await app.call('GET', '/api/batteries/settings', { as: 'auditor' })).data.settings.platinum_rank_reward_units, undefined);
  assert.equal((await app.call('GET', '/api/batteries/settings', { as: 'owner' })).data.settings.platinum_rank_reward_units, 100);
  assert.equal((await put('auditor', { rating_reward_units: 0.3 })).status, 200);
  assert.equal((await app.call('GET', '/api/batteries/rules')).data.rating, 0.3);
  assert.equal((await put('auditor', { diamond_rank_reward_units: 9000 })).status, 403);
  assert.equal((await put('owner', { diamond_rank_reward_units: 600, platinum_rank_multiplier_tenths: 1.5 })).status, 200);
  for (const body of [{ rating_reward_units: -1 }, { rating_reward_units: 0.15 }, { rating_reward_units: '1' }, { lucky_daily_limit_units: 1.5 }, { platinum_rank_multiplier_tenths: 0 }]) assert.equal((await put('owner', body)).status, 400, JSON.stringify(body));
});
