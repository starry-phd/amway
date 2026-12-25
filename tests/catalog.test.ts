import assert from 'node:assert/strict';
import test from 'node:test';
import { settleRewards } from '../app/server/rewards';
import { balanceOf } from '../app/server/core/ledger';
import { taiwanDay } from '../app/shared/time';
import type { Track } from '../app/shared/types';
import { activeFilters, homeLink, keywordChoices, readFilters, searchTracks } from '../app/web/features/home/filters';
import { groupSpeakers, plainRank, searchSpeakers } from '../app/web/features/speakers/speakers';
import { testApp, type TestApp } from './support/app';

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上' });
  await app.member({ id: 'auditor', role: '獎銜審核員', rank: '白金' });
  await app.member({ id: 'silver', rank: '銀章', batteries: 10 });
  await app.member({ id: 'platinum', rank: '白金', batteries: 10 });
  await app.member({ id: 'maker', canUpload: true, batteries: 10 });
  app.track({ id: 'open', title: '成功之路', uploaderId: 'maker', keywords: '["堅持"]', keywordMeta: '{"堅持":{"creatorId":"silver","createdAt":1}}' });
  app.track({ id: 'gold', requiredRank: '金章', categories: '["事業","新人"]' });
  app.track({ id: 'paid', stickerUnlockCost: 5 });
  app.track({ id: 'vip', isPrivateVip: 1, shareSlug: 'vip-S001' });
  app.track({ id: 'hidden', requiredRank: '白金', authorizedOnlyVisible: 1 });
  return app;
};
const units = (app: TestApp, id: string) => balanceOf(app.env, id);
const ledger = (app: TestApp, type: string) => app.central.rows('SELECT userId,deltaUnits,uniqueKey,trackId,description FROM battery_transactions WHERE type=? ORDER BY createdAt,rowid', type);

test('按讚：第一次有獎勵，取消再按不會再拿；訪客可以按但沒有電池', async () => {
  const app = await setup();
  const like = (as: string, id: string, on: boolean) => app.call('PUT', `/api/tracks/${id}/like`, { as, body: { on } });
  assert.deepEqual((await like('silver', 'open', true)).data, { reward: 0.1 });
  assert.deepEqual((await like('silver', 'open', true)).data, {});
  await like('silver', 'open', false);
  assert.equal((await app.call('GET', '/api/tracks/open', { as: 'silver' })).data.liked, false);
  assert.deepEqual((await like('silver', 'open', true)).data, {});
  assert.deepEqual(ledger(app, 'like_reward'), [{ userId: 'silver', deltaUnits: 1, uniqueKey: 'echostars:like:silver:open', trackId: 'open', description: '首次按讚錄音：成功之路' }]);
  assert.deepEqual((await like('platinum', 'open', true)).data, { reward: 0.2 }, '白金以上加倍');
  assert.deepEqual((await like('visitor', 'open', true)).data, {});
  assert.equal((await like('visitor', 'open', true)).status, 200);
  const seen = (await app.call('GET', '/api/tracks/open', { as: 'visitor' })).data;
  assert.deepEqual([seen.likes, seen.liked], [3, true]);
  await like('visitor', 'open', false);
  assert.equal((await like('stranger', 'open', false)).headers.getSetCookie().length, 0, '沒按過的訪客取消，不必發身分');
  assert.equal((await app.call('GET', '/api/tracks/open')).data.likes, 2);
});

test('聽不到的錄音按讚沒有獎勵，看不到的錄音按不了', async () => {
  const app = await setup();
  assert.deepEqual((await app.call('PUT', '/api/tracks/gold/like', { as: 'silver', body: { on: true } })).data, {});
  assert.deepEqual((await app.call('PUT', '/api/tracks/paid/like', { as: 'silver', body: { on: true } })).data, {});
  assert.equal((await app.call('PUT', '/api/tracks/hidden/like', { as: 'silver', body: { on: true } })).status, 404);
  assert.equal(await units(app, 'silver'), 100);
  assert.equal((await app.call('PUT', '/api/tracks/open/like', { as: 'silver', body: { on: 'yes' } })).status, 400);
});

test('升級前就按過讚、評過分的會員不會再領一次', async () => {
  const app = await setup();
  app.db.sqlite.exec(`UPDATE tracks SET likedBy='["silver@example.com"]', ratings='{"silver":4}' WHERE id='open'`);
  assert.deepEqual((await app.call('PUT', '/api/tracks/open/like', { as: 'silver', body: { on: true } })).data, {});
  assert.deepEqual((await app.call('PUT', '/api/tracks/open/rating', { as: 'silver', body: { score: 5 } })).data, {});
  assert.equal((await app.call('GET', '/api/tracks/open', { as: 'silver' })).data.myRating, 5);
  assert.equal(await units(app, 'silver'), 100);
});

test('評分：聽得到才能評，改分數不會多算人數也不會再給獎勵', async () => {
  const app = await setup();
  const rate = (as: string, id: string, score: unknown) => app.call('PUT', `/api/tracks/${id}/rating`, { as, body: { score } });
  assert.deepEqual((await rate('silver', 'open', 3)).data, { reward: 0.1 });
  assert.deepEqual((await rate('silver', 'open', 5)).data, {});
  assert.deepEqual((await rate('visitor', 'open', 4)).data, {});
  const { data } = await app.call('GET', '/api/tracks/open', { as: 'silver' });
  assert.deepEqual([data.rating, data.ratingCount, data.myRating], [4.5, 2, 5]);
  for (const [as, id, status] of [['visitor', 'gold', 401], ['silver', 'gold', 403], ['silver', 'paid', 402], ['silver', 'vip', 403]] as const) assert.equal((await rate(as, id, 5)).status, status, `${as} ${id}`);
  for (const score of [0, 6, 2.5, '5', null]) assert.deepEqual([(await rate('silver', 'open', score)).status, (await rate('silver', 'open', score)).data.error], [400, '請選 1 到 5 顆星']);
  assert.equal(ledger(app, 'rating_reward').length, 1);
});

test('收藏只給會員用', async () => {
  const app = await setup();
  assert.equal((await app.call('PUT', '/api/tracks/open/favorite', { body: { on: true } })).status, 401);
  await app.call('PUT', '/api/tracks/open/favorite', { as: 'silver', body: { on: true } });
  await app.call('PUT', '/api/tracks/open/favorite', { as: 'silver', body: { on: true } });
  assert.equal((await app.call('GET', '/api/tracks/open', { as: 'silver' })).data.favorited, true);
  assert.equal((await app.call('GET', '/api/tracks/open', { as: 'platinum' })).data.favorited, false);
  await app.call('PUT', '/api/tracks/open/favorite', { as: 'silver', body: { on: false } });
  assert.deepEqual(app.db.rows('SELECT * FROM track_favorites'), []);
});

test('關鍵字：會員可加，本人、上傳者、超級管理員可刪', async () => {
  const app = await setup();
  const add = (as: string, keyword: unknown, id = 'open') => app.call('POST', `/api/tracks/${id}/keywords`, { as, body: { keyword } });
  const remove = (as: string, keyword: string) => app.call('DELETE', '/api/tracks/open/keywords', { as, body: { keyword } });
  assert.equal((await add('guest', '夢想')).status, 401);
  const added = await add('platinum', ' ＃夢想  起飛 ');
  assert.deepEqual(added.data, { keywords: ['堅持', '夢想 起飛'], myKeywords: ['夢想 起飛'], reward: 0.2 });
  assert.deepEqual([(await add('silver', '夢想 起飛')).status, (await add('silver', '堅持')).status], [409, 409]);
  for (const bad of ['', '  ', '長'.repeat(31), 5]) assert.equal((await add('silver', bad)).status, 400);
  assert.deepEqual([(await add('silver', '不能聽', 'gold')).status, (await add('silver', '看不到', 'hidden')).status], [403, 404]);
  const mine = async (as?: string) => (await app.call('GET', '/api/tracks/open', { as })).data.myKeywords;
  assert.deepEqual([await mine(), await mine('auditor'), await mine('platinum')], [[], [], ['夢想 起飛']], '畫面照這個決定誰看得到刪除');
  for (const who of ['maker', 'owner']) assert.deepEqual(await mine(who), ['堅持', '夢想 起飛'], who);
  assert.equal((await remove('auditor', '堅持')).status, 403);
  assert.equal((await remove('platinum', '堅持')).status, 403);
  assert.equal((await remove('silver', '沒有這個')).status, 404);
  assert.deepEqual((await remove('silver', '堅持')).data, { keywords: ['夢想 起飛'], myKeywords: [] });
  assert.equal((await remove('maker', '夢想 起飛')).status, 200, '上傳者');
  await add('silver', 'He said "hi" 100%');
  assert.deepEqual((await app.call('GET', '/api/tracks/open')).data.keywords, ['He said "hi" 100%']);
  assert.deepEqual(Object.keys(JSON.parse(app.db.rows("SELECT keywordMeta FROM tracks WHERE id='open'")[0].keywordMeta)), ['He said "hi" 100%']);
  assert.equal((await remove('owner', 'He said "hi" 100%')).status, 200);
  assert.deepEqual((await add('platinum', '夢想 起飛')).data.reward, undefined, '刪掉再加回來不再給獎勵');
});

test('關鍵字：獎勵有每場上限，數量最多 20 個，兩個人同時加不會互相蓋掉', async () => {
  const app = await setup();
  const add = (as: string, keyword: string) => app.call('POST', '/api/tracks/open/keywords', { as, body: { keyword } });
  await Promise.all([add('silver', '甲'), add('platinum', '乙')]);
  assert.deepEqual((await app.call('GET', '/api/tracks/open')).data.keywords.sort(), ['乙', '堅持', '甲'].sort());
  for (let n = 0; n < 17; n += 1) assert.equal((await add('silver', `字${n}`)).status, 200);
  assert.deepEqual([(await add('silver', '第二十一個')).data.error, (await add('silver', '字3')).status], ['每場錄音最多 20 個關鍵字', 409]);
  assert.equal(await units(app, 'silver'), 110, '銀章每場最多 1 顆');
});

test('隱藏講師：只影響自己，舊資料的合併姓名拆成一人一筆', async () => {
  const app = await setup();
  app.db.insert('user_hidden_speakers', { userId: 'silver', speakerName: '彭建屏 & 洪美香', createdAt: 5 });
  app.db.insert('user_hidden_speakers', { userId: 'silver', speakerName: '張"迪＆吉林醫師', createdAt: 6 });
  assert.deepEqual((await app.call('GET', '/api/hidden-speakers')).data, { speakers: [] });
  assert.deepEqual((await app.call('GET', '/api/hidden-speakers', { as: 'silver' })).data.speakers.sort(), ['彭建屏', '洪美香', '張"迪', '吉林醫師'].sort());
  const set = (as: string, name: string, hidden: boolean) => app.call('PUT', '/api/hidden-speakers', { as, body: { name, hidden } });
  await set('silver', '洪美香', false);
  assert.deepEqual((await set('silver', '講師', true)).data.speakers.sort(), ['彭建屏', '張"迪', '吉林醫師', '講師'].sort());
  assert.deepEqual((await app.call('GET', '/api/hidden-speakers', { as: 'platinum' })).data.speakers, []);
  assert.equal((await set('guest', '講師', true)).status, 401);
  assert.equal((await set('silver', '沒有這個人', true)).status, 404);
});

test('分類照建立順序，會員看不到隱藏錄音的數量', async () => {
  const app = await setup();
  for (const [createdAt, name] of ['新人', '事業', '產品'].entries()) app.db.insert('categories', { name, createdAt });
  assert.deepEqual((await app.call('GET', '/api/categories')).data.categories, [{ name: '新人', count: 1 }, { name: '事業', count: 4 }, { name: '產品', count: 0 }]);
  assert.equal((await app.call('GET', '/api/categories', { as: 'owner' })).data.categories[1].count, 5);
});

const draw = (app: TestApp, as: string, operationId: string) => app.call('POST', '/api/lucky', { as, body: { operationId } });
const finish = (app: TestApp, listener: string, trackId: string) =>
  app.db.insert('listens', { trackId, listener, position: 100, duration: 100, heard: 100, progress: 100, opens: 1, firstAt: Date.now(), lastAt: Date.now(), completedAt: Date.now() });

test('召喚繁星：要用電池解鎖的也抽得到，解鎖後就能聽；獎銜不夠、私密、隱藏的抽不到', async () => {
  const app = await setup();
  const drawn: any[] = [];
  for (let n = 0; n < 12; n += 1) drawn.push((await draw(app, 'silver', `operation-${n}`)).data.track);
  assert.deepEqual([...new Set(drawn.map(track => track.id))].sort(), ['open', 'paid']);
  assert.notEqual(drawn[0].id, drawn[1].id, '今天抽過的往後排');
  const paid = drawn.find(track => track.id === 'paid');
  assert.deepEqual([paid.access, paid.unlockCost], ['battery', 5]);
  assert.deepEqual(ledger(app, 'track_unlock_cost'), [], '抽到不會自動扣解鎖的電池');
  assert.equal((await app.call('POST', '/api/tracks/paid/play', { as: 'silver' })).status, 402);
  assert.equal((await app.call('POST', '/api/tracks/paid/unlock', { as: 'silver', body: { cost: 5 } })).data.charged, 5);
  assert.equal((await app.call('POST', '/api/tracks/paid/play', { as: 'silver' })).status, 200);
});

test('召喚繁星：抽到哪一場由伺服器決定，重送同一次不重複扣款', async () => {
  const app = await setup();
  app.db.sqlite.exec("DELETE FROM tracks WHERE id='paid'");
  const first = await draw(app, 'silver', 'operation-1');
  assert.deepEqual([first.data.track.id, first.data.bonus], ['open', 1]);
  assert.equal(await units(app, 'silver'), 99);
  const again = await Promise.all([draw(app, 'silver', 'operation-1'), draw(app, 'silver', 'operation-1')]);
  assert.deepEqual(again.map(r => r.data.track.id), ['open', 'open']);
  assert.equal(await units(app, 'silver'), 99);
  assert.deepEqual(app.db.rows('SELECT operationId,trackId,rewardUnits,day FROM sticker_lucky_draws'), [{ operationId: 'silver:operation-1', trackId: 'open', rewardUnits: 10, day: taiwanDay() }]);
  assert.deepEqual(ledger(app, 'lucky_cost').map(row => [row.deltaUnits, row.uniqueKey, row.trackId]), [[-1, 'echostars:lucky:silver:operation-1', 'open']]);
  assert.equal((await draw(app, 'silver', 'x')).status, 400);
  app.db.insert('user_hidden_speakers', { userId: 'silver', speakerName: '講師', createdAt: 1 });
  assert.equal((await draw(app, 'silver', 'operation-2')).status, 404, '隱藏的講師不會被抽到');
  assert.equal(await units(app, 'silver'), 99);
});

test('召喚繁星：同時重送不同結果時，兩邊拿到同一場而且只扣一次', async () => {
  const app = await setup();
  for (let n = 0; n < 20; n += 1) app.track({ id: `more-${n}` });
  const results = await Promise.all(Array.from({ length: 6 }, () => draw(app, 'platinum', 'same-operation')));
  assert.equal(new Set(results.map(r => r.data.track.id)).size, 1);
  assert.equal(ledger(app, 'lucky_cost').length, 1);
  assert.equal(ledger(app, 'lucky_cost')[0].trackId, results[0].data.track.id);
});

test('召喚繁星：沒聽過的優先，今天抽過的往後排', async () => {
  const app = await setup();
  app.db.sqlite.exec("DELETE FROM tracks WHERE id='paid'");
  app.track({ id: 'new-1' });
  app.track({ id: 'new-2' });
  await app.call('GET', '/api/tracks');
  finish(app, 'silver', 'open');
  const drawn = [await draw(app, 'silver', 'operation-1'), await draw(app, 'silver', 'operation-2')].map(r => r.data.track.id);
  assert.deepEqual(drawn.sort(), ['new-1', 'new-2']);
  const third = await draw(app, 'silver', 'operation-3');
  assert.deepEqual([third.data.track.id, third.data.bonus], ['open', 0], '聽完過的沒有加碼');
});

test('召喚繁星：電池不足不留下紀錄，訪客免費，抽得到能聽的和登入後能用電池解鎖的', async () => {
  const app = await setup();
  await app.member({ id: 'empty', batteries: 0 });
  assert.deepEqual([(await draw(app, 'empty', 'operation-1')).status, app.db.rows('SELECT * FROM sticker_lucky_draws')], [402, []]);
  const seen = new Map<string, string>();
  for (let n = 0; n < 60; n += 1) { const { data } = await draw(app, 'guest', `operation-${n}`); assert.equal(data.bonus, 0); seen.set(data.track.id, data.track.access); }
  assert.deepEqual([...seen].sort(), [['open', 'play'], ['paid', 'login']], '獎銜不夠、私密、隱藏的抽不到');
  assert.equal((await app.call('POST', '/api/tracks/paid/play', { as: 'guest' })).status, 401, '抽到也要登入、解鎖才能聽');
  assert.deepEqual(app.db.rows('SELECT * FROM sticker_lucky_draws'), []);
  app.db.insert('sticker_settings', { key: 'lucky_cost_units', valueUnits: 0, updatedAt: 1 });
  assert.equal((await draw(app, 'empty', 'operation-1')).status, 200, '管理員設成免費時不必有電池');
});

test('召喚加碼：當天聽完才發、不加倍、只發一次、有每日次數上限', async () => {
  const app = await setup();
  for (const id of ['a', 'b', 'c', 'd', 'e']) app.track({ id });
  const { viewerFrom } = await import('../app/server/core/viewer');
  const viewer = async () => (await viewerFrom(app.env, app.db.rows("SELECT * FROM users WHERE id='platinum'")[0]))!;
  const drawn: any[] = [];
  for (const n of [1, 2, 3, 4]) drawn.push((await draw(app, 'platinum', `operation-${n}`)).data);
  assert.equal(await settleRewards(app.env, await viewer()), 0, '還沒聽完');
  finish(app, 'platinum', drawn[0].track.id);
  assert.equal(await settleRewards(app.env, await viewer(), drawn[1].track.id), 0);
  assert.equal(await settleRewards(app.env, await viewer(), drawn[0].track.id), 1);
  assert.equal(await settleRewards(app.env, await viewer(), drawn[0].track.id), 0);
  for (const { track } of drawn.slice(1)) finish(app, 'platinum', track.id);
  assert.equal(await settleRewards(app.env, await viewer()), 2, '一天最多 3 次');
  assert.equal(ledger(app, 'lucky_complete_reward').length, 3);
  assert.equal((await draw(app, 'platinum', 'operation-5')).data.bonus, 0);
  app.central.sqlite.exec("DELETE FROM battery_transactions WHERE type='lucky_complete_reward'");
  app.db.sqlite.exec("UPDATE sticker_lucky_draws SET day='2000-01-01'");
  assert.equal(await settleRewards(app.env, await viewer()), 0, '隔天才聽完沒有加碼');
});

const sample = (change: Partial<Track>): Track => ({
  id: 'x', title: '', speakers: [], speakerRank: '', cover: '/c', thumb: '/t', categories: [], keywords: [], series: '', seriesOrder: '', speechDate: '', uploadDate: '', duration: 1200, requiredRank: '無', isVip: false, isHidden: false,
  guestVisible: false, unlockCost: 0, commentReward: 0, access: 'play', canEdit: false, rating: 0, ratingCount: 0, myRating: 0, likes: 0, liked: false, favorited: false, comments: 0, plays: 0, hasTranscript: false, listen: null, ...change
});
const LIST = [
  sample({ id: 'a', title: '成功 之路 Step One', speakers: ['彭建屏', '洪美香'], speakerRank: '皇冠', keywords: ['夢想', '100% 投入'], series: '寰宇台中', plays: 3, likes: 2 }),
  sample({ id: 'b', title: '時間管理', speakers: ['王凱'], speakerRank: 'GAR執行專才鑽石', categories: ['事業'], duration: 4000, unlockCost: 3, access: 'battery', rating: 5, ratingCount: 1, plays: 9, listen: { position: 30, progress: 10, completed: false, lastAt: 1 } }),
  sample({ id: 'c', title: '私密分享', speakers: ['彭建屏'], speakerRank: '鑽石', access: 'vip', isVip: true, rating: 4, ratingCount: 3, favorited: true })
];
const search = (query: string) => searchTracks(LIST, readFilters(new URLSearchParams(query))).map(track => track.id).join('');

test('首頁搜尋：多個詞都要符合，不分空白、大小寫、全形半形、台臺', () => {
  for (const [q, ids] of [['', 'abc'], ['成功之路', 'a'], ['彭建屏 成功', 'a'], ['ｓｔｅｐＯＮＥ', 'a'], ['臺中', 'a'], ['夢想 時間', ''], ['事業', 'b'], ['  彭建屏  ', 'ac'], ['100%', 'a']]) assert.equal(search(new URLSearchParams({ q }).toString()), ids, q);
});

test('首頁篩選與排序：條件可以疊加，私密錄音排最後，網址來回轉換不會走樣', () => {
  for (const [query, ids] of [['sort=hot', 'abc'], ['sort=rating', 'bac'], ['sort=old', 'bac'], ['length=90', 'b'], ['length=30', 'ac'], ['heard=part', 'b'], ['heard=new&playable=1', 'a'], ['battery=locked', 'b'], ['battery=unlocked', ''], ['badge=執行專才鑽石', 'b'],
    ['speaker=彭建屏', 'ac'], ['fav=1', 'c'], ['kw=夢想&kw=100%25+投入', 'a'], ['kw=夢想&kw=沒有', ''], ['sort=亂寫&length=亂寫', 'abc']] as const) assert.equal(search(query), ids, query);
  const filters = readFilters(new URLSearchParams('q=a+b&kw=100%25+投入&kw=夢想'));
  assert.deepEqual(readFilters(new URL(homeLink(filters), 'https://x').searchParams), filters);
  assert.deepEqual(keywordChoices(LIST, readFilters(new URLSearchParams('kw=夢想&fav=1'))), [['夢想', 0]], '已選的關鍵字就算沒有結果也要能取消');
  assert.deepEqual(activeFilters(filters).map(item => item.label), ['#100% 投入', '#夢想']);
});

test('講師整理：獎銜取最高、照片優先用個人照、列出共同演講人', () => {
  const speakers = groupSpeakers(LIST);
  const peng = speakers.find(speaker => speaker.name === '彭建屏')!;
  assert.deepEqual([peng.rank, peng.photo.id, peng.tracks.length, peng.partners, peng.rating, peng.ratingCount], ['皇冠', 'c', 2, ['洪美香'], 4, 3]);
  assert.deepEqual(searchSpeakers(speakers, '', 'rank').map(speaker => speaker.name), ['彭建屏', '洪美香', '王凱']);
  assert.deepEqual(searchSpeakers(speakers, '執行專才', '').map(speaker => speaker.name), ['王凱']);
  assert.deepEqual([plainRank('GAR創辦人皇冠大使'), plainRank('鑽石'), plainRank('執行專才鑽石 GAR全球獎銜')], ['創辦人皇冠大使', '鑽石', '執行專才鑽石']);
});
