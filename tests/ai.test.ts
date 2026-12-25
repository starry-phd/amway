import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { wholeSentences, writeNextBiography } from '../app/server/ai/biography';
import { markSummaryDirty, writeNextSummary } from '../app/server/ai/summary';
import { evidence, fit, guess, readMarks, relevance, type Passage, type Reading } from '../app/server/ai/library';
import { finalText, QA_MODELS } from '../app/server/ai/models';
import { closeStuckQuestions, compose, limitRow } from '../app/server/ai/qa';
import { checkAnswer, DEFAULT_RULES, tidyAnswer, withNote, withoutNote } from '../app/server/ai/rules';
import { analyzeNextStory, nextBatch, parseClaims } from '../app/server/ai/stories';
import { modelsInUse, review, watchModels } from '../app/server/ai/watch';
import { migrate } from '../app/server/db/migrate';
import { book, newTab, runWorkersAi, settle, spentToday } from '../app/server/ai/budget';
import { answerCostUsd, backupOf, callUsd, FREE_LIMIT, FREE_MODEL, FREE_POINTS, LIMIT_ROWS, mostUsd, OTHER_CHARS, readingChars, routes, toPoints } from '../app/shared/ai';
import { taiwanDay } from '../app/shared/time';
import { conversations, starters } from '../app/web/features/qa/data';
import { testApp, type TestApp } from './support/app';

const GOOD = '我相信你做得到！😊🌟💪 先把名單寫下來，今天就打第一通電話。你想先從誰開始呢？';
const lines = ['我們今天談列名單，先寫下一百個名字。', '打電話的時候要有笑容。', '早睡早起身體好。', '名單要分成三類，熟的先聯絡。', '夢想要寫在紙上。', '每天跟進兩位朋友。', '產品自己先用過。', '會議一定要帶新朋友來。'];
const transcript = (trackId: string, texts = lines) => ({ version: 5, trackId, createdAt: 1000, durationSeconds: 100, text: texts.join('\n'), segments: texts.map((text, i) => ({ id: `s${String(i + 1).padStart(6, '0')}`, start: i * 10, end: i * 10 + 9, text })) });

async function addTranscript(app: TestApp, trackId: string, texts?: string[]) {
  const r2Key = `transcripts/${trackId}/transcript.json`;
  await app.files.put(r2Key, JSON.stringify(transcript(trackId, texts)));
  app.db.insert('transcript_index', { trackId, status: 'ready', r2Key, segmentCount: 8, wordCount: 100, createdAt: 1, updatedAt: 5000 });
}
const speakers = (app: TestApp, trackId: string, ...names: string[]) => names.forEach((speakerName, position) => app.db.insert('track_speakers', { trackId, speakerName, position }));

/** 用量保全查到整個帳號今天用了幾點；okAt 是它最後一次查成功的時間。 */
const guard = (app: TestApp, used: number, okAt = Date.now(), extra = {}) =>
  app.central.sqlite.prepare("INSERT OR REPLACE INTO starryguard_state VALUES('status',?,1)").run(JSON.stringify({ checkedAt: Date.now(), okAt, items: [{ id: 'd1Read', used: 5 }, { id: 'ai', used, included: 10000, ...extra }] }));
const allow = (app: TestApp, dailyUsd: number, model = 'gpt-6-luna') => { for (const [key, value] of [['dailyUsd', dailyUsd], ['model', model]]) app.db.sqlite.exec(`INSERT OR REPLACE INTO qa_settings(key,value,updatedAt) VALUES('${key}','${value}',1)`); };
const spent = (app: TestApp) => app.db.rows('SELECT COALESCE(SUM(points),0) AS points,COALESCE(SUM(micros),0) AS micros FROM ai_spend')[0];

/** 每一種獎銜每天能問幾題、每題幾顆電池；資料庫存的是 0.1 顆。 */
const limit = (app: TestApp, daily: number, cost = 0, rows: readonly string[] = LIMIT_ROWS) => app.db.sqlite.prepare("INSERT OR REPLACE INTO qa_settings(key,value,updatedAt) VALUES('limits',?,1)").run(JSON.stringify(Object.fromEntries(rows.map(name => [name, { daily, cost: cost * 10 }]))));

/** daily 是 0 就不寫進資料庫，用預設的每人每天 1 題。 */
async function setup({ enabled = true, replies = [GOOD] as (string | Error)[], daily = 10, cost = 0 } = {}) {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上', batteries: 5 });
  await app.member({ id: 'auditor', role: '獎銜審核員', rank: '銀章' });
  await app.member({ id: 'newbie', rank: '3%', batteries: 3 });
  await app.member({ id: 'poor', rank: '3%', batteries: 0 });
  await app.member({ id: 'platinum', rank: '白金', batteries: 10 });
  app.track({ id: 'talk', title: '列名單', speaker: '許文雄', speakerRank: '鑽石' });
  app.track({ id: 'empty', speaker: '許文雄' });
  app.track({ id: 'gold', title: '金章場', speaker: '許文雄', requiredRank: '金章' });
  app.track({ id: 'second', title: '跟進', speaker: '許文雄' });
  for (const id of ['talk', 'empty', 'gold', 'second']) speakers(app, id, '許文雄');
  await addTranscript(app, 'talk');
  await addTranscript(app, 'gold', ['列名單的秘密只給金章以上聽。']);
  await addTranscript(app, 'second', ['跟進要在四十八小時內完成。', '跟進的時候先關心對方。']);
  if (daily) limit(app, daily, cost);
  if (enabled) app.db.insert('qa_settings', { key: 'enabled', value: 'true', updatedAt: 1 });
  guard(app, 0);
  const calls: any[] = [];
  app.env.AI = { run: async (model: string, input: any) => {
    calls.push({ model, input });
    const reply = replies[Math.min(calls.length, replies.length) - 1];
    if (reply instanceof Error) throw reply;
    return { response: reply };
  } };
  return { app, calls };
}
const board = '/api/speakers/' + encodeURIComponent('許文雄') + '/qa';
const ask = (app: TestApp, as: string, body: any = {}, trackId = 'talk') => app.call('POST', board, { as, body: { question: '列名單要怎麼開始？', scope: 'all', cost: 0, trackId: trackId || undefined, ...body } });
const qa = (app: TestApp, as: string, trackId = 'talk') => app.call('GET', board + (trackId ? `?track=${trackId}` : ''), { as });
/** 交給 AI 的演講內容。 */
const given = (call: any) => call.input.messages[1].content as string;
const balance = (app: TestApp, id: string) => app.central.rows('SELECT COALESCE(SUM(deltaUnits),0) AS n FROM battery_transactions WHERE userId=?', id)[0].n / 10;
const used = (app: TestApp, identity: string) => app.db.rows('SELECT used FROM qa_daily WHERE identity=? AND day=?', identity, taiwanDay())[0]?.used ?? 0;
const setUsed = (app: TestApp, identity: string, count: number) => app.db.sqlite.exec(`INSERT OR REPLACE INTO qa_daily VALUES('${identity}','${taiwanDay()}',${count})`);

test('讀答案時不會把模型的思考過程當成答案', () => {
  assert.equal(finalText({ response: ' 好 ' }), '好');
  assert.equal(finalText({ choices: [{ message: { content: '好', reasoning_content: '想一想' } }] }), '好');
  assert.equal(finalText({ output: [{ type: 'reasoning', content: [{ text: '想一想' }] }, { type: 'message', content: [{ type: 'output_text', text: '好' }] }] }), '好');
  assert.equal(finalText({ choices: [{ message: { content: null, reasoning_content: '想一想' } }] }), '');
});

test('回答的格式檢查與整理', () => {
  assert.deepEqual(checkAnswer(GOOD, DEFAULT_RULES), []);
  assert.deepEqual(checkAnswer('我相信你可以的！😊🌟💪 你想先從誰開始呢？😊', DEFAULT_RULES), []);
  assert.equal(checkAnswer('根據資料，請列名單。', DEFAULT_RULES).length, 5);
  assert.deepEqual(checkAnswer('隨便', { ...DEFAULT_RULES, qualityEnabled: false }), []);
  assert.equal(tidyAnswer('我說過（03:20）要行動。[1:02:03]\n\n參考資料：\n- 列名單 00:10'), '我說過要行動。');
  assert.equal(withoutNote(withNote(GOOD)), GOOD);
  assert.equal(tidyAnswer(withNote(GOOD)), GOOD);
  assert.equal(tidyAnswer('## 重點\n**先行動**（段落 12）再說'), '重點\n先行動再說');
});

const passage = (n: number, text: string, trackId = 't'): Passage => ({ n, trackId, parts: [{ start: n * 10, text: '各位夥伴' }, { start: n * 10 + 5, text }] });
const reading = (passages: Passage[]): Reading => ({ speaker: '許文雄', passages, talks: [{ id: 't', title: 'T', note: '許文雄主講', facts: [] }, { id: 'u', title: 'U', note: '和李四共同主講', facts: ['去過日本'] }] });

test('讀演講：放得下就全部給；放不下先給最相關的和前後文，再平均取樣，順序不變', () => {
  const all = lines.map((text, i) => passage(i + 1, text));
  assert.ok(relevance('名單的三類是什麼', lines)[3] > relevance('名單的三類是什麼', lines)[0]);
  assert.equal(fit(all, '名單的三類是什麼', 9000), all);
  const long = Array.from({ length: 300 }, (_, i) => passage(i + 1, i === 200 ? '名單要分成三類，熟的先聯絡。' : `第${i}段在講別的事情，天氣很好。`));
  const some = fit(long, '名單的三類是什麼', 1200);
  assert.ok([200, 201, 202].every(n => some.some(item => item.n === n)), '最相關的一段和它的前後文都在');
  assert.ok(some[0].n < 60 && some.at(-1)!.n > 240, '開頭和結尾也有取樣');
  assert.deepEqual(some.map(item => item.n), some.map(item => item.n).sort((a, b) => a - b));
  assert.ok(evidence(reading(long), some).length < 1500);
  const text = evidence(reading([passage(1, lines[0]), passage(2, lines[1], 'u')]), [passage(1, lines[0]), passage(2, lines[1], 'u')]);
  assert.match(text, /第 1 場：T（許文雄主講）\n\[1\] 各位夥伴我們今天談列名單/);
  assert.match(text, /第 2 場：U（和李四共同主講）\n已確認的經歷：去過日本\n\[2\]/);
});

test('出處：編號換成可以跳轉的片段，不存在的編號不算，從最像的那一句開始', () => {
  const book = reading([...lines.map((text, i) => passage(i + 1, text)), passage(20, '另一場也講名單', 'u')]);
  const { text, citations, marked } = readMarks('名單分成三類，熟的先聯絡[4]。每天跟進兩位朋友 ［6，7］，也講名單【20】！別忘了 [99]。', book);
  assert.equal(text, '名單分成三類，熟的先聯絡。每天跟進兩位朋友，也講名單！別忘了。');
  assert.deepEqual(citations.map(item => [item.trackId, item.start]), [['t', 45], ['t', 65], ['u', 205]], '相鄰的兩段只留一個');
  assert.equal(marked, true);
  assert.deepEqual(readMarks('這個我沒有特別講過[0]。', book), { text: '這個我沒有特別講過。', citations: [], marked: true });
  assert.equal(readMarks('沒有標', book).marked, false);
  assert.equal(readMarks('名單要分成三類[3]。', book).citations.length, 1, '標到隔壁一段算對');
  assert.deepEqual(readMarks('打電話的時候要有笑容[8]。', book), { text: '打電話的時候要有笑容。', citations: [], marked: false }, '編號存在但講的不是同一件事，不能當出處');
  assert.deepEqual([guess('把名單分成三類，先聯絡熟的朋友', book)[0].start, guess('xyz', book)], [45, []]);
});

test('提問：AI 讀完他所有聽得到的演講，用講師的名字回答，附出處，並通知發問的人', async () => {
  const { app, calls } = await setup({ daily: 5, replies: ['我相信你做得到！😊🌟💪 先寫一百個名字[1]，四十八小時內跟進[2]。你想先從誰開始呢？'] });
  const before = (await qa(app, 'newbie')).data;
  assert.deepEqual(before.status, { open: true, reason: '', unlimited: false, left: 5, cost: 0, usd: 0 });
  assert.deepEqual([before.speaker, before.talks.map((t: any) => t.id), before.more, before.entries], ['許文雄', ['talk', 'second'], 1, []], '目前這場在前面；金章那場還聽不到');
  const { status, data } = await ask(app, 'newbie');
  assert.equal(status, 200);
  assert.deepEqual([data.entry.status, data.entry.question, data.entry.mine, data.entry.answer.speaker, data.entry.answer.text], ['done', '列名單要怎麼開始？', true, '許文雄', '我相信你做得到！😊🌟💪 先寫一百個名字，四十八小時內跟進。你想先從誰開始呢？']);
  assert.deepEqual(data.entry.answer.citations.map((c: any) => [c.trackId, c.title]), [['talk', '列名單'], ['second', '跟進']]);
  assert.equal(data.status.left, 4);
  const [reply] = app.db.rows("SELECT * FROM comments WHERE id LIKE 'qa-%'");
  assert.deepEqual([reply.authorBadge, reply.authorName, reply.authorEmail, reply.replyToId, reply.content], ['AI_SPEAKER', '許文雄', '', data.entry.id, withNote(data.entry.answer.text)]);
  assert.equal(calls.length, 1);
  assert.match(given(calls[0]), /一百個名字[\s\S]*四十八小時/);
  assert.doesNotMatch(given(calls[0]), /秘密/, '他聽不到的不給');
  assert.match(calls[0].input.messages[2].content, /列名單要怎麼開始/);
  const [notice] = app.db.rows("SELECT * FROM member_notifications WHERE userId='newbie'");
  assert.equal(decodeURIComponent(notice.link), `/speaker/許文雄#c-${reply.id}`);
  assert.doesNotMatch(notice.message, /本留言由/);
  assert.equal(balance(app, 'newbie'), 3);
  // 大家都看得到，也看得到是誰問的；心得區不重複列，心得則數不算
  const others = (await qa(app, 'guest')).data.entries;
  assert.deepEqual([others.length, others[0].mine, others[0].canDelete, others[0].asker.name], [1, false, false, 'newbie']);
  assert.deepEqual((await app.call('GET', '/api/tracks/talk/comments', { as: 'newbie' })).data.comments, []);
  assert.equal((await app.call('GET', '/api/tracks/talk', { as: 'newbie' })).data.comments, 0);
});

test('出處有別人聽不到的演講，那一題別人就看不到；自己的一直都在', async () => {
  const { app, calls } = await setup({ replies: ['我相信你！😊🌟💪 名單的秘密我只跟金章說過[3]，好嗎？'] });
  const { data } = await ask(app, 'platinum');
  assert.match(given(calls[0]), /秘密/, '他聽得到的都會讀');
  assert.deepEqual(data.entry.answer.citations.map((c: any) => c.trackId), ['gold']);
  const seen = async (as: string) => (await qa(app, as)).data.entries.length;
  assert.deepEqual([await seen('platinum'), await seen('owner'), await seen('newbie'), await seen('guest')], [1, 1, 0, 0]);
  // 後來自己也聽不到了：問答還在，出處拿掉
  app.db.sqlite.exec("UPDATE tracks SET requiredRank='鑽石' WHERE id='gold'");
  assert.deepEqual((await qa(app, 'platinum')).data.entries.map((e: any) => e.answer.citations), [[]]);
});

test('從講師頁提問：記在最多人聽得到的那一場；要解鎖的演講，解鎖後才會讀', async () => {
  const { app, calls } = await setup();
  app.db.sqlite.exec("UPDATE tracks SET stickerUnlockCost=5 WHERE id='talk'");
  const before = (await qa(app, 'newbie', '')).data;
  assert.deepEqual([before.talks.map((t: any) => t.id), before.more], [['second'], 2]);
  assert.equal((await ask(app, 'newbie', {}, '')).data.entry.status, 'done');
  assert.doesNotMatch(given(calls[0]), /一百個名字/);
  app.db.insert('sticker_unlocks', { userId: 'newbie', trackId: 'talk', costUnits: 50, createdAt: 1 });
  assert.equal((await ask(app, 'newbie', {}, '')).data.entry.status, 'done');
  assert.match(given(calls[1]), /一百個名字/);
  assert.deepEqual(app.db.rows('SELECT DISTINCT trackId,speaker FROM qa_claims'), [{ trackId: 'second', speaker: '許文雄' }]);
  // 只問這一場
  await ask(app, 'newbie', { scope: 'current' });
  assert.doesNotMatch(given(calls[2]), /四十八小時/);
});

test('接著問：AI 記得剛才聊的；只能接自己的問題', async () => {
  const { app, calls } = await setup({ replies: [GOOD, '我相信你！😊🌟💪 先打給最熟的朋友。你想好開場白了嗎？'] });
  const first = (await ask(app, 'platinum')).data.entry;
  assert.equal((await ask(app, 'newbie', { follow: first.id })).status, 404);
  const { data } = await ask(app, 'platinum', { follow: first.id, question: '先從朋友開始' }, 'second');
  assert.deepEqual([data.entry.follows, data.entry.status], [first.id, 'done']);
  assert.match(calls[1].input.messages[2].content, /學員：列名單要怎麼開始？\n你：我相信你做得到[\s\S]*他接著說：先從朋友開始/);
  assert.equal(app.db.rows('SELECT DISTINCT trackId FROM qa_claims').length, 1, '同一串記在同一場');
  assert.deepEqual((await qa(app, 'platinum')).data.entries.map((e: any) => e.follows), [first.id, null]);
});

test('留言板：追問接成一串，最近聊過的排前面；原本那題刪掉或看不到，追問自己成一串', () => {
  const entry = (id: string, at: number, follows: string | null = null) => ({ id, at, follows }) as any;
  const ids = (list: any[]) => conversations(list).map(turns => turns.map(turn => turn.id).join('>'));
  assert.deepEqual(ids([entry('a', 1), entry('b', 2), entry('c', 3, 'a'), entry('d', 5, 'c'), entry('e', 4, '不見了')]), ['a>c>d', 'e', 'b']);
  assert.deepEqual([starters(['夢想'], true).length, starters(['夢想'], true)[1], starters([], false).length], [6, '關於「夢想」，你最想提醒我們什麼？', 5]);
});

test('每題收電池：金額要和確認的一樣；失敗不扣電池也不算次數，可以再問同一題', async () => {
  const { app } = await setup({ cost: 1, replies: [GOOD, '', '', '', GOOD] });
  setUsed(app, 'member:newbie', 2);
  setUsed(app, 'member:poor', 2);
  setUsed(app, '__global__', 4);
  assert.equal((await qa(app, 'newbie')).data.status.cost, 1);
  assert.equal((await ask(app, 'newbie')).status, 409);
  assert.equal(used(app, 'member:newbie'), 2);
  assert.equal((await ask(app, 'newbie', { cost: 1 })).data.entry.status, 'done');
  assert.equal(balance(app, 'newbie'), 2);
  assert.match((await ask(app, 'poor', { cost: 1 })).data.error, /電池不夠/);
  // 三個模型都沒有回答
  const failed = (await ask(app, 'newbie', { cost: 1 })).data;
  assert.deepEqual([failed.entry.status, failed.entry.answer, used(app, 'member:newbie'), used(app, '__global__'), balance(app, 'newbie')], ['failed', null, 3, 6, 2]);
  assert.deepEqual((await qa(app, 'newbie')).data.entries.map((entry: any) => entry.status), ['failed', 'done']);
  assert.equal((await qa(app, 'platinum')).data.entries.length, 1, '沒成功的只有自己看得到');
  assert.equal((await ask(app, 'platinum', { again: failed.entry.id })).status, 404);
  const again = (await ask(app, 'newbie', { cost: 1, again: failed.entry.id })).data.entry;
  assert.deepEqual([again.id, again.status, balance(app, 'newbie')], [failed.entry.id, 'done', 1]);
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM comments WHERE id LIKE 'c-%'")[0].n, 2);
});

test('次數上限：個人、全站、同時送出都守得住；超級管理員不計次', async () => {
  const { app } = await setup({ daily: 25, cost: .4 });
  setUsed(app, 'member:platinum', 24);
  setUsed(app, '__global__', 3);
  const results = await Promise.all([1, 2, 3].map(() => ask(app, 'platinum', { cost: .4 })));
  assert.equal(results.filter(r => r.status === 200).length, 1);
  assert.deepEqual([used(app, 'member:platinum'), used(app, '__global__')], [25, 4]);
  setUsed(app, '__global__', 12);
  assert.match((await qa(app, 'newbie')).data.status.reason, /全站/);
  assert.equal((await ask(app, 'newbie')).status, 409);
  assert.equal((await ask(app, 'owner')).data.entry.status, 'done', '免費額度不用花錢，不必先同意');
  assert.equal(used(app, '__global__'), 12);
});

test('預設每人每天 1 題、不用電池；各獎銜可以分開設定，次數和電池都照自己的獎銜', async () => {
  const { app } = await setup({ daily: 0, cost: 0 });
  assert.deepEqual([(await qa(app, 'newbie')).data.status.left, (await qa(app, 'guest')).data.status.left], [1, 1]);
  const { data } = await ask(app, 'newbie');
  assert.deepEqual([data.entry.status, data.status.open, data.status.left, data.status.reason], ['done', false, 0, '你今天的 1 次提問用完了，明天再來']);
  assert.equal((await ask(app, 'newbie')).status, 409);
  assert.equal((await ask(app, 'platinum')).status, 200, '別人的次數不受影響');
  app.db.sqlite.exec('DELETE FROM qa_daily');
  limit(app, 3, 2, ['白金', '訪客']);
  const status = async (as: string) => { const { left, cost, open } = (await qa(app, as)).data.status; return [left, cost, open]; };
  assert.deepEqual([await status('newbie'), await status('platinum'), await status('guest')], [[1, 0, true], [3, 2, true], [3, 0, true]], '訪客沒有電池，不收');
  limit(app, 0);
  assert.deepEqual([(await qa(app, 'newbie')).data.status.reason, (await qa(app, 'guest')).data.status.reason, (await qa(app, 'owner')).data.status.open], ['你的獎銜目前不能提問', '登入會員後，就可以問他問題', true]);
  assert.equal((await ask(app, 'newbie')).status, 409);
  app.db.sqlite.exec("UPDATE qa_settings SET value='壞掉了' WHERE key='limits'");
  assert.deepEqual(await status('newbie'), [1, 0, true], '存壞了就用預設值');
});

test('訪客換瀏覽器也不能重置次數', async () => {
  const { app } = await setup({ daily: 3 });
  app.db.insert('qa_settings', { key: 'globalDaily', value: '100', updatedAt: 1 });
  let answered = 0;
  for (let i = 0; i < 9; i += 1) {
    const { status, data } = await ask(app, `visitor-${i % 5}`);
    if (status === 200 && data.entry.status === 'done') answered += 1;
  }
  assert.equal(answered, 6);
});

test('不能問的時候說明原因：聽不到、沒有逐字稿、功能關閉、沒有 AI', async () => {
  const { app } = await setup();
  assert.equal((await app.call('GET', '/api/speakers/' + encodeURIComponent('沒有這個人') + '/qa')).status, 404);
  assert.equal((await ask(app, 'newbie', { question: ' ' })).status, 400);
  // 在聽不到的錄音頁，還是可以問他聽得到的
  const locked = (await qa(app, 'newbie', 'gold')).data;
  assert.deepEqual([locked.status.open, locked.talks.map((t: any) => t.id).sort()], [true, ['second', 'talk']]);
  app.db.sqlite.exec("UPDATE tracks SET stickerUnlockCost=5 WHERE id<>'gold'");
  assert.match((await qa(app, 'newbie')).data.status.reason, /先解鎖/);
  assert.match((await qa(app, 'guest')).data.status.reason, /登入/);
  assert.equal((await ask(app, 'newbie')).status, 409);
  app.db.sqlite.exec('DELETE FROM transcript_index');
  assert.match((await qa(app, 'newbie')).data.status.reason, /逐字稿完成後/);
  delete app.env.AI;
  assert.deepEqual([(await qa(app, 'owner')).data.status.open, (await qa(app, 'owner')).data.status.reason], [false, '問答功能目前無法使用']);
  const off = (await setup({ enabled: false })).app;
  assert.equal((await qa(off, 'newbie')).data.status.open, false);
  assert.equal((await qa(off, 'owner')).data.status.open, true);
  assert.equal(off.db.rows('SELECT * FROM comments').length, 0);
});

test('私密錄音：只有在自己那一頁才會讀到，問答也不會出現在別的地方', async () => {
  const { app, calls } = await setup();
  app.db.sqlite.exec("UPDATE tracks SET isPrivateVip=1,requiredRank='無' WHERE id='gold'");
  assert.deepEqual((await qa(app, 'owner')).data.talks.map((t: any) => t.id).sort(), ['second', 'talk']);
  assert.equal((await ask(app, 'owner', {}, 'gold')).data.entry.status, 'done');
  assert.match(given(calls[0]), /秘密/);
  assert.deepEqual([(await qa(app, 'platinum')).data.entries.length, (await qa(app, 'guest', '')).data.entries.length], [0, 0]);
});

test('多人合講：告訴 AI 沒有標示是誰說的，不能把別人的經歷當成他的', async () => {
  const { app, calls } = await setup();
  app.track({ id: 'pair', title: '夫妻檔', speaker: '許文雄&林美' });
  speakers(app, 'pair', '許文雄', '林美');
  await addTranscript(app, 'pair', ['我生了三個孩子還是堅持。']);
  await ask(app, 'newbie', {}, 'pair');
  assert.match(given(calls[0]), /夫妻檔（和林美共同主講，沒有標示每一句是誰說的）/);
  assert.match(calls[0].input.messages[0].content, /不能說成是許文雄自己的/);
  const { data } = await app.call('POST', '/api/speakers/' + encodeURIComponent('林美') + '/qa', { as: 'newbie', body: { question: '怎麼堅持？', scope: 'all', cost: 0, trackId: 'pair' } });
  assert.equal(data.entry.answer.speaker, '林美');
  assert.equal((await qa(app, 'newbie', 'pair')).data.entries.length, 1, '問林美的不會出現在許文雄的留言板');
});

test('刪除問題會連回答和通知一起刪；問 AI 沒有心得獎勵，也不影響之後寫心得', async () => {
  const { app } = await setup();
  app.db.sqlite.exec("UPDATE tracks SET commentStickerReward=2 WHERE id='talk'");
  const { entry } = (await ask(app, 'newbie')).data;
  assert.equal(app.db.rows('SELECT * FROM sticker_comment_rewards').length, 0);
  assert.equal((await app.call('DELETE', `/api/comments/${entry.id}`, { as: 'platinum' })).status, 403);
  assert.equal((await app.call('DELETE', `/api/comments/${entry.id}`, { as: 'newbie' })).status, 200);
  assert.deepEqual([app.db.rows('SELECT * FROM comments').length, app.db.rows('SELECT * FROM member_notifications').length, (await qa(app, 'newbie')).data.entries.length], [0, 0, 0]);
  assert.equal((await app.call('POST', '/api/tracks/talk/comments', { as: 'newbie', body: { content: '很有收穫' } })).data.waiting, 2);
});

test('格式不合格只修改一次；修改後還是差一點就用比較好的那一版，出處沿用原本標好的', async () => {
  const { app, calls } = await setup({ replies: ['請列名單[1]。', '我相信你可以列好名單，加油！'] });
  const result = await compose(app.env, '@cf/zai-org/glm-4.7-flash', DEFAULT_RULES, { reading: reading([passage(1, lines[0])]), history: [], question: '怎麼列名單' });
  assert.deepEqual([result.answer, result.repaired, result.issues.length, calls.length, result.citations.map(item => item.trackId)], ['我相信你可以列好名單，加油！', true, 2, 2, ['t']]);
});

test('費用上限由程式守住：能讀多少字是固定的，最多呼叫三次，改格式不重送演講', async () => {
  const { app, calls } = await setup({ replies: ['請列名單。', '請列名單。'] });
  app.env.OPENAI_API_KEY = 'test';
  const sent: any[] = [], real = globalThis.fetch;
  // 每一種「演講以外的字」都給到上限
  const rules = { ...DEFAULT_RULES, roleDirections: '角'.repeat(2400), styleDirections: '色'.repeat(2400), qualityDirections: '質'.repeat(2400) };
  const history = Array.from({ length: 3 }, () => ({ question: '問'.repeat(600), answer: '答'.repeat(1700) }));
  const book = reading(Array.from({ length: 4000 }, (_, i) => passage(i + 1, `第${i}段：今天要聊的是名單和跟進，還有怎麼堅持到底，每天做一點點就會看到改變，慢慢來比較快。`)));
  book.talks[0].facts = Array.from({ length: 600 }, (_, i) => `第${i}件事：他曾經花三年的時間陪夥伴把名單一個一個聯絡完。`);
  const run = async (output: any) => {
    sent.length = calls.length = 0;
    globalThis.fetch = (async (_: string, init: any) => { sent.push(JSON.parse(init.body)); return Response.json({ output }); }) as any;
    const tab = newTab();
    try { await compose(app.env, 'gpt-6-luna', rules, { reading: book, history, question: '名'.repeat(600) }, tab); } finally { globalThis.fetch = real; }
    assert.ok(tab.usd <= answerCostUsd('gpt-6-luna'), `沒有回報用量時照最高的算，也不會超過 ${tab.usd}`);
  };
  const size = (body: any) => body.instructions.length + body.input.length;
  const whole = (call: any) => call.input.messages.reduce((sum: number, message: any) => sum + message.content.length, 0);

  await run([]);
  assert.deepEqual([sent.length, calls.length], [1, 2], 'ChatGPT 沒有回答：備用一次、修改一次');
  assert.ok(size(sent[0]) > readingChars('gpt-6-luna') && size(sent[0]) < readingChars('gpt-6-luna') * 1.05 + OTHER_CHARS, `讀了 ${size(sent[0])} 字`);
  assert.ok(sent[0].input.indexOf('學員') > 50_000, '演講放前面，連續提問時可以沿用');
  assert.ok(whole(calls[0]) < readingChars(FREE_MODEL, true) * 1.05 + OTHER_CHARS, `備用讀了 ${whole(calls[0])} 字`);
  assert.ok(whole(calls[1]) < OTHER_CHARS, '改格式不重送演講');

  await run([{ type: 'message', content: [{ type: 'output_text', text: '請列名單。' }] }]);
  assert.deepEqual([sent.length, calls.length], [2, 0], '有回答：只多一次修改');
  assert.ok(size(sent[1]) < OTHER_CHARS, `改格式送了 ${size(sent[1])} 字`);
  assert.doesNotMatch(sent[1].input, /第3999段/);
});

test('問 AI 的最高金額：ChatGPT 一題 US$0.02，每個可以選的模型都有價格和不同的備用模型', () => {
  assert.equal(answerCostUsd('gpt-6-luna'), .02, '擁有者 2026-12-24 覺得 0.10 太貴；要調高必須先問');
  for (const { id } of QA_MODELS) { assert.ok(answerCostUsd(id) <= .04, id); assert.notEqual(backupOf(id), id); assert.ok(QA_MODELS.some(model => model.id === backupOf(id)), '備用的也要是清單上的模型'); }
});

// ── 花多少錢 ────────────────────────────────────────────────────────────────

test('預設 0 元：沒有打開花錢就不會呼叫 ChatGPT，免費額度用完就停', async () => {
  const { app, calls } = await setup();
  app.env.OPENAI_API_KEY = 'test';
  allow(app, 0);
  const real = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error('不可以呼叫要花錢的服務'); }) as any;
  try {
    assert.equal((await ask(app, 'newbie')).data.entry.status, 'done');
    assert.deepEqual([calls.map(call => call.model), spent(app).micros], [[FREE_MODEL], 0]);
    // 其他網站和錄音轉文字也用同一份額度：剩下的不夠最多會用到的，就不再回答
    guard(app, FREE_LIMIT - 1);
    const { status } = (await qa(app, 'newbie')).data;
    assert.deepEqual([status.open, status.reason], [false, '今天的 AI 額度用完了，早上 8 點以後再來']);
    assert.equal((await ask(app, 'newbie')).status, 409);
    assert.equal((await ask(app, 'owner', { pay: true })).status, 409, '擁有者自己問也一樣，不會偷偷花錢');
    assert.equal(calls.length, 1);
  } finally { globalThis.fetch = real; }
});

test('查不到整個帳號的用量時，寧可先不回答，也不冒險花錢', async () => {
  const { app } = await setup();
  const reason = async () => (await qa(app, 'newbie')).data.status.reason;
  assert.equal(await reason(), '');
  guard(app, 0, Date.now() - 31 * 60_000);
  assert.match(await reason(), /暫時查不到/);
  guard(app, 0, Date.now(), { unknown: true });
  assert.match(await reason(), /暫時查不到/);
  app.central.sqlite.exec('DELETE FROM starryguard_state');
  assert.match(await reason(), /暫時查不到/);
  assert.equal(await book(app.env, { model: FREE_MODEL, dailyUsd: 0 }), null);
});

test('同時問很多題也不會超過免費額度；問完把沒用到的還回去', async () => {
  const { app } = await setup();
  await migrate(app.env);
  const most = toPoints(mostUsd(FREE_MODEL));
  guard(app, FREE_LIMIT - most * 2.5);
  const config = { model: FREE_MODEL, dailyUsd: 0 };
  const held = await Promise.all([1, 2, 3, 4].map(() => book(app.env, config)));
  assert.equal(held.filter(Boolean).length, 2);
  await settle(app.env, held.find(Boolean)!, { usd: .001, points: 100 });
  assert.ok(Math.abs(spent(app).points - (most + 100)) < 1e-6);
  assert.ok(await book(app.env, config), '還回去的可以給下一題用');
  assert.equal(await book(app.env, config), null);
  // 用量保全已經算進去的（十分鐘以前的）不重複算
  app.db.sqlite.exec('UPDATE ai_spend SET slot=slot-1200000');
  assert.ok(Math.abs((await spentToday(app.env)).points! - (FREE_LIMIT - most * 2.5)) < 1e-6);
});

test('打開花錢：照實際用量記帳，花到一天的上限就停，改用免費的', async () => {
  const { app, calls } = await setup();
  app.env.OPENAI_API_KEY = 'test';
  allow(app, .03);
  const real = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = (async () => { sent += 1; return Response.json({ output: [{ type: 'message', content: [{ type: 'output_text', text: GOOD }] }], usage: { input_tokens: 20_000, output_tokens: 400 } }); }) as any;
  try {
    assert.equal((await qa(app, 'owner')).data.status.usd, .02);
    assert.equal((await ask(app, 'owner')).status, 402);
    assert.equal((await qa(app, 'newbie')).data.status.usd, 0, '會員不用管費用');
    for (let i = 0; i < 4; i += 1) assert.equal((await ask(app, 'owner', { pay: i < 4 })).data.entry.status, 'done');
    // 一題 0.0027，佔位要 0.02：第五題開始不夠佔位，改用免費的
    assert.deepEqual([sent, calls.length, spent(app).micros], [4, 0, 4 * Math.round(callUsd('gpt-6-luna', 20_000, 400) * 1e6)]);
    assert.equal((await qa(app, 'owner')).data.status.usd, 0);
    assert.equal((await ask(app, 'owner')).data.entry.status, 'done');
    assert.deepEqual([sent, calls.map(call => call.model)], [4, [FREE_MODEL]]);
    assert.ok(spent(app).micros <= .03e6);
    guard(app, FREE_POINTS);
    assert.match((await qa(app, 'newbie')).data.status.reason, /額度用完/);
  } finally { globalThis.fetch = real; }
});

test('呼叫逾時也可能要付錢，照最高的算；沒有回答就不佔次數', async () => {
  const { app } = await setup({ replies: [new Error('timeout')] });
  assert.equal((await ask(app, 'newbie')).data.entry.status, 'failed');
  const { points, micros } = spent(app);
  assert.ok(points > 0 && points <= toPoints(mostUsd(FREE_MODEL)) && micros === 0, `${points}`);
  assert.equal(used(app, 'member:newbie'), 0);
});

test('先後順序：Cloudflare 的模型先用免費額度，ChatGPT 每一題都算錢', () => {
  assert.deepEqual(routes({ model: 'gpt-6-luna', dailyUsd: 0 }), [{ model: FREE_MODEL, free: true }]);
  assert.deepEqual(routes({ model: 'gpt-6-luna', dailyUsd: 1 }), [{ model: 'gpt-6-luna', free: false }, { model: FREE_MODEL, free: true }]);
  assert.deepEqual(routes({ model: '@cf/qwen/qwen3.8-27b', dailyUsd: 1 }).map(route => route.free), [true, false]);
  assert.deepEqual(routes({ model: '@cf/qwen/qwen3.8-27b', dailyUsd: NaN }).map(route => route.free), [true]);
});

test('轉錄和整理也記進同一份免費額度；記帳失敗不影響工作', async () => {
  const { app } = await setup();
  await migrate(app.env);
  app.env.AI = { run: async () => ({ response: '好', usage: { prompt_tokens: 1000, completion_tokens: 100 } }) };
  await runWorkersAi(app.env, '@cf/openai/gpt-oss-20b', {}, 9);
  assert.ok(Math.abs(spent(app).points - toPoints(callUsd('@cf/openai/gpt-oss-20b', 1000, 100))) < 1e-6);
  app.env.AI = { run: async () => { throw new Error('down'); } };
  await assert.rejects(runWorkersAi(app.env, 'x', {}, .00011), /down/);
  assert.ok(spent(app).points > 27);
  const before = spent(app).points;
  app.env.AI = { run: async () => ({ usage: { prompt_tokens: 1000, completion_tokens: 100, neurons: 77 } }) };
  await runWorkersAi(app.env, '@cf/openai/gpt-oss-20b', {}, 9);
  assert.ok(Math.abs(spent(app).points - before - 77) < 1e-6, '有回報點數就照帳單的數字');
  assert.deepEqual(await runWorkersAi({ AI: { run: async () => ({ text: '好' }) } } as any, 'x', {}, 1), { text: '好' });
});

// ── 每週檢查模型 ────────────────────────────────────────────────────────────

const WEEK = 7 * 86400_000;
/** Cloudflare 模型清單回傳的樣子。 */
const listed = (name: string, read: number, write: number, retires = '') => ({
  name, properties: [{ property_id: 'price', value: [{ unit: 'per M input tokens', price: read, currency: 'USD' }, { unit: 'per M output tokens', price: write, currency: 'USD' }] }, ...(retires ? [{ property_id: 'planned_deprecation_date', value: retires }] : [])]
});
const catalog = () => [
  listed(FREE_MODEL, .0605, .4), listed('@cf/zai-org/glm-5.3', 1.4, 4.4), listed('@cf/google/gemma-4-26b-a4b-it', .1, .3), listed('@cf/openai/gpt-oss-20b', .2, .3),
  { name: '@cf/openai/whisper-large-v3-turbo', properties: [{ property_id: 'price', value: [{ unit: 'per audio minute', price: .000513, currency: 'USD' }] }] }
];
const watching = (app: TestApp, models: any[]) => {
  const searches: string[] = [];
  app.env.AI.models = async ({ search }: any) => { searches.push(search); return models.filter(model => model.name.includes(search)); };
  return searches;
};
const told = (app: TestApp) => app.db.rows("SELECT userId,title,message FROM member_notifications WHERE type='model_watch' ORDER BY createdAt,rowid");

test('每週檢查模型：都正常就不吵人；滿一週才再查；只通知超級管理員', async () => {
  const { app, calls } = await setup();
  await migrate(app.env);
  const models = catalog(), searches = watching(app, models), start = Date.UTC(2026, 11, 25);
  await watchModels(app.env, start);
  assert.deepEqual([searches.length, told(app), calls.length], [5, [], 0], '四個正在用的，加上找新的 GLM；不會呼叫模型');
  const { watch } = (await app.call('GET', '/api/manage/qa', { as: 'owner' })).data;
  assert.deepEqual(watch, { checkedAt: start, notes: [] });
  await watchModels(app.env, start + WEEK - 3600_000);
  assert.equal(searches.length, 5);
  models.push(listed('@cf/zai-org/glm-5.5-flash', .1, .4));
  await watchModels(app.env, start + WEEK);
  await watchModels(app.env, start + 2 * WEEK);
  assert.equal(searches.length, 15);
  assert.deepEqual(told(app), [{ userId: 'owner', title: '有新的 GLM 輕量版', message: 'GLM-5.5 Flash 上架了，免費額度一天大約能問 31 題（現在的大約 48 題）。想換的話，先用逐字稿試過再決定。' }], '同一件事只通知一次');
  assert.equal((await app.call('GET', '/api/manage/qa', { as: 'owner' })).data.watch.notes.length, 1);
});

test('每週檢查模型：下架日期、已經下架、變價都會說；太貴的新版不通知', () => {
  const uses = modelsInUse({ model: 'gpt-6-luna' });
  assert.equal(uses.get(FREE_MODEL), '問 AI 講師、講師介紹');
  const row = (model: string, change = {}) => ({ name: model, retires: '', read: .0605, write: .4, minute: null, ...change });
  const all = (change: Record<string, any>) => new Map([
    [FREE_MODEL, row(FREE_MODEL)], ['@cf/google/gemma-4-26b-a4b-it', row('g', { read: .1, write: .3 })], ['@cf/openai/gpt-oss-20b', row('o', { read: .2, write: .3 })],
    ['@cf/openai/whisper-large-v3-turbo', row('w', { read: null, write: null, minute: .000513 })], ...Object.entries(change)
  ]);
  const now = Date.UTC(2027, 0, 1), titles = (change: any, glm: any[] = []) => review(uses, all(change), glm, now).map(item => item.title);
  assert.deepEqual(titles({}), []);
  assert.deepEqual(titles({ [FREE_MODEL]: row(FREE_MODEL, { retires: '2027-02-01' }) }), ['AI 模型快要下架']);
  assert.deepEqual(titles({ [FREE_MODEL]: row(FREE_MODEL, { retires: '2027-01-05' }) }), ['AI 模型這幾天就要下架']);
  assert.deepEqual(titles({ '@cf/openai/whisper-large-v3-turbo': null }), ['AI 模型已經下架']);
  assert.deepEqual(titles({ [FREE_MODEL]: row(FREE_MODEL, { read: .12 }), '@cf/openai/whisper-large-v3-turbo': row('w', { minute: .001 }) }), ['AI 模型的價格變了', 'AI 模型的價格變了']);
  assert.deepEqual(titles({}, [row('@cf/zai-org/glm-5.3', { read: 1.4 }), row('@cf/zai-org/glm-4.5-air'), row('@cf/zai-org/glm-6-flash', { retires: '2027-03-01' }), row('@cf/zai-org/glm-6-air', { read: null })]), []);
  assert.match(review(uses, all({ [FREE_MODEL]: null }), [], now)[0].message, /^GLM-4\.7 Flash（問 AI 講師、講師介紹）已經從 Cloudflare 下架/);
});

test('每週檢查模型：查不到清單時最多試三次，不會誤報下架', async () => {
  const { app } = await setup();
  await migrate(app.env);
  let tries = 0;
  const start = Date.UTC(2026, 11, 25), hour = 3600_000;
  app.env.AI.models = async () => { tries += 1; throw new Error('down'); };
  for (let i = 0; i < 10; i += 1) await watchModels(app.env, start + i * hour);
  assert.equal(tries, 3 * 5);
  const searches = watching(app, []);
  await watchModels(app.env, start + 2 * hour + WEEK);
  assert.deepEqual([searches.length, told(app)], [5, []], '清單是空的不算下架');
});

test('用量保全的紀錄還是這個格式：問答靠它知道整個帳號用了幾點', () => {
  const read = (name: string) => readFileSync(new URL(`../projects/starry-guard/worker/${name}`, import.meta.url), 'utf8');
  assert.match(read('usage.js'), /\{id: 'ai',[^}]*included: 10000/);
  assert.match(read('guard.js'), /save\(env\.DB, 'status', \{checkedAt: now, okAt: now,[^\n]*items: usage\.items/);
  assert.match(read('store.js'), /starryguard_state \(name TEXT PRIMARY KEY, value TEXT/);
});

test('回答中斷：十分鐘後收尾、還回次數、退電池，不會再呼叫 AI', async () => {
  const { app, calls } = await setup();
  await migrate(app.env);
  setUsed(app, 'member:newbie', 3); setUsed(app, '__global__', 3);
  for (const [id, at] of [['c-stuck', 1], ['c-fresh', Date.now()], ['c-answered', 1]] as const) {
    app.db.insert('comments', { id, trackId: 'talk', authorId: 'newbie', authorName: 'newbie', content: '問題', createdAt: 1 });
    app.db.insert('qa_claims', { commentId: id, identity: 'member:newbie', day: taiwanDay(), trackId: 'talk', mode: 'current', createdAt: at });
  }
  app.db.insert('comments', { id: 'qa-1', trackId: 'talk', authorName: '許文雄', authorBadge: 'AI_SPEAKER', content: GOOD, createdAt: 2, replyToId: 'c-answered' });
  app.central.insert('battery_transactions', { id: 'paid', userId: 'newbie', deltaUnits: -10, balanceAfterUnits: 20, type: 'ai_speaker_qa_cost', sourceApp: 'echostars', uniqueKey: 'echostars:qa:c-stuck', description: 'x', createdAt: 1 });
  await closeStuckQuestions(app.env);
  await closeStuckQuestions(app.env);
  assert.deepEqual(app.db.rows('SELECT commentId,status FROM qa_claims ORDER BY commentId').map(r => r.status), ['done', 'pending', 'failed']);
  assert.deepEqual([used(app, 'member:newbie'), used(app, '__global__'), balance(app, 'newbie'), calls.length], [2, 3, 3, 0]);
});

test('舊資料：以前的 AI 問答照樣顯示，拿掉開頭的 @ 和結尾的聲明', async () => {
  const { app } = await setup();
  await migrate(app.env);
  app.db.insert('comments', { id: 'c-old', trackId: 'talk', authorId: 'newbie', authorName: '小新', content: '@許文雄 怎麼列名單？', createdAt: 10, authorBadge: 'AI_QUESTION' });
  app.db.insert('qa_claims', { commentId: 'c-old', identity: 'member:newbie', day: '2026-01-01', trackId: 'talk', mode: 'current', status: 'done', createdAt: 10 });
  app.db.insert('comments', { id: 'qa-old', trackId: 'talk', authorName: '許文雄', authorBadge: 'AI_SPEAKER', content: `先寫一百個。\n<本留言由ai回覆，僅供參考，非本人回覆！>`, createdAt: 20, replyToId: 'c-old' });
  app.db.insert('comments', { id: 'c-thanks', trackId: 'talk', authorId: 'platinum', authorName: '白金', content: '謝謝老師', createdAt: 30, replyToId: 'qa-old' });
  for (const as of ['newbie', 'platinum']) {
    const [entry] = (await qa(app, as, '')).data.entries;
    assert.deepEqual([entry.question, entry.answer.text, entry.answer.citations, entry.status, entry.mine], ['怎麼列名單？', '先寫一百個。', [], 'done', as === 'newbie']);
  }
  // 被夥伴回覆過的那一串留在心得區，才看得懂在回什麼
  assert.equal((await app.call('GET', '/api/tracks/talk/comments', { as: 'newbie' })).data.comments.length, 3);
});

// ── 講師介紹 ────────────────────────────────────────────────────────────────

const bioOf = (app: TestApp, name = '許文雄', as = 'guest') => app.call('GET', `/api/speakers/${encodeURIComponent(name)}/bio`, { as });

test('講師介紹：背景產生、只用公開錄音、來源沒變就不再呼叫 AI', async () => {
  const { app, calls } = await setup({ replies: ['許文雄常分享列名單的方法。他重視每天跟進'] });
  assert.equal((await bioOf(app, '沒有這個人')).status, 404);
  assert.deepEqual((await bioOf(app)).data, { state: 'pending', biography: '', updatedAt: 0 });
  await writeNextBiography(app.env);
  const { data } = await bioOf(app);
  assert.deepEqual([data.state, data.biography], ['ready', '許文雄常分享列名單的方法。']);
  const sent = calls[0].input.messages[1].content;
  assert.match(sent, /列名單/); assert.doesNotMatch(sent, /秘密/);
  app.db.sqlite.exec("UPDATE ai_speaker_profiles SET bioStatus='pending'");
  await writeNextBiography(app.env);
  await writeNextBiography(app.env);
  assert.equal(calls.length, 1);
  assert.equal((await bioOf(app)).data.state, 'ready');
  assert.equal(wholeSentences('一。二。三三三', 5), '一。二。');
  assert.equal(wholeSentences('沒有句號', 100), '');
});

const LONG = '他從一張名單開始，說起怎麼把關心化成每天的行動，也分享低潮時陪他走下去的那個人。聽完你會知道，改變不必等到準備好，從今天打一通電話就可以。';
const summaryOf = async (app: TestApp, id = 'talk', as = 'silver') => (await app.call('GET', `/api/tracks/${id}/summary`, { as })).data.summary;

test('圖卡摘要：只用免費額度、留一半給問 AI、一天有上限；聽不到、私密、隱藏的都不給', async () => {
  const { app, calls } = await setup({ replies: [LONG + '沒寫完的句子'] });
  await migrate(app.env);
  const row = () => app.db.rows("SELECT status,summary,tries FROM track_summaries WHERE trackId='talk'")[0];
  app.db.sqlite.exec("DELETE FROM track_summaries");
  await markSummaryDirty(app.env, 'talk');
  app.central.sqlite.exec('DELETE FROM starryguard_state');
  await writeNextSummary(app.env);
  guard(app, 5000);
  await writeNextSummary(app.env);
  assert.deepEqual([calls.length, row().status], [0, 'pending'], '查不到用量、或用超過一半，就等明天');
  guard(app, 100);
  app.db.insert('qa_daily', { identity: '__summaries__', day: taiwanDay(), used: 40 });
  await writeNextSummary(app.env);
  assert.equal(calls.length, 0, '一天最多 40 場');
  app.db.sqlite.exec("UPDATE qa_daily SET used=0 WHERE identity='__summaries__'");
  assert.equal(await summaryOf(app), '', '還沒整理好就空著');
  await writeNextSummary(app.env);
  assert.deepEqual(row(), { status: 'ready', summary: LONG, tries: 0 });
  assert.equal(calls[0].model, '@cf/zai-org/glm-4.7-flash');
  assert.ok(app.db.rows('SELECT SUM(points) AS n FROM ai_spend')[0].n > 0, '用掉的額度要記帳');
  assert.equal(await summaryOf(app), LONG);
  await writeNextSummary(app.env);
  assert.equal(calls.length, 1, '寫好了就不再呼叫');
  // 自己寫了短的介紹，用自己的
  app.db.sqlite.exec("UPDATE tracks SET description='太短的介紹。' WHERE id='talk'");
  assert.equal(await summaryOf(app), LONG, '幾個字的介紹不算摘要');
  const own = '我自己寫的介紹，'.repeat(6) + '寫完了。';
  app.db.sqlite.exec(`UPDATE tracks SET description='${own}' WHERE id='talk'`);
  assert.equal(await summaryOf(app), own);
  app.db.sqlite.exec("UPDATE tracks SET description='',requiredRank='鑽石級以上' WHERE id='talk'");
  assert.equal(await summaryOf(app), '', '聽不到的人拿不到');
  app.db.sqlite.exec("UPDATE tracks SET requiredRank='無',isPrivateVip=1 WHERE id='talk'");
  assert.equal(await summaryOf(app, 'talk', 'owner'), '', '私密錄音的圖片傳開就等於公開了');
  await markSummaryDirty(app.env, 'talk');
  await writeNextSummary(app.env);
  assert.deepEqual([calls.length, row().status, row().summary], [1, 'pending', LONG], '私密的不整理');
});

test('圖卡摘要：失敗最多試三次；做到一半中斷會放回去', async () => {
  const { app, calls } = await setup({ replies: [new Error('忙碌'), '太短。', new Error('忙碌'), LONG] });
  await migrate(app.env);
  app.db.sqlite.exec('DELETE FROM track_summaries');
  await markSummaryDirty(app.env, 'talk');
  guard(app, 0);
  const row = () => app.db.rows("SELECT status,tries FROM track_summaries WHERE trackId='talk'")[0];
  await writeNextSummary(app.env);
  assert.deepEqual(row(), { status: 'pending', tries: 1 });
  for (let i = 0; i < 4; i += 1) await writeNextSummary(app.env);
  assert.deepEqual([row(), calls.length], [{ status: 'failed', tries: 3 }, 3]);
  app.db.sqlite.exec("UPDATE track_summaries SET status='processing',tries=1,updatedAt=1");
  await writeNextSummary(app.env);
  assert.deepEqual([row(), calls.length], [{ status: 'ready', tries: 0 }, 4]);
});

test('講師介紹：卡住會復原一次，再卡住就標失敗；管理員重寫要先同意', async () => {
  const { app, calls } = await setup({ replies: [new Error('忙碌'), '新的介紹。'] });
  await bioOf(app);
  const row = () => app.db.rows('SELECT bioStatus,error,biography FROM ai_speaker_profiles')[0];
  const stall = () => app.db.sqlite.exec("UPDATE ai_speaker_profiles SET bioStatus='processing',updatedAt=1");
  await writeNextBiography(app.env);
  assert.deepEqual([row().bioStatus, row().error], ['failed', '忙碌']);
  stall();
  await writeNextBiography(app.env);
  assert.equal(row().bioStatus, 'ready');
  app.db.sqlite.exec("UPDATE ai_speaker_profiles SET error='產生到一半中斷，已自動重新排隊'"); stall();
  await writeNextBiography(app.env);
  assert.deepEqual([row().bioStatus, calls.length], ['failed', 2]);
  const rewrite = (body: any, as = 'owner') => app.call('POST', '/api/manage/speaker-bios/rewrite', { as, body });
  assert.equal((await rewrite({ name: '許文雄' })).status, 402);
  assert.equal((await rewrite({ name: '許文雄', pay: true }, 'auditor')).status, 403);
  assert.equal((await rewrite({ name: '許文雄', pay: true })).status, 200);
  assert.deepEqual([(await bioOf(app)).data.state, (await bioOf(app)).data.biography], ['pending', '新的介紹。']);
  await writeNextBiography(app.env);
  assert.equal(calls.length, 3);
});

test('講師介紹每天最多寫 20 位，額滿就留到明天', async () => {
  const { app, calls } = await setup({ replies: ['新的介紹。'] });
  await bioOf(app);
  app.db.insert('qa_daily', { identity: '__biographies__', day: taiwanDay(), used: 20 });
  await writeNextBiography(app.env);
  assert.deepEqual([calls.length, (await bioOf(app)).data.state], [0, 'pending']);
  app.db.sqlite.exec("UPDATE qa_daily SET used=19 WHERE identity='__biographies__'");
  await writeNextBiography(app.env);
  assert.deepEqual([calls.length, app.db.rows("SELECT used FROM qa_daily WHERE identity='__biographies__'")[0].used], [1, 20]);
});

test('沒有公開逐字稿的講師不會呼叫 AI', async () => {
  const { app, calls } = await setup();
  app.track({ id: 'vip', speaker: '私密講師', isPrivateVip: 1 });
  speakers(app, 'vip', '私密講師');
  await addTranscript(app, 'vip');
  await bioOf(app, '私密講師');
  await writeNextBiography(app.env);
  assert.deepEqual([(await bioOf(app, '私密講師')).data.state, calls.length], ['waiting_sources', 0]);
});

// ── 多人故事 ────────────────────────────────────────────────────────────────

const claims = JSON.stringify([
  { segmentId: 's000001', owner: '陳維德', narrator: '陳維德', kind: 'personal', summary: '他先寫下一百個名字' },
  { segmentId: 's000002', owner: 'shared', narrator: 'unknown', kind: 'shared', summary: '兩人一起打電話' },
  { segmentId: 's000003', owner: 'unknown', narrator: 'unknown', kind: 'unknown', summary: '早睡早起' }
]);
async function couple(replies: (string | Error)[]) {
  const { app, calls } = await setup({ replies });
  app.track({ id: 'couple', title: '夫妻合講', speaker: '陳維德&呂素如' });
  speakers(app, 'couple', '陳維德', '呂素如');
  await addTranscript(app, 'couple');
  app.db.insert('ai_story_pilots', { trackId: 'couple', updatedAt: 1 });
  await migrate(app.env);
  const story = (body?: any, path = '', method = body ? 'POST' : 'GET') => app.call(method, `/api/manage/stories/couple${path}`, { as: 'owner', body });
  return { app, calls, story };
}

test('多人演講：分析前只能引用觀念；分析後，確認過的經歷會交給 AI，而且只給他自己的', async () => {
  const { app, calls, story } = await couple(['壞掉的 JSON', claims, GOOD]);
  const lin = '/api/speakers/' + encodeURIComponent('呂素如') + '/qa';
  const askLin = async () => (await app.call('POST', lin, { as: 'platinum', body: { question: '怎麼開始？', scope: 'all', cost: 0, trackId: 'couple' } })).data;
  assert.equal((await bioOf(app, '呂素如')).data.state, 'review_required');
  assert.equal((await story({ action: 'start' })).status, 402);
  assert.equal((await story({ action: 'start', pay: true, usd: .001 })).status, 409);
  assert.equal((await story({ action: 'start', pay: true, usd: .01 })).data.state, 'running');
  await analyzeNextStory(app.env);
  const { data } = await story();
  assert.deepEqual([data.state, data.done, data.total, data.claims.length, calls.length], ['approved', 8, 8, 3, 2]);
  assert.equal((await askLin()).entry.answer.speaker, '呂素如');
  const sent = given(calls.at(-1));
  assert.match(sent, /已確認的經歷：兩人一起打電話（夫妻共同經歷）/); assert.doesNotMatch(sent, /已確認的經歷：.*(一百個名字|早睡早起)/);
  app.db.sqlite.exec("UPDATE transcript_index SET updatedAt=updatedAt+1 WHERE trackId='couple'");
  await askLin();
  assert.doesNotMatch(given(calls.at(-1)), /已確認的經歷/, '逐字稿換過，之前的分析就不能用');
});

test('人工指定故事的主人，重新分析後仍然以人工為準；逐字稿更新就要重新分析', async () => {
  const { app, story } = await couple([claims]);
  await story({ action: 'start', pay: true, usd: .01 });
  await analyzeNextStory(app.env);
  const facts = () => app.db.rows("SELECT owner,kind,segmentId FROM ai_story_facts ORDER BY segmentId,owner").map(f => `${f.segmentId.at(-1)}${f.owner}${f.kind}`);
  assert.deepEqual(facts(), ['1陳維德personal', '2呂素如shared', '2陳維德shared']);
  const claim = (await story()).data.claims[2];
  assert.equal((await story({ owner: '路人' }, `/claims/${claim.id}`, 'PUT')).status, 400);
  const { data } = await story({ owner: '呂素如' }, `/claims/${claim.id}`, 'PUT');
  assert.deepEqual([data.claims[2].owner, data.claims[2].edited], ['呂素如', true]);
  assert.deepEqual(facts(), ['1陳維德personal', '2呂素如shared', '2陳維德shared', '3呂素如personal']);
  assert.deepEqual(app.db.rows('SELECT oldOwner,newOwner FROM ai_story_owner_edits'), [{ oldOwner: 'unknown', newOwner: '呂素如' }]);
  app.db.sqlite.exec("UPDATE transcript_index SET updatedAt=updatedAt+1 WHERE trackId='couple'");
  assert.equal((await story()).data.state, 'stale');
  await story({ action: 'start', pay: true, usd: .01 });
  await analyzeNextStory(app.env);
  assert.equal(facts().length, 4);
  assert.equal((await story({ action: 'reset' })).data.state, 'idle');
  assert.equal(facts().length, 0);
});

test('故事分析：中斷一次會自動接續，同一輪再中斷就停下來等管理員', async () => {
  const { app, calls, story } = await couple(['[]']);
  const stall = () => app.db.sqlite.exec("UPDATE ai_story_pilots SET status='processing',updatedAt=1");
  await story({ action: 'start', pay: true, usd: .01 });
  stall();
  await analyzeNextStory(app.env);
  assert.deepEqual([(await story()).data.state, calls.length], ['approved', 1]);
  await story({ action: 'reset' });
  await story({ action: 'start', pay: true, usd: .01 });
  app.db.sqlite.exec("UPDATE ai_story_pilots SET error='分析中斷，已自動接續'"); stall();
  await analyzeNextStory(app.env);
  assert.deepEqual([(await story()).data.state, calls.length], ['failed', 1]);
});

test('故事分析：AI 編造段落或人物就不採用；失敗會停下來', async () => {
  const { app, calls, story } = await couple(['[{"segmentId":"s999999","owner":"陳維德","kind":"personal","summary":"x"}]']);
  await story({ action: 'start', pay: true, usd: .01 });
  await analyzeNextStory(app.env);
  await analyzeNextStory(app.env);
  assert.deepEqual([(await story()).data.state, calls.length], ['failed', 2]);
  const segments = transcript('t').segments;
  const claim = (extra: any) => JSON.stringify([{ segmentId: 's000001', owner: '甲', narrator: 'unknown', kind: 'personal', summary: 'x', ...extra }]);
  assert.equal(parseClaims(claim({}), segments, ['甲', '乙'])[0].start, 0);
  for (const wrong of [{ owner: '丙' }, { owner: 'shared' }, { kind: 'unknown' }, { summary: '' }, { narrator: '丙' }, { kind: 'x' }]) assert.throws(() => parseClaims(claim(wrong), segments, ['甲', '乙']));
  assert.equal(nextBatch(Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, start: i, end: i, text: 'x' })), 50).part.length, 10);
});

// ── 後台設定 ────────────────────────────────────────────────────────────────

test('問答設定：驗證、歷史還原、讀得懂舊格式；一般會員和審核員不能看', async () => {
  const { app } = await setup({ daily: 6, cost: 1 });
  app.db.insert('qa_settings', { key: 'replyDirections', value: '舊的語氣設定', updatedAt: 1 });
  for (const as of ['newbie', 'auditor']) assert.equal((await app.call('GET', '/api/manage/qa', { as })).status, 403);
  const load = async () => (await app.call('GET', '/api/manage/qa', { as: 'owner' })).data;
  const save = (config: any) => app.call('PUT', '/api/manage/qa', { as: 'owner', body: config });
  const { config } = await load();
  assert.deepEqual([config.enabled, config.limits['3%'], config.rules.styleDirections, config.globalDaily], [true, { daily: 6, cost: 1 }, '舊的語氣設定', 12]);
  const edited = { ...config, enabled: false, globalDaily: 20, rules: { ...config.rules, emojiMin: 1 } };
  assert.equal((await save({ ...config, globalDaily: 101 })).status, 400);
  assert.equal((await save({ ...config, model: 'gpt-6-luna' })).status, 503);
  assert.equal((await save({ ...config, model: 'other' })).status, 400);
  const saved = (await save(edited)).data;
  assert.deepEqual([saved.config, saved.history.length], [edited, 1]);
  assert.equal(JSON.parse(app.db.rows("SELECT value FROM qa_settings WHERE key='limits'")[0].value)['3%'].cost, 10, '這一頁不改次數，原本的要留著');
  // 打開花錢或調高上限要先同意；其他設定都不會多花錢
  app.env.OPENAI_API_KEY = 'test';
  const paying = { ...edited, model: 'gpt-6-luna', dailyUsd: .5 };
  assert.equal((await save(paying)).status, 402);
  assert.equal(app.db.rows("SELECT value FROM qa_settings WHERE key='dailyUsd'")[0].value, '0');
  for (const dailyUsd of [-1, 10.01, .001, .01]) assert.equal((await save({ ...paying, dailyUsd, pay: true })).status, 400, `${dailyUsd}`);
  assert.equal((await save({ ...paying, pay: true })).data.config.dailyUsd, .5);
  assert.equal((await save({ ...paying, dailyUsd: .6 })).status, 402);
  const { dailyUsd: _, ...old } = paying;
  assert.equal((await save(old)).data.config.dailyUsd, 0, '還沒更新的舊網頁不會送這一項，就當作不花錢');
  const paid = (await load()).history[0];
  assert.equal(paid.dailyUsd, .5);
  assert.equal((await app.call('POST', '/api/manage/qa/restore', { as: 'owner', body: { id: paid.id } })).status, 402);
  const restore = (body: any) => app.call('POST', '/api/manage/qa/restore', { as: 'owner', body: { id: saved.history[0].id, ...body } });
  const restored = (await restore({})).data;
  assert.deepEqual(restored.config, config);
});

test('後台設定各獎銜的次數和電池：只有超級管理員能改，缺一種獎銜就不收，改了什麼都有紀錄，也能還原', async () => {
  const { app } = await setup({ daily: 0 });
  const path = '/api/manage/qa/limits', put = (limits: any, as = 'owner') => app.call('PUT', path, { as, body: { limits } });
  for (const as of ['newbie', 'auditor']) assert.deepEqual([(await app.call('GET', path, { as })).status, (await put({}, as)).status], [403, 403]);
  const { limits } = (await app.call('GET', path, { as: 'owner' })).data;
  assert.deepEqual([Object.keys(limits), new Set(Object.values(limits).map((row: any) => `${row.daily}/${row.cost}`))], [[...LIMIT_ROWS], new Set(['1/0'])]);
  const next = { ...limits, 白金: { daily: 5, cost: .5 } };
  for (const wrong of [{ daily: -1, cost: 0 }, { daily: 1.5, cost: 0 }, { daily: 101, cost: 0 }, { daily: 1, cost: -1 }, { daily: 1, cost: 101 }, { daily: null, cost: 0 }, undefined]) assert.equal((await put({ ...limits, 白金: wrong })).status, 400);
  assert.equal((await put(limits)).status, 200);
  assert.equal(app.db.rows('SELECT COUNT(*) AS n FROM admin_logs')[0].n, 0, '沒有改就不留紀錄');
  assert.deepEqual((await put(next)).data.limits, next);
  assert.deepEqual([(await qa(app, 'platinum')).data.status.cost, (await qa(app, 'newbie')).data.status.cost], [.5, 0]);
  assert.equal(app.db.rows('SELECT detail FROM admin_logs')[0].detail, '白金：1 次 0 顆 → 5 次 0.5 顆');
  const { history } = (await app.call('GET', '/api/manage/qa', { as: 'owner' })).data;
  assert.equal((await app.call('POST', '/api/manage/qa/restore', { as: 'owner', body: { id: history[0].id } })).data.config.limits['白金'].daily, 1);
  // 以前的版本沒有這張表，還原時維持現在的
  await put(next);
  app.db.sqlite.exec("UPDATE qa_settings_history SET configJson=json_remove(configJson,'$.limits')");
  assert.equal((await app.call('POST', '/api/manage/qa/restore', { as: 'owner', body: { id: history[0].id } })).data.config.limits['白金'].daily, 5);
});

test('預覽回答：免費的直接試，要花錢的先同意；一天十次、不會公開留言', async () => {
  const { app, calls } = await setup();
  const config = (await app.call('GET', '/api/manage/qa', { as: 'owner' })).data.config;
  const preview = (body: any = {}) => app.call('POST', '/api/manage/qa/preview', { as: 'owner', body: { speaker: '許文雄', question: '怎麼列名單', model: config.model, rules: config.rules, ...body } });
  const { data } = await preview();
  assert.deepEqual([data.answer, data.repaired, data.previewsLeft, data.model, data.today.usd], [GOOD, false, 9, FREE_MODEL, 0]);
  assert.equal((await preview({ model: 'gpt-6-luna' })).data.model, FREE_MODEL, '沒有打開花錢，就算選了 ChatGPT 也是免費的模型回答');
  allow(app, 1); app.env.OPENAI_API_KEY = 'test';
  assert.equal((await preview({ model: 'gpt-6-luna' })).status, 402);
  assert.equal(app.db.rows('SELECT * FROM comments').length, 0);
  app.db.sqlite.exec('UPDATE qa_admin_preview_daily SET used=10');
  assert.equal((await preview({ pay: true })).status, 429);
  assert.equal(calls.length, 2);
});

test('身分分級：還沒審核通過的獎銜算一般會員', () => {
  const viewer = (rank: string) => ({ rank }) as any;
  assert.deepEqual([null, viewer('無'), viewer('12%初階'), viewer('白金'), viewer('創辦人翡翠'), viewer('鑽石級以上'), viewer('皇冠大使'), viewer('看不懂')].map(limitRow), ['訪客', '無', '12%初階', '白金', '創辦人翡翠', '鑽石級以上', '鑽石級以上', '無']);
});

test('後台「最近的提問」看得到問題和回答；刪除以後就看不到內容', async () => {
  const { app } = await setup({ daily: 5 });
  const { entry } = (await ask(app, 'newbie')).data;
  // 夥伴在那一題下面的留言不是 AI 的回答
  app.db.insert('comments', { id: 'c-friend', trackId: 'talk', authorId: 'poor', authorName: 'poor', content: '我也想知道', replyToId: entry.id, createdAt: Date.now() + 1000 });
  const records = async () => (await app.call('GET', '/api/manage/qa', { as: 'owner' })).data.records;
  const [record, ...rest] = await records();
  assert.equal(rest.length, 0);
  assert.deepEqual([record.question, record.answer, record.answeredAs, record.status], ['列名單要怎麼開始？', GOOD, '許文雄', 'done']);
  assert.equal((await app.call('DELETE', `/api/comments/${entry.id}`, { as: 'newbie' })).status, 200);
  const [gone] = await records();
  assert.deepEqual([gone.asker, gone.question, gone.answer], ['已刪除的留言', '', '']);
});
