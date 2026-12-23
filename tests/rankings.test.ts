import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY } from '../app/shared/time';
import { testApp } from './support/app';

async function world() {
  const app = await testApp();
  await app.member({ id: 'owner', name: '杜杜龍', rank: '鑽石級以上', role: '超級管理員' });
  await app.member({ id: 'silver', name: '王小銀', rank: '銀章', batteries: 6 });
  await app.member({ id: 'blocked', name: '停用的人', rank: '銀章', batteries: 6 });
  app.track({ id: 'open' });
  app.track({ id: 'secret', requiredRank: '白金', authorizedOnlyVisible: 1 });
  await app.call('GET', '/api/session');
  const now = Date.now();
  for (const [trackId, actor, createdAt] of [['open', 'silver', now], ['open', 'guest-1', 0], ['secret', 'silver', now], ['open', 'blocked', now]] as const) app.db.insert('track_likes', { trackId, actor, createdAt });
  app.db.insert('listens', { trackId: 'open', listener: 'silver', heard: 600, firstAt: 1, lastAt: now, completedAt: now - 400 * DAY });
  app.db.insert('listen_days', { listener: 'silver', day: new Date(now + 8 * 3600_000).toISOString().slice(0, 10), seconds: 120 });
  app.central.insert('battery_transactions', { id: 'spend', userId: 'silver', deltaUnits: -15, balanceAfterUnits: 45, type: 'lucky_cost', sourceApp: 'echostars', description: '召喚繁星', uniqueKey: 'x', createdAt: now });
  app.db.sqlite.exec("UPDATE users SET isBlocked=1 WHERE id='blocked'");
  return app;
}

test('排行榜：只算看得到的錄音，停用的會員和訪客不會出現在會員榜', async () => {
  const app = await world();
  const guest = (await app.call('GET', '/api/rankings')).data;
  assert.deepEqual(guest.tracks, [{ id: 'open', likes: 3, favorites: 0, comments: 0, finished: 1 }]);
  const row = guest.members.find((member: any) => member.person.id === 'silver');
  assert.deepEqual(row, { person: { id: 'silver', name: '王小銀', avatar: '', rank: '銀章' }, seconds: 600, finished: 1, comments: 0, likes: 2, spent: 1.5, earned: 0, balance: 6 });
  assert.ok(!guest.members.some((member: any) => ['blocked', 'guest-1'].includes(member.person.id)));
  assert.equal((await app.call('GET', '/api/rankings', { as: 'owner' })).data.tracks.length, 2);
});

test('排行榜：本週、本月只算這段時間，很久以前的不算', async () => {
  const app = await world();
  const week = (await app.call('GET', '/api/rankings?period=week', { as: 'silver' })).data;
  assert.equal(week.tracks.find((track: any) => track.id === 'open').likes, 2);
  assert.equal(week.tracks.find((track: any) => track.id === 'open').finished, 0);
  assert.equal(week.members.find((member: any) => member.person.id === 'silver').seconds, 120);
  assert.equal((await app.call('GET', '/api/rankings?period=year')).status, 400);
});

test('排行榜：訪客每一項只看得到前 20 名，會員看得到全部', async () => {
  const app = await world();
  for (let i = 0; i < 30; i += 1) await app.member({ id: `m${i}`, rank: '3%', batteries: 10 + i });
  assert.equal((await app.call('GET', '/api/rankings')).data.members.length, 21);
  assert.equal((await app.call('GET', '/api/rankings', { as: 'silver' })).data.members.length, 31);
});

test('會員統計只有人數，而且要登入才看得到', async () => {
  const app = await world();
  app.central.sqlite.exec("UPDATE profiles SET center='台中',lifeNumber=3,birthday='1990-05-15' WHERE userId='silver'");
  assert.equal((await app.call('GET', '/api/rankings/people')).status, 401);
  const { data } = await app.call('GET', '/api/rankings/people', { as: 'silver' });
  assert.equal(data.total, 3);
  assert.deepEqual(data.groups.find((group: any) => group.title === '直銷商中心').items, [{ name: '台中', count: 1 }]);
  assert.deepEqual(data.groups.find((group: any) => group.title === '命數').items, [{ name: '命數 3', count: 1 }]);
  assert.ok(!/1990|王小銀|example/.test(JSON.stringify(data)));
});

test('排行榜：算好的結果大家共用，超過一小時才在背景重算，同時很多人打開也只算一次', async context => {
  context.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-23T12:00:00+08:00') });
  const app = await world();
  const likes = async () => (await app.call('GET', '/api/rankings')).data.tracks[0]?.likes;
  const computed: string[] = [];
  const prepare = app.db.prepare.bind(app.db);
  app.db.prepare = (sql: string) => { if (sql.includes('track_likes GROUP BY +trackId')) computed.push(sql); return prepare(sql); };

  assert.equal(await likes(), 3);
  app.db.insert('track_likes', { trackId: 'open', actor: 'owner', createdAt: Date.now() });
  assert.equal(await likes(), 3);
  assert.equal(computed.length, 1);

  app.db.sqlite.exec('UPDATE ranking_snapshots SET at=at-3601000');
  assert.deepEqual(await Promise.all([likes(), likes(), likes()]), [3, 3, 3]);
  await app.settled();
  assert.equal(computed.length, 2);
  assert.equal(await likes(), 4);

  // 放超過一天的不先給舊的，免得上週的排名被當成這週
  app.db.insert('track_likes', { trackId: 'open', actor: 'another', createdAt: Date.now() });
  app.db.sqlite.exec(`UPDATE ranking_snapshots SET at=at-${8 * DAY}`);
  assert.equal(await likes(), 5);
});

test('排行榜：算到一半失敗，五分鐘內不會一直重算', async () => {
  const app = await world();
  let tries = 0;
  const batch = app.central.batch.bind(app.central);
  app.central.batch = async (statements: any[]) => { if (statements.some(({ sql }) => sql.includes('battery_transactions'))) { tries += 1; throw new Error('D1 忙線'); } return batch(statements); };
  assert.equal((await app.call('GET', '/api/rankings')).status, 500);
  assert.equal((await app.call('GET', '/api/rankings')).status, 503);
  assert.equal(tries, 1);
});
