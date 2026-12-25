import assert from 'node:assert/strict';
import test from 'node:test';
import { sign } from '../app/server/core/config';
import { heardBetween } from '../app/server/modules/listening';
import { pickFeatured, pickNext, resumePoint } from '../app/shared/listening';
import { taiwanDay } from '../app/shared/time';
import { testApp, token, type TestApp } from './support/app';

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上' });
  await app.member({ id: 'auditor', role: '獎銜審核員', rank: '翡翠' });
  await app.member({ id: 'silver', rank: '銀章', batteries: 10 });
  await app.member({ id: 'other', rank: '銀章' });
  app.track({ id: 'open', durationSeconds: 600, commentStickerReward: 3 });
  app.track({ id: 'second', durationSeconds: 600, categories: '["營養"]' });
  app.track({ id: 'gold', requiredRank: '金章' });
  app.track({ id: 'paid', stickerUnlockCost: 5 });
  await app.call('GET', '/api/session');
  return app;
};
type Report = { position: number; playing?: boolean; rate?: number; duration?: number; ago?: number; id?: string };
/** 距離上次回報過了 after 秒再送：直接把資料庫裡的「上次時間」往前撥。 */
async function report(app: TestApp, as: string, after: number, { position, playing = true, rate = 1, duration = 600, ago, id = 'open' }: Report) {
  app.db.sqlite.exec(`UPDATE listens SET lastAt=lastAt-${after * 1000}`);
  return app.call('POST', `/api/tracks/${id}/listen`, { as, body: { position, duration, rate, playing, ago } });
}
const row = (app: TestApp, listener = 'silver', id = 'open') => app.db.rows('SELECT * FROM listens WHERE listener=? AND trackId=?', listener, id)[0];
const balance = async (app: TestApp, as = 'silver') => (await app.call('GET', '/api/session', { as })).data.me.batteries;
/** 從頭到尾正常聽，每 30 秒回報一次。 */
async function hear(app: TestApp, as: string, { from = 0, to = 600, rate = 1, id = 'open' } = {}) {
  await report(app, as, 0, { position: from, rate, id });
  const rewards: number[] = [];
  for (let position = from; position < to;) {
    position = Math.min(to, position + 30 * rate);
    const { data } = await report(app, as, 30, { position, rate, playing: position < to, id });
    if (data.reward) rewards.push(data.reward);
    if (position >= to) return { ...data, rewards };
  }
}

test('兩次回報之間聽了幾秒：取時間與位置較小的，暫停中不算', () => {
  const last = { position: 100, lastAt: 0, playing: 1 };
  assert.equal(heardBetween(last, { position: 115, rate: 1, at: 15_000 }), 15);
  assert.equal(heardBetween(last, { position: 130, rate: 2, at: 15_000 }), 30);
  assert.equal(heardBetween(last, { position: 5000, rate: 1, at: 10_000 }), 11);
  assert.equal(heardBetween(last, { position: 5000, rate: 16, at: 10_000 }), 10 * 2.3 * 1.1);
  assert.equal(heardBetween(last, { position: 50, rate: 1, at: 10_000 }), 0);
  assert.equal(heardBetween({ ...last, playing: 0 }, { position: 5000, rate: 1, at: 9e6 }), 0);
  assert.equal(heardBetween(null, { position: 600, rate: 1, at: 9e6 }), 0);
});

test('接著播的位置：剛開頭與結尾附近都從頭開始', () => {
  const at = (position: number) => resumePoint({ duration: 600, listen: { position } });
  assert.deepEqual([at(5), at(300), at(569), at(570), resumePoint({ duration: 600, listen: null })], [0, 300, 569, 0, 0]);
});

test('正常聽完會完成一次，心得獎勵只發一次；再聽、刪掉紀錄重聽都不會再發', async () => {
  const app = await setup();
  app.db.insert('comments', { id: 'c1', trackId: 'open', authorId: 'silver', authorName: 'S', content: '很棒', createdAt: 1 });
  app.db.insert('sticker_comment_rewards', { commentId: 'c1', userId: 'silver', trackId: 'open', rewardUnits: 30, kind: 'comment_reward', createdAt: 1 });
  await report(app, 'silver', 0, { position: 0 });
  const half = await report(app, 'silver', 300, { position: 300 });
  assert.deepEqual([half.data.progress, half.data.completed, half.data.reward], [50, false, undefined]);
  const end = await report(app, 'silver', 300, { position: 600, playing: false });
  assert.deepEqual([end.data.progress, end.data.completed, end.data.reward], [100, true, 3]);
  assert.equal(await balance(app), 13);
  const { completedAt } = row(app);
  const again = await hear(app, 'silver');
  assert.deepEqual([again.completed, again.rewards, row(app).completedAt], [true, [], completedAt]);
  assert.equal((await app.call('DELETE', '/api/listening/open', { as: 'silver' })).status, 200);
  assert.equal(row(app), undefined);
  const fresh = await hear(app, 'silver');
  assert.deepEqual([fresh.completed, fresh.rewards], [true, []]);
  assert.equal(await balance(app), 13);
});

test('用 2 倍速聽完也算，時間只要一半', async () => {
  const app = await setup();
  assert.equal((await hear(app, 'silver', { rate: 2 })).completed, true);
  assert.ok(row(app).heard > 590 && row(app).heard <= 600);
});

test('拖到最後不算聽完，回頭補聽夠了才算', async () => {
  const app = await setup();
  await report(app, 'silver', 0, { position: 0 });
  await report(app, 'silver', 30, { position: 30, playing: false });
  // 暫停一小時後拖到結尾
  const dragged = await report(app, 'silver', 3600, { position: 595 });
  assert.deepEqual([dragged.data.progress, dragged.data.completed], [99, false]);
  assert.equal((await report(app, 'silver', 5, { position: 600, playing: false })).data.completed, false);
  assert.equal(Math.round(row(app).heard), 35);
  assert.equal((await hear(app, 'silver', { from: 30, to: 480 })).completed, true, '最遠播到過結尾，補聽到八成就算');
});

test('連續謊報、亂報速度或長度都不算聽完', async () => {
  const app = await setup();
  for (let i = 0; i < 60; i += 1) await report(app, 'silver', 0, { position: i * 10 + 10 });
  for (const lie of [{ position: 600, rate: 16 }, { position: 600, duration: 1 }, { position: 5, duration: 5 }]) {
    await report(app, 'silver', 0, { position: 0 });
    assert.equal((await report(app, 'silver', 1, lie)).data.completed, false);
  }
  assert.ok(row(app).heard < 10);
  assert.equal(row(app).duration, 600);
  const both = await Promise.all([report(app, 'silver', 30, { position: 100 }), report(app, 'silver', 0, { position: 100 })]);
  assert.deepEqual(both.map(({ status }) => status), [200, 200]);
  assert.equal(app.db.rows('SELECT COUNT(*) AS n FROM listens')[0].n, 1);
  assert.equal((await app.call('POST', '/api/tracks/open/listen', { as: 'silver', body: { position: -1, duration: 600, rate: 1, playing: true } })).status, 400);
});

test('沒有網路時先存著的回報，補送後照樣算；補送不能超過實際經過的時間，也不會蓋掉較新的進度', async () => {
  const app = await setup();
  await report(app, 'silver', 0, { position: 0, playing: false });
  // 出門一小時沒有網路：55 分鐘前開始聽，45 分鐘前聽完
  await report(app, 'silver', 3600, { position: 0, ago: 3300 });
  const { data } = await report(app, 'silver', 0, { position: 600, playing: false, ago: 2700 });
  assert.equal(data.completed, true);

  await report(app, 'other', 0, { position: 0, ago: 9000 });
  assert.equal((await report(app, 'other', 0, { position: 600, playing: false })).data.completed, false, '第一次回報不採信「很久以前」');
  assert.equal((await report(app, 'other', 0, { position: 20, ago: 50 })).data.position, 600, '比已知還舊的回報不採用');
});

test('沒有權限不能回報', async () => {
  const app = await setup();
  const status = async (as: string, id: string) => (await report(app, as, 0, { position: 1, id })).status;
  assert.deepEqual([await status('guest', 'gold'), await status('silver', 'gold'), await status('silver', 'paid'), await status('silver', 'none'), await status('owner', 'gold')], [401, 403, 402, 404, 200]);
  assert.equal(app.db.rows('SELECT COUNT(*) AS n FROM listens')[0].n, 1);
});

test('連續播放中的回報不重查權限（省讀取列數），但聽完那一刻與中斷很久之後一定會查', async () => {
  const app = await setup();
  await hear(app, 'silver', { to: 300 });
  const queries: string[] = [];
  const prepare = app.db.prepare.bind(app.db);
  app.db.prepare = sql => { queries.push(sql); return prepare(sql); };
  await report(app, 'silver', 30, { position: 330 });
  assert.ok(!queries.some(sql => sql.includes('FROM tracks')), '一般回報不該讀錄音表');
  app.db.sqlite.exec("UPDATE tracks SET requiredRank='鑽石' WHERE id='open'");
  assert.equal((await report(app, 'silver', 240, { position: 570 })).status, 403);
  assert.equal(row(app).completedAt, null);
  assert.equal((await report(app, 'silver', 601, { position: 20 })).status, 403);
  assert.equal(row(app).position, 570);
});

test('登入後合併這台裝置訪客的紀錄，只併一次，湊滿就算聽完', async () => {
  const app = await setup();
  await hear(app, 'phone', { to: 300 });
  await hear(app, 'phone', { id: 'second' });
  await hear(app, 'silver', { from: 300 });
  assert.equal(row(app).completedAt, null);
  app.db.insert('comments', { id: 'c1', trackId: 'open', authorId: 'silver', authorName: 'S', content: '很棒', createdAt: 1 });
  app.db.insert('sticker_comment_rewards', { commentId: 'c1', userId: 'silver', trackId: 'open', rewardUnits: 30, kind: 'comment_reward', createdAt: 1 });
  const visitor = app.db.rows("SELECT DISTINCT listener FROM listens WHERE listener LIKE 'guest-%'");
  assert.equal(visitor.length, 1);
  // 同一台裝置登入：帶著訪客 Cookie，換成會員身分
  const cookie = `echo_guest=${visitor[0].listener}.${await sign(app.env, `guest:${visitor[0].listener}`)}; echostars_session=${token('silver')}`;
  const claim = () => app.call('POST', '/api/listening/claim', { as: 'phone', body: {}, headers: { Cookie: cookie } });
  assert.deepEqual((await claim()).data, { merged: 2, reward: 3 });
  assert.ok(row(app).completedAt && row(app, 'silver', 'second').completedAt);
  assert.equal(Math.round(row(app).heard), 600);
  assert.deepEqual((await claim()).data, { merged: 0, reward: 0 });
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM listens WHERE listener LIKE 'guest-%'")[0].n, 0);
  assert.equal((await app.call('POST', '/api/listening/claim', { as: 'phone', body: {} })).status, 401);
});

test('學習紀錄：只看得到自己的，審核員以上可以看別人，清除只影響自己', async () => {
  const app = await setup();
  await hear(app, 'silver');
  await report(app, 'silver', 0, { position: 0, id: 'second' });
  await report(app, 'silver', 60, { position: 60, id: 'second', playing: false });
  await hear(app, 'other');
  app.db.insert('track_ratings', { trackId: 'open', actor: 'silver', score: 4, createdAt: 1 });
  app.db.insert('comments', { id: 'c1', trackId: 'open', authorId: 'silver', authorEmail: 'silver@example.com', authorName: 'S', content: '收穫很多', createdAt: 1 });
  const { data } = await app.call('GET', '/api/listening', { as: 'silver' });
  assert.deepEqual(data.entries.map((e: any) => [e.id, e.progress, e.completed, e.heard, e.rating, e.comment]).sort(), [['open', 100, true, 600, 4, '收穫很多'], ['second', 10, false, 60, 0, '']]);
  assert.deepEqual([data.summary.completed, data.summary.unfinished, data.summary.seconds, data.summary.streak, data.summary.week.at(-1), data.summary.comments], [1, 1, 660, 1, 660, 1]);
  assert.deepEqual(data.summary.topCategories.map((c: any) => c.name).sort(), ['事業', '營養']);
  assert.doesNotMatch(JSON.stringify(data), /@example|uploads/);
  assert.equal((await app.call('GET', '/api/listening')).status, 401);
  assert.equal((await app.call('GET', '/api/listening?member=other', { as: 'silver' })).status, 403);
  assert.equal((await app.call('GET', '/api/listening?member=silver', { as: 'auditor' })).data.person.name, 'silver');
  assert.equal((await app.call('GET', '/api/listening?member=nobody', { as: 'owner' })).status, 404);
  assert.equal((await app.call('DELETE', '/api/listening', { as: 'silver' })).status, 200);
  const cleared = (await app.call('GET', '/api/listening', { as: 'silver' })).data;
  assert.deepEqual([cleared.entries, cleared.summary.seconds, cleared.summary.streak], [[], 0, 0]);
  assert.ok(row(app, 'other').completedAt);
});

test('升級：舊的收聽進度補上最遠位置與聽過的日期', async () => {
  const app = await testApp();
  await app.member({ id: 'silver', rank: '銀章' });
  app.track({ id: 'open' });
  const now = Date.now();
  app.db.insert('playback_memories', { key: 'k', trackId: 'open', userIdentifier: 'silver', memberId: 'silver', currentTime: 40, duration: 100, progressPercent: 90, lastPlayedAt: now, completed: 0, firstListenDate: '2026/10/05' });
  const { data } = await app.call('GET', '/api/listening', { as: 'silver' });
  assert.deepEqual([data.entries[0].position, data.entries[0].heard, data.summary.streak, data.summary.days], [40, 90, 1, 2]);
  assert.equal(row(app).furthest, 90);
  assert.deepEqual(app.db.rows('SELECT day FROM listen_days ORDER BY day').map(r => r.day), ['2026-10-05', taiwanDay(now)]);
});

test('更新紀錄：任何人都能看，只有超級管理員能改', async () => {
  const app = await setup();
  const body = { date: '2026-12-01', title: '新功能', notes: ['多了睡眠計時'] };
  assert.equal((await app.call('PUT', '/api/changelog/4.0', { as: 'auditor', body })).status, 403);
  assert.equal((await app.call('PUT', '/api/changelog/4.0', { as: 'owner', body: { ...body, notes: [] } })).status, 400);
  assert.equal((await app.call('PUT', '/api/changelog/4.0', { as: 'owner', body: { ...body, title: '草稿' } })).status, 200);
  await app.call('PUT', '/api/changelog/4.0', { as: 'owner', body });
  assert.deepEqual((await app.call('GET', '/api/changelog')).data, { releases: [{ id: '4.0', ...body }] });
  await app.call('DELETE', '/api/changelog/4.0', { as: 'owner' });
  assert.deepEqual((await app.call('GET', '/api/changelog')).data, { releases: [] });
});

test('播完隨機播下一場：只挑聽得到、還沒聽過的，都聽過了就停', () => {
  const track = (id: string, access = 'play', listen: object | null = null) => ({ id, access, listen: listen && { position: 0, progress: 0, completed: false, lastAt: 1, ...listen } }) as Parameters<typeof pickNext>[0][number];
  const tracks = [track('locked', 'rank'), track('login', 'login'), track('done', 'play', { completed: true }), track('half', 'play', { position: 900, progress: 40 }), track('replayed', 'play', { progress: 60 }),
    track('new-1'), track('touched', 'play', { position: 4 }), track('new-2')];
  const picks = (played: string[]) => [...new Set(Array.from({ length: 50 }, (_, i) => pickNext(tracks, new Set(played), () => i / 50)?.id))];
  assert.deepEqual(picks([]), ['new-1', 'touched', 'new-2'], '每一場都有機會；點錯幾秒不算聽過');
  assert.deepEqual(picks(['new-1']), ['touched', 'new-2'], '這次播過的，紀錄還沒送出去也不重複');
  assert.deepEqual(picks(['new-1', 'touched', 'new-2']), [undefined]);
});

test('首頁推薦：隨機挑能聽或用電池解鎖就能聽、還沒聽過的，同一排裡每個人只出現一次', () => {
  const track = (id: string, speakers: string[], more: object = {}) => ({ id, speakers, access: 'play', unlockCost: 0, requiredRank: '無', listen: null, thumb: '/t.webp', isHidden: false, ...more }) as Parameters<typeof pickFeatured>[0][number];
  const heard = (more: object) => ({ listen: { position: 0, progress: 0, completed: false, lastAt: 1, ...more } });
  const never = [track('locked', ['鎖著的'], { access: 'rank' }), track('guest', ['要登入的'], { access: 'login' }), track('guest-rank', ['要獎銜的'], { access: 'login', unlockCost: 3, requiredRank: '金章' }), track('vip', ['要密碼的'], { access: 'vip' }), track('private', ['私密的'], { isHidden: true }), track('faceless', ['沒照片的'], { thumb: '' }),
    track('done', ['聽完的'], heard({ completed: true })), track('half', ['聽一半的'], heard({ position: 900, progress: 40 })), track('just-now', ['剛剛播過的'])];
  const good = [track('lin-1', ['林沐德']), track('lin-2', ['林沐德']), track('lin-3', ['林沐德', '王小明']), track('wang', ['王小明']), track('wu-1', ['吳彩雲']), track('wu-2', ['吳彩雲Anita']),
    track('touched', ['點錯的'], heard({ position: 4 })), track('a', ['陳一']), track('b', ['陳二']), track('c', ['陳三'], { access: 'battery' }), track('visitor', ['陳四'], { access: 'login', unlockCost: 3 }), track('nameless', [])];
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const draw = (most = 9) => pickFeatured([...never, ...good], new Set(['just-now']), most, random);
  const rows = Array.from({ length: 300 }, () => draw());

  assert.deepEqual([...new Set(rows.flat().map(({ id }) => id))].sort(), good.map(({ id }) => id).sort(), '每一場都有機會，不能推薦的一次都不會出現');
  for (const row of rows) {
    const people = row.flatMap(({ speakers }) => speakers.map(name => name.replace(/[A-Za-z]+$/, '')));
    assert.equal(new Set(people).size, people.length, `人物重複：${people.join('、')}`);
  }
  assert.ok(new Set(rows.map(([first]) => first.id)).size === good.length, '第一張也是隨機的，不是固定放最新的');
  assert.ok(rows.every(({ length }) => length === 8 || length === 9), '不夠九場就少放幾場，不拿聽過的來補');
  assert.equal(draw(3).length, 3);
  assert.deepEqual(pickFeatured(never, new Set(['just-now']), 9), []);
});
