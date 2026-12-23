import assert from 'node:assert/strict';
import test from 'node:test';
import { wholeSentences, writeNextBiography } from '../app/server/ai/biography';
import { cite, pick, relevance, type Excerpt } from '../app/server/ai/excerpts';
import { finalText } from '../app/server/ai/models';
import { closeStuckQuestions, compose, tierOf } from '../app/server/ai/qa';
import { checkAnswer, DEFAULT_RULES, tidyAnswer, withNote, withoutNote } from '../app/server/ai/rules';
import { analyzeNextStory, nextBatch, parseClaims } from '../app/server/ai/stories';
import { migrate } from '../app/server/db/migrate';
import { taiwanDay } from '../app/shared/time';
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

async function setup({ enabled = true, replies = [GOOD] as (string | Error)[] } = {}) {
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
  if (enabled) app.db.insert('qa_settings', { key: 'enabled', value: 'true', updatedAt: 1 });
  const calls: any[] = [];
  app.env.AI = { run: async (model: string, input: any) => {
    calls.push({ model, input });
    const reply = replies[Math.min(calls.length, replies.length) - 1];
    if (reply instanceof Error) throw reply;
    return { response: reply };
  } };
  return { app, calls };
}
const ask = (app: TestApp, as: string, body: any = {}, id = 'talk') => app.call('POST', `/api/qa/${id}`, { as, body: { question: '列名單要怎麼開始？', scope: 'current', cost: 0, ...body } });
const qa = (app: TestApp, as: string, id = 'talk') => app.call('GET', `/api/qa/${id}`, { as });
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
});

test('找片段：少見的詞優先，問不到關鍵詞就平均取樣；引用指到最像的那一句', () => {
  const excerpts = lines.map((text, i): Excerpt => ({ trackId: 't', title: 'T', label: '', parts: [{ start: i * 10, text: '各位夥伴' }, { start: i * 10 + 5, text }] }));
  assert.ok(relevance('名單的三類是什麼', lines)[3] > relevance('名單的三類是什麼', lines)[0]);
  assert.equal(pick(excerpts, '名單的三類是什麼', 1)[0].parts[1].text, lines[3]);
  assert.deepEqual(pick(excerpts, '重點？', 4).map(e => e.parts[0].start), [0, 20, 40, 60]);
  const [first] = cite('把名單分成三類，先聯絡熟的朋友', excerpts);
  assert.deepEqual([first.start, first.text], [35, lines[3]]);
  assert.deepEqual(cite('xyz', excerpts), []);
});

test('提問：寫成留言，AI 用講師的名字回覆，附上可以跳轉的引用，並通知發問的人', async () => {
  const { app, calls } = await setup();
  assert.deepEqual((await qa(app, 'newbie')).data.status, { open: true, reason: '', unlimited: false, freeLeft: 2, left: 5, cost: 0, speakers: [], usd: 0 });
  const { status, data } = await ask(app, 'newbie');
  assert.equal(status, 200);
  assert.deepEqual([data.entry.status, data.entry.question, data.entry.answer.speaker, data.entry.answer.text], ['done', '列名單要怎麼開始？', '許文雄', GOOD]);
  assert.ok(data.entry.answer.citations.length && data.entry.answer.citations.every((c: any) => c.trackId === 'talk' && lines.some(line => c.text.startsWith(line))));
  assert.deepEqual([data.status.freeLeft, data.status.left], [1, 4]);
  const [reply] = app.db.rows("SELECT * FROM comments WHERE id LIKE 'qa-%'");
  assert.deepEqual([reply.authorBadge, reply.authorName, reply.authorEmail, reply.replyToId, reply.content], ['AI_SPEAKER', '許文雄', '', data.entry.id, withNote(GOOD)]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].input.messages[1].content, /列名單要怎麼開始/);
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM member_notifications WHERE userId='newbie'")[0].n, 1);
  // 只列自己的提問，別人的在心得區看
  const seen = async (as: string) => { const { entries, others } = (await qa(app, as)).data; return [entries.length, others]; };
  assert.deepEqual([await seen('newbie'), await seen('platinum'), await seen('guest')], [[1, false], [0, true], [0, true]]);
  assert.equal(balance(app, 'newbie'), 3);
});

test('免費次數用完才收電池，金額要和確認的一樣；失敗不扣電池也不算次數，可以再問同一題', async () => {
  const { app } = await setup({ replies: [GOOD, '', '', '', GOOD] });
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
  assert.equal((await ask(app, 'platinum', { again: failed.entry.id })).status, 404);
  const again = (await ask(app, 'newbie', { cost: 1, again: failed.entry.id })).data.entry;
  assert.deepEqual([again.id, again.status, balance(app, 'newbie')], [failed.entry.id, 'done', 1]);
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM comments WHERE id LIKE 'c-%'")[0].n, 2);
});

test('次數上限：個人、全站、同時送出都守得住；超級管理員不計次', async () => {
  const { app } = await setup();
  setUsed(app, 'member:platinum', 24);
  setUsed(app, '__global__', 3);
  const results = await Promise.all([1, 2, 3].map(() => ask(app, 'platinum', { cost: .4 })));
  assert.equal(results.filter(r => r.status === 200).length, 1);
  assert.deepEqual([used(app, 'member:platinum'), used(app, '__global__')], [25, 4]);
  setUsed(app, '__global__', 12);
  assert.match((await qa(app, 'newbie')).data.status.reason, /全站/);
  assert.equal((await ask(app, 'newbie')).status, 409);
  assert.equal((await ask(app, 'owner')).status, 402);
  assert.equal((await ask(app, 'owner', { pay: true })).data.entry.status, 'done');
  assert.equal(used(app, '__global__'), 12);
});

test('訪客換瀏覽器也不能重置次數', async () => {
  const { app } = await setup();
  app.db.insert('qa_settings', { key: 'globalDaily', value: '100', updatedAt: 1 });
  let answered = 0;
  for (let i = 0; i < 9; i += 1) {
    const { status, data } = await ask(app, `visitor-${i % 5}`, {}, 'talk');
    if (status === 200 && data.entry.status === 'done') answered += 1;
  }
  assert.equal(answered, 6);
});

test('看不到的錄音不能問；沒有逐字稿、功能關閉、沒有 AI 都會說明原因', async () => {
  const { app } = await setup();
  assert.equal((await ask(app, 'newbie', {}, 'gold')).status, 403);
  assert.equal((await qa(app, 'guest', 'gold')).status, 401);
  assert.match((await qa(app, 'newbie', 'empty')).data.status.reason, /逐字稿/);
  assert.equal((await ask(app, 'newbie', {}, 'empty')).status, 409);
  assert.equal((await ask(app, 'newbie', { question: ' ' })).status, 400);
  delete app.env.AI;
  assert.deepEqual([(await qa(app, 'owner')).data.status.open, (await qa(app, 'owner')).data.status.reason], [false, '問答功能目前無法使用']);
  const off = (await setup({ enabled: false })).app;
  assert.equal((await qa(off, 'newbie')).data.status.open, false);
  assert.equal((await qa(off, 'owner')).data.status.open, true);
  assert.equal(off.db.rows('SELECT * FROM comments').length, 0);
});

test('問所有演講：回答是公開的，不引用比這場更高權限的錄音', async () => {
  const { app, calls } = await setup({ replies: ['我相信你！😊🌟💪 跟進要在四十八小時內完成，先關心對方，好嗎？'] });
  const { data } = await ask(app, 'platinum', { scope: 'all', question: '列名單之後怎麼跟進？' });
  const evidence = calls[0].input.messages[1].content;
  assert.match(evidence, /四十八小時/);
  assert.doesNotMatch(evidence, /秘密/);
  assert.equal(data.entry.answer.citations[0].trackId, 'second');
  app.db.sqlite.exec("UPDATE tracks SET requiredRank='鑽石' WHERE id='second'");
  assert.ok((await qa(app, 'platinum')).data.entries[0].answer.citations.every((c: any) => c.trackId === 'talk'));
});

test('格式不合格只修改一次；修改後還是差一點就用比較好的那一版', async () => {
  const { app, calls } = await setup({ replies: ['請列名單。', '我相信你可以列好名單，加油！'] });
  const excerpt: Excerpt = { trackId: 't', title: 'T', label: '【T】', parts: [{ start: 0, text: lines[0] }] };
  const result = await compose(app.env, '@cf/qwen/qwen3-30b-a3b-fp8', DEFAULT_RULES, '怎麼列名單', [excerpt]);
  assert.deepEqual([result.answer, result.repaired, result.issues.length, calls.length], ['我相信你可以列好名單，加油！', true, 2, 2]);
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
  app.db.insert('comments', { id: 'c-old', trackId: 'talk', authorId: 'newbie', authorName: '小新', content: '@許文雄 怎麼列名單？', createdAt: 10 });
  app.db.insert('qa_claims', { commentId: 'c-old', identity: 'member:newbie', day: '2026-01-01', trackId: 'talk', mode: 'current', status: 'done', createdAt: 10 });
  app.db.insert('comments', { id: 'qa-old', trackId: 'talk', authorName: '許文雄', authorBadge: 'AI_SPEAKER', content: `先寫一百個。\n<本留言由ai回覆，僅供參考，非本人回覆！>`, createdAt: 20, replyToId: 'c-old' });
  const [entry] = (await qa(app, 'newbie')).data.entries;
  assert.deepEqual([entry.question, entry.answer.text, entry.answer.citations, entry.status], ['怎麼列名單？', '先寫一百個。', [], 'done']);
  const bio = (await app.call('GET', `/api/speakers/${encodeURIComponent('許文雄')}/bio`)).data;
  assert.deepEqual([bio.questions.length, bio.questions[0].question, bio.questions[0].title], [1, '怎麼列名單？', '列名單']);
});

// ── 講師介紹 ────────────────────────────────────────────────────────────────

const bioOf = (app: TestApp, name = '許文雄', as = 'guest') => app.call('GET', `/api/speakers/${encodeURIComponent(name)}/bio`, { as });

test('講師介紹：背景產生、只用公開錄音、來源沒變就不再呼叫 AI', async () => {
  const { app, calls } = await setup({ replies: ['許文雄常分享列名單的方法。他重視每天跟進'] });
  assert.equal((await bioOf(app, '沒有這個人')).status, 404);
  assert.deepEqual((await bioOf(app)).data, { state: 'pending', biography: '', updatedAt: 0, questions: [] });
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

test('多人演講：分析前不開放問答；分析後由指定的講師回答，只用屬於他的故事', async () => {
  const { app, calls, story } = await couple(['壞掉的 JSON', claims, GOOD]);
  assert.match((await qa(app, 'newbie', 'couple')).data.status.reason, /多位講師/);
  assert.equal((await bioOf(app, '呂素如')).data.state, 'review_required');
  assert.equal((await story({ action: 'start' })).status, 402);
  assert.equal((await story({ action: 'start', pay: true, usd: .001 })).status, 409);
  assert.equal((await story({ action: 'start', pay: true, usd: .01 })).data.state, 'running');
  await analyzeNextStory(app.env);
  const { data } = await story();
  assert.deepEqual([data.state, data.done, data.total, data.claims.length, calls.length], ['approved', 8, 8, 3, 2]);
  assert.deepEqual((await qa(app, 'newbie', 'couple')).data.status.speakers, ['陳維德', '呂素如']);
  assert.equal((await ask(app, 'newbie', {}, 'couple')).status, 400);
  const { data: answered } = await ask(app, 'newbie', { speaker: '呂素如' }, 'couple');
  assert.equal(answered.entry.answer.speaker, '呂素如');
  const sent = calls.at(-1).input.messages[1].content;
  assert.match(sent, /兩人一起打電話（夫妻共同經歷）/); assert.doesNotMatch(sent, /一百個名字|早睡早起/);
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
  assert.equal((await qa(app, 'newbie', 'couple')).data.status.open, false);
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
  const { app } = await setup();
  app.db.insert('qa_settings', { key: 'policies', value: '[{"daily":3,"free":3,"cost":0},{"daily":6,"free":2,"cost":10},{"daily":10,"free":4,"cost":8},{"daily":25,"free":10,"cost":4},{"daily":40,"free":20,"cost":2}]', updatedAt: 1 });
  app.db.insert('qa_settings', { key: 'replyDirections', value: '舊的語氣設定', updatedAt: 1 });
  for (const as of ['newbie', 'auditor']) assert.equal((await app.call('GET', '/api/manage/qa', { as })).status, 403);
  const load = async () => (await app.call('GET', '/api/manage/qa', { as: 'owner' })).data;
  const save = (config: any) => app.call('PUT', '/api/manage/qa', { as: 'owner', body: config });
  const { config } = await load();
  assert.deepEqual([config.enabled, config.policies[1], config.rules.styleDirections, config.globalDaily], [true, { daily: 6, free: 2, cost: 1 }, '舊的語氣設定', 12]);
  const edited = { ...config, enabled: false, globalDaily: 20, rules: { ...config.rules, emojiMin: 1 } };
  assert.equal((await save({ ...config, globalDaily: 101 })).status, 400);
  assert.equal((await save({ ...config, policies: config.policies.map((p: any) => ({ ...p, free: p.daily + 1 })) })).status, 400);
  assert.equal((await save({ ...config, model: 'gpt-6-luna' })).status, 503);
  assert.equal((await save({ ...config, model: 'other' })).status, 400);
  const saved = (await save(edited)).data;
  assert.deepEqual([saved.config, saved.history.length], [edited, 1]);
  assert.equal(JSON.parse(app.db.rows("SELECT value FROM qa_settings WHERE key='policies'")[0].value)[1].cost, 10);
  // 重新開放、調高次數或換較貴的模型都會讓每天的最高費用變多，要先同意
  assert.equal((await save({ ...edited, enabled: true })).status, 402);
  const restore = (body: any) => app.call('POST', '/api/manage/qa/restore', { as: 'owner', body: { id: saved.history[0].id, ...body } });
  assert.equal((await restore({})).status, 402);
  const restored = (await restore({ pay: true })).data;
  assert.deepEqual([restored.config, restored.history.length], [config, 2]);
});

test('預覽回答：要先同意費用、一天十次、不會公開留言', async () => {
  const { app, calls } = await setup();
  const config = (await app.call('GET', '/api/manage/qa', { as: 'owner' })).data.config;
  const preview = (body: any = {}) => app.call('POST', '/api/manage/qa/preview', { as: 'owner', body: { trackId: 'talk', question: '怎麼列名單', model: config.model, rules: config.rules, ...body } });
  assert.equal((await preview()).status, 402);
  const { data } = await preview({ pay: true });
  assert.deepEqual([data.answer, data.repaired, data.previewsLeft], [GOOD, false, 9]);
  assert.equal(app.db.rows('SELECT * FROM comments').length, 0);
  app.db.sqlite.exec('UPDATE qa_admin_preview_daily SET used=10');
  assert.equal((await preview({ pay: true })).status, 429);
  assert.equal(calls.length, 1);
});

test('身分分級：還沒審核通過的獎銜算一般會員', () => {
  const viewer = (rank: string) => ({ rank }) as any;
  assert.deepEqual([null, viewer('無'), viewer('12%初階'), viewer('15%'), viewer('金章'), viewer('白金'), viewer('創辦人翡翠'), viewer('鑽石級以上')].map(tierOf), [0, 1, 1, 2, 2, 3, 3, 4]);
});
