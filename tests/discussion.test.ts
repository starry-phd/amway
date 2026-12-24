import assert from 'node:assert/strict';
import test from 'node:test';
import { createComment } from '../app/server/modules/discussion';
import { settleRewards } from '../app/server/rewards';
import { threads } from '../app/web/features/comments/threads';
import { testApp, type TestApp } from './support/app';

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', name: '杜杜龍', role: '超級管理員', rank: '鑽石級以上', batteries: 0 });
  await app.member({ id: 'auditor', name: '林審核', role: '獎銜審核員', batteries: 0 });
  await app.member({ id: 'silver', name: '王小銀', rank: '銀章', batteries: 0 });
  await app.member({ id: 'short', name: '王小', batteries: 0 });
  await app.member({ id: 'platinum', name: '陳白金', rank: '白金', batteries: 0 });
  app.track({ id: 'open', commentStickerReward: 2 });
  app.track({ id: 'gold', requiredRank: '金章', commentStickerReward: 2 });
  app.track({ id: 'paid', stickerUnlockCost: 5, commentStickerReward: 3 });
  await app.call('GET', '/api/session');
  return app;
};
const post = (app: TestApp, as: string, content: string, more: object = {}, track = 'open') => app.call('POST', `/api/tracks/${track}/comments`, { as, body: { content, ...more } });
const list = async (app: TestApp, as: string, track = 'open') => (await app.call('GET', `/api/tracks/${track}/comments`, { as })).data.comments as any[];
const listened = (app: TestApp, listener: string, trackId = 'open') => app.db.insert('listens', { trackId, listener, progress: 100, firstAt: 1, lastAt: 2, completedAt: 2 });
const batteries = async (app: TestApp, as: string) => (await app.call('GET', '/api/session', { as })).data.me.batteries;
const notices = (app: TestApp, userId: string) => app.db.rows('SELECT type,title,link FROM member_notifications WHERE userId=? ORDER BY createdAt,id', userId);

test('會員與訪客留言：會員顯示目前的名字，訪客要有暱稱而且不能冒用會員的名字', async () => {
  const app = await setup();
  const { status, data } = await post(app, 'silver', '  很受用  ');
  assert.equal(status, 200);
  assert.deepEqual([data.comment.content, data.comment.author.name, data.comment.author.rank, data.comment.kind, data.comment.mine, data.comment.canDelete], ['很受用', '王小銀', '銀章', 'member', true, true]);
  assert.equal((await post(app, 'visitor', '你好')).data.error, '請先取一個暱稱');
  assert.equal((await post(app, 'visitor', '你好', { name: '王小銀' })).status, 409);
  assert.equal((await post(app, 'visitor', '你好', { name: '熱情的海豚' })).status, 200);
  app.central.sqlite.exec("UPDATE profiles SET name='王大銀' WHERE userId='silver'");
  const seen = await list(app, 'stranger');
  assert.deepEqual(seen.map(c => [c.author.name, c.kind, c.mine, c.canDelete]), [['熱情的海豚', 'guest', false, false], ['王大銀', 'member', false, false]]);
  assert.doesNotMatch(JSON.stringify(seen), /@example|guest-|deviceId/);
  assert.equal((await app.call('GET', '/api/tracks/open', { as: 'silver' })).data.comments, 2);
});

test('聽不到的錄音不能留言；空白、太長、回覆不存在的心得都會擋下', async () => {
  const app = await setup();
  assert.equal((await post(app, 'silver', '想聽', {}, 'gold')).status, 403);
  assert.equal((await post(app, 'silver', '想聽', {}, 'paid')).status, 402);
  assert.equal((await post(app, 'visitor', '想聽', { name: '白兔' }, 'gold')).status, 401);
  assert.equal((await post(app, 'silver', '   ')).status, 400);
  assert.equal((await post(app, 'silver', '長'.repeat(2001))).status, 400);
  assert.equal((await post(app, 'silver', '回覆', { replyToId: 'c-none' })).status, 409);
  assert.equal((await post(app, 'silver', '在別場的心得', {}, 'open')).status, 200);
});

test('每分鐘的留言次數有上限，訪客比會員少', async () => {
  const app = await setup();
  for (let i = 0; i < 3; i += 1) assert.equal((await post(app, 'visitor', `第${i}則`, { name: '白兔' })).status, 200);
  assert.equal((await post(app, 'visitor', '再一則', { name: '白兔' })).status, 429);
  for (let i = 0; i < 8; i += 1) assert.equal((await post(app, 'silver', `第${i}則`)).status, 200);
  assert.equal((await post(app, 'silver', '再一則')).status, 429);
});

test('編輯只有本人可以；刪除是本人、超級管理員，審核員只能刪訪客的', async () => {
  const app = await setup();
  const mine = (await post(app, 'silver', '原文')).data.comment.id;
  const guest = (await post(app, 'visitor', '訪客留言', { name: '白兔' })).data.comment.id;
  for (const as of ['owner', 'short', 'visitor']) assert.equal((await app.call('PUT', `/api/comments/${mine}`, { as, body: { content: '竄改' } })).status, 403, as);
  assert.equal((await app.call('PUT', `/api/comments/${mine}`, { as: 'silver', body: { content: '改好了' } })).status, 200);
  assert.equal((await app.call('PUT', `/api/comments/${guest}`, { as: 'visitor', body: { content: '訪客改好了' } })).status, 200);
  const seen = await list(app, 'silver');
  assert.deepEqual(seen.map(c => c.content).sort(), ['改好了', '訪客改好了']);
  assert.ok(seen.every(c => c.editedAt));
  for (const [as, id, status] of [['short', mine, 403], ['auditor', mine, 403], ['visitor2', guest, 403], ['auditor', guest, 200], ['owner', mine, 200], ['owner', mine, 404]] as const) {
    assert.equal((await app.call('DELETE', `/api/comments/${id}`, { as })).status, status, `${as} ${id}`);
  }
});

test('刪除上層心得時，底下的回覆會留下來', async () => {
  const app = await setup();
  const root = (await post(app, 'silver', '主題')).data.comment.id;
  const reply = (await post(app, 'short', '回覆一', { replyToId: root })).data.comment.id;
  const deep = (await post(app, 'platinum', '回覆二', { replyToId: reply })).data.comment.id;
  await app.call('DELETE', `/api/comments/${reply}`, { as: 'short' });
  assert.equal((await list(app, 'silver')).find(c => c.id === deep).replyToId, root);
  await app.call('DELETE', `/api/comments/${root}`, { as: 'silver' });
  assert.deepEqual((await list(app, 'silver')).map(c => [c.id, c.replyToId]), [[deep, null]]);
});

test('按讚：一人一次、不能按自己的、第一次有獎勵、收回再按不重複給', async () => {
  const app = await setup();
  const { id } = (await post(app, 'silver', '好文')).data.comment;
  const like = (as: string, on: boolean) => app.call('PUT', `/api/comments/${id}/like`, { as, body: { on } });
  assert.equal((await like('silver', true)).status, 400);
  assert.deepEqual((await like('short', true)).data, { likes: 1, reward: 0.1 });
  assert.deepEqual((await like('short', true)).data, { likes: 1, reward: 0 });
  assert.deepEqual((await like('platinum', true)).data, { likes: 2, reward: 0.2 }, '白金以上加倍');
  assert.deepEqual((await like('visitor', true)).data, { likes: 3, reward: 0 });
  assert.equal((await like('short', false)).data.likes, 2);
  assert.deepEqual((await like('short', true)).data, { likes: 3, reward: 0 });
  assert.equal(await batteries(app, 'short'), 0.1);
  assert.deepEqual(notices(app, 'silver').map(n => n.title), ['王小 喜歡你的心得', '陳白金 喜歡你的心得']);
  assert.deepEqual((await list(app, 'short')).map(c => [c.likes, c.liked]), [[3, true]]);
});

test('心得獎勵：聽完才給、每場一次、先留言後聽完會補發', async () => {
  const app = await setup();
  assert.deepEqual((({ reward, waiting }) => [reward, waiting])((await post(app, 'silver', '還沒聽完')).data), [0, 2]);
  assert.equal(await batteries(app, 'silver'), 0);
  listened(app, 'silver');
  const viewer = { id: 'silver', centralId: 'silver', role: 'member', rank: '銀章', rankApproved: true, canUpload: false } as any;
  assert.equal(await settleRewards(app.env, viewer, 'open'), 2);
  assert.equal(await settleRewards(app.env, viewer), 0);
  assert.deepEqual((({ reward, waiting }) => [reward, waiting])((await post(app, 'silver', '第二則')).data), [0, 0]);
  assert.equal(await batteries(app, 'silver'), 2);
  listened(app, 'platinum');
  assert.equal((await post(app, 'platinum', '聽完了')).data.reward, 4, '白金以上加倍');
});

test('留言、刪除、再留言不會重複賺；花掉了也要收回', async () => {
  const app = await setup();
  listened(app, 'silver');
  const { comment, reward } = (await post(app, 'silver', '心得')).data;
  assert.equal(reward, 2);
  app.central.sqlite.exec("INSERT INTO battery_transactions(id,userId,deltaUnits,balanceAfterUnits,type,sourceApp,description,uniqueKey,createdAt) VALUES('spent','silver',-15,5,'x','echostars','花掉','spent',1)");
  assert.equal((await app.call('DELETE', `/api/comments/${comment.id}`, { as: 'silver' })).data.returned, 2);
  assert.equal(await batteries(app, 'silver'), -1.5);
  assert.equal((await post(app, 'silver', '再留一次')).data.reward, 0);
  assert.equal(await batteries(app, 'silver'), -1.5);
  // 餘額是負的也要能繼續拿獎勵
  const other = (await post(app, 'short', '別人的心得')).data.comment.id;
  assert.equal((await app.call('PUT', `/api/comments/${other}/like`, { as: 'silver', body: { on: true } })).data.reward, 0.1);
});

test('回覆獎勵：回覆自己不給，同一場錄音合計有上限', async () => {
  const app = await setup();
  await app.call('GET', '/api/session', { as: 'silver' });
  for (const [key, valueUnits] of [['reply_reward_units', 10], ['comment_thread_cap_units', 35]]) app.db.insert('sticker_settings', { key, valueUnits, updatedAt: 1 });
  listened(app, 'silver');
  const theirs = (await post(app, 'short', '主題')).data.comment.id;
  const own = await post(app, 'silver', '我的心得');
  assert.equal(own.data.reward, 2);
  const reply = async (replyToId: string) => (await post(app, 'silver', '回覆', { replyToId })).data.reward;
  assert.equal(await reply(own.data.comment.id), 0);
  assert.equal(await reply(theirs), 1);
  assert.equal(await reply(theirs), 0.5, '只補到上限');
  assert.equal(await reply(theirs), 0);
  assert.equal(await batteries(app, 'silver'), 3.5);
});

test('回覆與提及會通知對方，長名字優先，刪除後通知一起消失', async () => {
  const app = await setup();
  const root = (await post(app, 'silver', '主題')).data.comment.id;
  const { id } = (await post(app, 'platinum', '@王小銀 謝謝 ＠杜杜龍 也來看', { replyToId: root })).data.comment;
  assert.deepEqual(notices(app, 'silver'), [{ type: 'comment_reply', title: '陳白金 回覆了你的心得', link: `/track/open#c-${id}` }]);
  assert.deepEqual(notices(app, 'owner').map(n => n.type), ['comment_mention']);
  assert.deepEqual(notices(app, 'short'), []);
  await app.call('DELETE', `/api/comments/${id}`, { as: 'platinum' });
  assert.deepEqual([...notices(app, 'silver'), ...notices(app, 'owner')], []);
});

test('通知頁：分類、未讀、頭像與新錄音；讀過後未讀歸零', async () => {
  const app = await setup();
  app.track({ id: 'fresh', title: '新的一場', speakerAvatar: '/api/r2/file/cover%2Fa.jpg' });
  app.track({ id: 'secret', requiredRank: '白金', authorizedOnlyVisible: 1 });
  app.db.sqlite.exec(`UPDATE tracks SET createdAt=${Date.now()} WHERE id IN ('fresh','secret')`);
  app.db.insert('member_notifications', { id: 'n1', userId: 'silver', type: 'battery_grant', title: '收到電池', message: '杜杜龍送你 1 顆', createdAt: 5 });
  const root = (await post(app, 'silver', '主題')).data.comment.id;
  await post(app, 'platinum', '同感', { replyToId: root });
  const { data } = await app.call('GET', '/api/notifications', { as: 'silver' });
  assert.deepEqual(data.items.map((n: any) => [n.kind, n.unread, n.person?.name ?? '']), [['reply', true, '陳白金'], ['battery', true, '']]);
  assert.ok(data.tracks.some((t: any) => t.id === 'fresh' && t.thumb === '/media/thumb/a.jpg') && !data.tracks.some((t: any) => t.id === 'secret'));
  assert.equal(data.pendingAudits, 0);
  assert.equal((await app.call('GET', '/api/session', { as: 'silver' })).data.me.unread, 2);
  await app.call('POST', '/api/notifications/read', { as: 'silver', body: {} });
  assert.equal((await app.call('GET', '/api/session', { as: 'silver' })).data.me.unread, 0);
  await app.member({ id: 'waiting', rank: '白金', approved: false });
  assert.equal((await app.call('GET', '/api/notifications', { as: 'auditor' })).data.pendingAudits, 1);
  assert.equal((await app.call('GET', '/api/notifications/newcomers')).status, 401);
  const { newcomers } = (await app.call('GET', '/api/notifications/newcomers', { as: 'silver' })).data;
  assert.ok(newcomers.some((n: any) => n.person.name === '陳白金') && !newcomers.some((n: any) => n.person.id === 'waiting'));
});

test('AI 回答：顯示成講師、去掉重複的聲明、提問的人收到通知', async () => {
  const app = await setup();
  app.db.sqlite.exec("UPDATE tracks SET speakerRank='皇冠大使' WHERE id='open'");
  const question = (await post(app, 'silver', '@胡志鋼 怎麼開始？')).data.comment.id;
  app.db.insert('comments', { id: 'qa-old', trackId: 'open', authorName: '胡志鋼', authorAvatar: '/api/r2/file/cover%2Fhu.jpg', authorBadge: 'AI_SPEAKER', authorEmail: '', content: '先列名單。\n<本留言由ai回覆，僅供參考，非本人回覆！>', createdAt: 5, replyToId: question });
  const track = app.db.rows("SELECT * FROM tracks WHERE id='open'")[0];
  await createComment(app.env, track, { speaker: '胡志鋼', avatar: track.speakerAvatar || '' }, '每天三通電話。', question);
  assert.equal((await list(app, 'silver')).filter(c => c.kind === 'ai').length, 0, '問答在自己的留言板');
  for (const { id } of app.db.rows("SELECT id FROM comments WHERE authorBadge='AI_SPEAKER'")) await post(app, 'silver', '謝謝', { replyToId: id });
  const [fresh, old] = (await list(app, 'silver')).filter(c => c.kind === 'ai');
  assert.deepEqual([old.content, old.author.name, old.author.rank, old.author.avatar, old.mine], ['先列名單。', '胡志鋼', '皇冠大使', '/media/thumb/hu.jpg', false]);
  assert.equal(fresh.content, '每天三通電話。');
  assert.deepEqual(notices(app, 'silver').map(n => n.title), ['胡志鋼（AI）回答了你的提問']);
  assert.equal((await app.call('DELETE', '/api/comments/qa-old', { as: 'auditor' })).status, 200);
});

test('舊資料：Email 對應會員、去掉自動加的 @、過去的回覆補成已讀通知', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', name: '王小銀' });
  await app.member({ id: 'short', name: '王小' });
  app.track({ id: 'open' });
  const row = { trackId: 'open', authorAvatar: '', likedBy: '[]' };
  app.db.insert('comments', { ...row, id: 'c-1', authorName: '舊名字', authorEmail: 'Silver@example.com', content: '第一則', createdAt: 10 });
  app.db.insert('comments', { ...row, id: 'c-2', authorName: '王小', authorEmail: 'short@example.com', content: '@舊名字 謝謝', createdAt: 20, replyToId: 'c-1', replyToAuthor: '舊名字' });
  app.db.insert('comments', { ...row, id: 'c-3', authorName: '離開的人', authorEmail: 'gone@example.com', content: '再見', createdAt: 5 });
  app.db.insert('comments', { ...row, id: 'c-4', authorName: '白兔', authorAvatar: '兔', deviceId: 'dev-1', content: '路過', createdAt: 1 });
  app.db.insert('member_notifications', { id: 'n1', userId: 'silver', type: 'sticker_grant', title: '收到貼紙', message: '幫你加了 3 張貼紙', createdAt: 5 });
  assert.deepEqual((await list(app, 'silver')).map(c => [c.content, c.author.name, c.kind]), [['謝謝', '王小', 'member'], ['第一則', '王小銀', 'member'], ['再見', '離開的人', 'member'], ['路過', '白兔', 'guest']]);
  const { data } = await app.call('GET', '/api/notifications', { as: 'silver' });
  assert.deepEqual(data.items.map((n: any) => [n.title, n.message, n.link, n.unread]), [['王小 回覆了你的心得', '@舊名字 謝謝', '/track/open#c-c-2', false], ['收到電池', '幫你加了 3 顆電池', '/battery', true]]);
});

test('畫面用的分串：回覆的回覆收在同一串，上層不見的自成一串', () => {
  const comment = (id: string, createdAt: number, replyToId: string | null = null, likes = 0) => ({ id, createdAt, replyToId, likes }) as any;
  const all = [comment('d', 5, 'gone'), comment('c', 4, 'b'), comment('b', 3, 'a'), comment('e', 2, null, 9), comment('a', 1)];
  assert.deepEqual(threads(all, 'new').map(t => [t.root.id, t.replies.map(r => r.id)]), [['d', []], ['e', []], ['a', ['b', 'c']]]);
  assert.deepEqual(threads(all, 'top').map(t => t.root.id), ['e', 'd', 'a']);
});

test('可以 @ 的會員名單只給會員，不含停用的人與 Email', async () => {
  const app = await setup();
  app.db.sqlite.exec("UPDATE users SET isBlocked=1 WHERE id='short'");
  assert.equal((await app.call('GET', '/api/mentions')).status, 401);
  const { data } = await app.call('GET', '/api/mentions', { as: 'silver' });
  assert.deepEqual(data.people.map((p: any) => p.name).sort(), ['杜杜龍', '林審核', '陳白金'].sort());
  assert.doesNotMatch(JSON.stringify(data), /@/);
});
