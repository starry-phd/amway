import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CLEANUP, replaceSentence, sentenceAt, splitSentences, textChange, transcribeCostUsd } from '../app/shared/transcripts';
import { isChinese, toTraditional } from '../app/server/transcribe/chinese';
import { cleanSegments, cleanText, fillerCandidates } from '../app/server/transcribe/cleanup';
import { transcribe, type Step } from '../app/server/transcribe/pipeline';
import { startNextTranscript } from '../app/server/transcribe/schedule';
import { joinSpeech, readSpeech, toVtt } from '../app/server/transcribe/whisper';
import { migrate } from '../app/server/db/migrate';
import { taiwanDay } from '../app/shared/time';
import { testApp, type TestApp } from './support/app';

const HOUR = 3600_000;
const segments = [
  { id: 's000001', start: 0, end: 6, text: '各位夥伴大家好，今天很開心跟大家分享。你準備好了嗎？' },
  { id: 's000002', start: 6, end: 10, text: '我們從列名單開始。' },
  { id: 's000003', start: 10, end: 14, text: '然後，我們要行動。' }
];
const stored = (trackId: string, extra: Record<string, any> = {}) => ({ version: 5, trackId, model: 'whisper', language: 'zh-Hant-TW', createdAt: 1000, durationSeconds: 100, text: segments.map(s => s.text).join('\n'), segments, cleanupVersion: 1, cleanedSegments: [{ id: 's000003', text: '我們要行動。' }], ...extra });

async function addTranscript(app: TestApp, trackId: string, status = 'ready') {
  const r2Key = `transcripts/${trackId}/transcript.json`;
  await app.files.put(r2Key, JSON.stringify(stored(trackId)));
  app.db.insert('transcript_index', { trackId, status, r2Key, segmentCount: 3, wordCount: 40, createdAt: 1, updatedAt: Date.now() });
}

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上', batteries: 5 });
  await app.member({ id: 'auditor', role: '獎銜審核員', rank: '銀章' });
  await app.member({ id: 'silver', rank: '銀章', batteries: 10 });
  await app.member({ id: 'platinum', rank: '白金', batteries: 10 });
  await app.member({ id: 'poor', rank: '銀章', batteries: .5 });
  await app.member({ id: 'uploader', rank: '銀章', canUpload: true });
  app.track({ id: 'talk', title: '列名單' });
  app.track({ id: 'gold', requiredRank: '金章' });
  await addTranscript(app, 'talk');
  await addTranscript(app, 'gold');
  return app;
};
const balance = (app: TestApp, id: string) => app.central.rows('SELECT COALESCE(SUM(deltaUnits),0) AS n FROM battery_transactions WHERE userId=?', id)[0].n / 10;
const open = (app: TestApp, as: string, id = 'talk') => app.call('GET', `/api/transcripts/${id}`, { as });
const fix = (app: TestApp, as: string, before: string, text: string, segment = 's000002') => app.call('PUT', `/api/transcripts/talk/segments/${segment}`, { as, body: { before, text } });
/** 超級管理員指定他可以看和修改逐字稿。 */
const choose = async (app: TestApp, id: string) => { await migrate(app.env); app.db.sqlite.exec(`UPDATE users SET canEditTranscripts=1 WHERE id='${id}'`); };
const review = (app: TestApp, id: string, body: any, as = 'owner') => app.call('POST', `/api/manage/transcripts/corrections/${id}`, { as, body });

test('句子：依標點切開、時間照字數分配、找得到目前講到哪一句', () => {
  const sentences = splitSentences(segments);
  assert.deepEqual(sentences.map(s => s.text), ['各位夥伴大家好，今天很開心跟大家分享。', '你準備好了嗎？', '我們從列名單開始。', '然後，我們要行動。']);
  assert.ok(sentences.every((s, i) => s.end > s.start && (!i || s.start >= sentences[i - 1].start)));
  assert.equal(new Set(sentences.map(s => s.key)).size, sentences.length);
  assert.deepEqual([-1, 0, 5, 7, 99].map(time => sentenceAt(sentences, time)), [-1, 0, 1, 2, 3]);
  const long = splitSentences([{ id: 'a', start: 0, end: 60, text: '這是一段完全沒有標點的話'.repeat(8) }, { id: 'b', start: 60, end: 70, text: 'Extraordinary opportunities everywhere around international communities' }]);
  assert.ok(long.every(s => [...s.text].length <= 45));
  assert.equal(long.filter(s => s.segmentId === 'a').map(s => s.text).join(''), '這是一段完全沒有標點的話'.repeat(8));
  assert.ok(long.filter(s => s.segmentId === 'b').every(s => 'Extraordinary opportunities everywhere around international communities'.split(' ').join(' ').includes(s.text) && !/^[a-z]{1,3}$/.test(s.text)));
  const second = sentences[1];
  assert.equal(replaceSentence(segments[0].text, second, '你準備好了沒？'), '各位夥伴大家好，今天很開心跟大家分享。你準備好了沒？');
  assert.deepEqual(textChange('我們從列名單開始。', '我們從寫名單開始。'), { head: '我們從', removed: '列', added: '寫', tail: '名單開始。' });
});

test('語音辨識結果：分段、字幕、純文字三種格式都讀得懂，時間接成整場', () => {
  assert.deepEqual(readSpeech({ transcription_info: { segments: [{ start: 1, end: 2, text: ' 你好 ' }, { start: 2, end: 3, text: '' }] } }), [{ start: 1, end: 2, text: '你好' }]);
  assert.deepEqual(readSpeech({ vtt: 'WEBVTT\n\n1\n00:00:01.500 --> 00:01:02.000\n大家\n好\n\n01:00:00.000 --> 01:00:01.000\n再見\n' }), [{ start: 1.5, end: 62, text: '大家 好' }, { start: 3600, end: 3601, text: '再見' }]);
  assert.deepEqual(readSpeech({ text: '只有文字', transcription_info: { duration: 30 } }), [{ start: 0, end: 30, text: '只有文字' }]);
  assert.deepEqual(readSpeech({}), []);
  const joined = joinSpeech([[{ start: 5, end: 8, text: 'a' }], [{ start: 1, end: 999, text: 'b' }]], 200);
  assert.deepEqual(joined, [{ id: 's000001', start: 5, end: 8, text: 'a' }, { id: 's000002', start: 181, end: 200, text: 'b' }]);
  assert.equal(toVtt(joined.slice(0, 1)), 'WEBVTT\n\n1\n00:00:05.000 --> 00:00:08.000\na\n');
});

test('清理口頭禪：只刪沒意義的，有意義的詞和強調都留著', async () => {
  const rules = DEFAULT_CLEANUP;
  assert.equal(cleanText('呃，今天，我我我想分享，非常非常重要。', rules), '今天，我想分享，非常非常重要。');
  assert.equal(cleanText('厄運過去了，嗯，對。', rules), '厄運過去了，嗯，對。');
  assert.equal(cleanText('呃', rules), '呃');
  assert.equal(cleanText('呃，好', { ...rules, enabled: false }), '呃，好');
  assert.deepEqual(fillerCandidates('那個，那個問題就是這樣。然後，走吧', rules).map(c => c.word), ['那個', '然後']);
  const env = { AI: { run: async () => ({ response: '{"selected":{"0":["0:那個"]}}' }) } } as any;
  assert.deepEqual(await cleanSegments(env, [{ id: 'a', text: '那個，走吧' }, { id: 'b', text: '好的' }], rules), [{ id: 'a', text: '走吧' }]);
  const broken = { AI: { run: async () => { throw new Error('down'); } } } as any;
  assert.deepEqual(await cleanSegments(broken, [{ id: 'a', text: '那個，走吧' }], rules), []);
});

test('中文才轉繁體；模型回傳的格式不對就保留原句', async () => {
  assert.equal(isChinese(['我们今天在这里跟你们分享这个机会，你们要会说也要会做，我们一起努力的话就会成功']), true);
  assert.equal(isChinese(['今日はとても良い天気ですね。みなさんと一緒に勉強できてうれしいです。ありがとうございます。漢字漢字漢字漢字漢字漢字']), false);
  assert.equal(isChinese(['Hello everyone, welcome to the show']), false);
  const reply = (response: string) => ({ AI: { run: async () => ({ response }) } }) as any;
  assert.deepEqual(await toTraditional(reply('```json\n["我們，","你好"]\n```'), ['我们', '你好']), ['我們，', '你好']);
  assert.deepEqual(await toTraditional(reply('["只有一句"]'), ['我们', '你好']), ['我们', '你好']);
});

test('逐字稿只有超級管理員和他指定的會員看得到；指定、取消馬上生效，並通知本人', async () => {
  const app = await setup();
  const allow = (id: string, on: boolean, as = 'owner') => app.call('PUT', `/api/manage/members/${id}`, { as, body: { canEditTranscripts: on } });
  const me = async (as: string) => (await app.call('GET', '/api/session', { as })).data.me.canEditTranscripts;
  assert.equal((await open(app, 'guest')).status, 401);
  for (const as of ['platinum', 'uploader', 'auditor']) assert.deepEqual([(await open(app, as)).status, (await fix(app, as, segments[1].text, 'x')).status, await me(as)], [403, 403, false], as);
  assert.deepEqual((await open(app, 'owner')).data.segments.map((s: any) => s.text), [segments[0].text, segments[1].text, '我們要行動。']);
  assert.equal(await me('owner'), true);
  assert.equal((await allow('platinum', true, 'auditor')).status, 403, '只有超級管理員能指定');
  assert.equal((await allow('platinum', true)).data.canEditTranscripts, true);
  await allow('platinum', true);
  assert.deepEqual([(await open(app, 'platinum')).data.state, await me('platinum')], ['open', true]);
  assert.equal((await fix(app, 'platinum', segments[1].text, '我們從寫名單開始。')).status, 200);
  assert.equal(app.db.rows("SELECT * FROM member_notifications WHERE userId='platinum' AND type='transcriber'").length, 1, '重複按不會重複通知');
  assert.equal((await open(app, 'platinum', 'gold')).data.state, 'open');
  await choose(app, 'silver');
  assert.equal((await open(app, 'silver', 'gold')).status, 403, '聽不到的錄音，指定了也看不到');
  await allow('platinum', false);
  assert.deepEqual([(await open(app, 'platinum')).status, await me('platinum')], [403, false]);
  assert.equal((await open(app, 'owner')).data.segments[1].text, '我們從寫名單開始。', '改過的句子保留');
});

test('重新轉錄期間和失敗後，還是看得到舊稿', async () => {
  const app = await setup();
  await choose(app, 'silver');
  for (const status of ['pending', 'queued', 'processing', 'failed']) {
    app.db.sqlite.exec(`UPDATE transcript_index SET status='${status}' WHERE trackId='talk'`);
    const { data } = await open(app, 'silver');
    assert.deepEqual([data.state, data.renewing, data.segments.length], ['open', true, 3]);
  }
  app.track({ id: 'new' });
  assert.deepEqual((await open(app, 'silver', 'new')).data, { state: 'none' });
  app.db.insert('transcript_index', { trackId: 'new', status: 'processing', createdAt: 1, updatedAt: 1 });
  assert.deepEqual((await open(app, 'silver', 'new')).data, { state: 'working' });
});

test('勘誤：同一句可以一改再改，獎勵只給第一次；同時改只有一個成功', async () => {
  const app = await setup();
  await choose(app, 'silver');
  const before = segments[1].text;
  assert.equal((await fix(app, 'guest', before, '我們從寫名單開始。')).status, 401);
  assert.equal((await fix(app, 'poor', before, '我們從寫名單開始。')).status, 403);
  assert.equal((await fix(app, 'silver', before, before)).status, 400);
  assert.equal((await fix(app, 'silver', before, '  ')).status, 400);
  assert.equal((await fix(app, 'silver', before, 'x', 'nope')).status, 404);
  assert.deepEqual((await fix(app, 'silver', before, '我們從寫名單開始。')).data, { reward: .1 });
  // 舊版在這裡永遠回 409
  assert.deepEqual((await fix(app, 'silver', '我們從寫名單開始。', '我們就從寫名單開始。')).data, { reward: 0 });
  assert.equal((await fix(app, 'silver', before, '舊的內容')).status, 409);
  assert.equal((await open(app, 'silver')).data.segments[1].text, '我們就從寫名單開始。');
  const race = await Promise.all(['甲版本', '乙版本'].map(text => fix(app, 'silver', segments[0].text, text, 's000001')));
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
  assert.equal(balance(app, 'silver'), 10.2);
  assert.equal((await fix(app, 'silver', '我們要行動。', '我們要馬上行動。', 's000003')).status, 200);
});

test('審核：通過、補充、退回；退回恢復原文並收回獎勵，只收一次，並通知本人', async () => {
  const app = await setup();
  await choose(app, 'silver');
  await fix(app, 'silver', segments[1].text, '我們從寫名單開始。');
  await fix(app, 'silver', segments[0].text, '亂改', 's000001');
  const list = async (view = 'pending') => (await app.call('GET', `/api/manage/transcripts/corrections?view=${view}`, { as: 'owner' })).data.corrections;
  const [wrong, right] = (await list()).sort((a: any, b: any) => a.start - b.start);
  assert.deepEqual([right.before, right.after, right.member, right.reward, right.status, right.current], [segments[1].text, '我們從寫名單開始。', 'silver', .1, 'pending_review', true]);
  for (const as of ['silver', 'auditor']) assert.equal((await review(app, right.id, { action: 'accept' }, as)).status, 403);
  assert.equal((await review(app, right.id, { action: 'supplement' })).status, 400);
  assert.equal((await review(app, right.id, { action: 'accept' })).status, 200);
  assert.equal((await review(app, right.id, { action: 'accept' })).status, 409);
  assert.equal((await review(app, right.id, { action: 'supplement', text: '我們從寫下名單開始。' })).status, 200);
  assert.equal(balance(app, 'silver'), 10.2);
  // 獎勵已經花掉也要收得回來
  app.central.sqlite.exec("INSERT INTO battery_transactions(id,userId,deltaUnits,balanceAfterUnits,type,sourceApp,description,uniqueKey,createdAt) VALUES('spent','silver',-102,0,'x','echostars','x','spent',1)");
  assert.deepEqual((await Promise.all([review(app, wrong.id, { action: 'revoke' }), review(app, wrong.id, { action: 'revoke' })])).map(r => r.status).sort(), [200, 409]);
  assert.equal(balance(app, 'silver'), -.1);
  assert.deepEqual((await open(app, 'silver')).data.segments.slice(0, 2).map((s: any) => s.text), [segments[0].text, '我們從寫下名單開始。']);
  assert.deepEqual((await list('done')).map((c: any) => [c.status, c.rewardReversed]).sort(), [['revoked', true], ['supplemented', false]]);
  assert.deepEqual(app.db.rows("SELECT userId,title,link FROM member_notifications ORDER BY createdAt,title").map(n => [n.userId, n.link]), Array(3).fill(['silver', '/track/talk']));
  assert.equal((await review(app, 'nope', { action: 'accept' })).status, 404);
});

test('發獎的同時被退回：獎勵不會留在會員身上', async () => {
  const app = await setup();
  await choose(app, 'silver');
  // 模擬管理員在「存好修正」和「發獎」之間按了退回
  const batch = app.central.batch.bind(app.central);
  app.central.batch = async statements => { app.db.sqlite.exec("UPDATE transcript_correction_events SET status='revoked'"); return batch(statements); };
  assert.deepEqual((await fix(app, 'silver', segments[1].text, '新的內容')).data, { reward: 0 });
  assert.equal(balance(app, 'silver'), 10);
});

test('舊資料：中央代碼和站內代碼不同的會員，勘誤與通知都對得上', async () => {
  const app = await setup();
  app.central.insert('users', { id: 'central-9', primaryEmail: 'real@example.com', status: 'active', createdAt: 1, updatedAt: 1 });
  app.central.insert('profiles', { userId: 'central-9', name: '老會員', rank: '銀章', approvedRank: '銀章', rankApproved: 1, rankAuditStatus: 'approved', createdAt: 1, updatedAt: 1 });
  await app.member({ id: 'old' });
  app.central.sqlite.exec("UPDATE legacy_links SET userId='central-9' WHERE sourceUserId='old'");
  await choose(app, 'old');
  app.db.insert('transcript_correction_events', { id: 'legacy', trackId: 'talk', segmentId: 's000002', oldText: segments[1].text, newText: '舊版改過的句子。', userId: 'central-9', userName: '老會員', rewardUnits: 1, createdAt: 2000, updatedAt: 2000 });
  app.db.insert('transcript_correction_events', { id: 'before-redo', trackId: 'talk', segmentId: 's000001', oldText: 'x', newText: '重新轉錄前的修正', userId: 'central-9', createdAt: 500, updatedAt: 500 });
  const { data } = await open(app, 'old');
  assert.deepEqual(data.segments.slice(0, 2).map((s: any) => s.text), [segments[0].text, '舊版改過的句子。']);
  assert.equal((await review(app, 'legacy', { action: 'accept' })).status, 200);
  assert.equal(app.db.rows('SELECT userId FROM member_notifications')[0].userId, 'old');
});

test('語言提示只有上傳者本人和超級管理員能改', async () => {
  const app = await setup();
  app.track({ id: 'mine', uploaderId: 'uploader' });
  assert.deepEqual((await app.call('GET', '/api/transcripts/mine/language', { as: 'uploader' })).data, { language: 'auto' });
  assert.equal((await app.call('PUT', '/api/transcripts/mine/language', { as: 'uploader', body: { language: 'nan' } })).status, 200);
  assert.deepEqual((await app.call('GET', '/api/transcripts/mine/language', { as: 'owner' })).data, { language: 'nan' });
  assert.equal((await app.call('PUT', '/api/transcripts/talk/language', { as: 'uploader', body: { language: 'nan' } })).status, 403);
  assert.equal((await app.call('PUT', '/api/transcripts/mine/language', { as: 'silver', body: { language: 'nan' } })).status, 403);
  assert.equal((await app.call('PUT', '/api/transcripts/mine/language', { as: 'uploader', body: { language: 'klingon' } })).status, 400);
  await app.call('PUT', '/api/transcripts/mine/language', { as: 'uploader', body: { language: 'auto' } });
  assert.equal(app.db.rows('SELECT * FROM transcript_language_hints').length, 0);
});

test('後台：費用、清理規則的版本與還原、常錯字立刻套用到所有逐字稿、搜尋', async () => {
  const app = await setup();
  const manage = (method: string, path: string, body?: any, as = 'owner') => app.call(method, `/api/manage/transcripts${path}`, { as, body });
  const { rows, prices, available } = (await manage('GET', '')).data;
  assert.deepEqual([rows.length, rows.find((r: any) => r.trackId === 'talk').hasDraft, prices, available], [2, true, { correctionReward: .1 }, false]);
  assert.equal((await manage('PUT', '/prices', { correctionReward: 11 })).status, 400);
  assert.equal((await manage('PUT', '/prices', { correctionReward: .3 })).status, 200);
  assert.equal((await manage('GET', '')).data.prices.correctionReward, .3);

  const start = (await manage('GET', '/cleanup')).data;
  assert.deepEqual([start.version, start.rules, start.history], [1, DEFAULT_CLEANUP, []]);
  const rules = { ...DEFAULT_CLEANUP, replacements: [{ from: '列名單', to: '寫名單' }] };
  const saved = (await manage('PUT', '/cleanup', { version: 1, rules })).data;
  assert.deepEqual([saved.version, saved.history.map((h: any) => h.version)], [2, [2, 1]]);
  assert.equal((await manage('PUT', '/cleanup', { version: 1, rules })).status, 409);
  assert.equal((await manage('PUT', '/cleanup', { version: 2, rules: { ...rules, fillerWords: ['呃。'] } })).status, 400);
  assert.equal((await open(app, 'owner')).data.segments[1].text, '我們從寫名單開始。');
  assert.equal((await manage('GET', '/search?q=寫名單')).data.hits.length, 2);
  assert.equal((await manage('GET', '/search?q=寫')).status, 400);
  assert.deepEqual((await manage('GET', '/talk')).data.original[1].text, segments[1].text);
  const restored = (await manage('POST', '/cleanup/restore', { version: 1, current: 2 })).data;
  assert.deepEqual([restored.version, restored.rules.replacements], [3, []]);
  assert.equal((await open(app, 'owner')).data.segments[1].text, segments[1].text);
  assert.equal((await manage('POST', '/cleanup/preview', { text: '呃，那個，走', rules: DEFAULT_CLEANUP })).status, 402);
  assert.deepEqual((await manage('POST', '/cleanup/preview', { text: '呃，那個，走', rules: { ...DEFAULT_CLEANUP, semanticJudgment: false } })).data, { text: '那個，走' });
});

// ── 轉錄流程 ────────────────────────────────────────────────────────────────

function fakeCloud(app: TestApp, options: { failAt?: string } = {}) {
  const started: any[] = [], calls: string[] = [];
  let loaded = false;
  app.env.TRANSCRIPT_WORKFLOW = { create: async (options: any) => { started.push(options); } };
  app.env.AUDIO_SEGMENTER = { idFromName: (name: string) => name, get: () => ({ fetch: async (url: string, init: any = {}) => {
    const { pathname } = new URL(url);
    if (pathname === '/load') { loaded = init.method === 'POST'; return new Response('ok'); }
    return loaded ? new Response(new Uint8Array([1, 2, 3])) : new Response('gone', { status: 404 });
  } }) };
  app.env.AI = { run: async (model: string, input: any) => {
    calls.push(model);
    if (options.failAt && model.includes(options.failAt)) throw new Error('模型壞了');
    if (model.includes('whisper')) return { segments: [{ start: 0, end: 5, text: '我们今天在这里跟你们分享这个机会，你们要会说也要会做' }, { start: 5, end: 9, text: '呃，我们一起努力的话就会成功' }] };
    const last = input.messages.at(-1).content;
    return input.max_tokens === 4096 ? { response: last.replaceAll('们', '們').replaceAll('这', '這') } : { response: '{"selected":{}}' };
  } };
  /** 和 Workflow 一樣，做過的步驟直接給上次的結果。 */
  const memory = new Map<string, any>();
  const step: Step = { do: async (name, _options, run) => { if (!memory.has(name)) memory.set(name, JSON.parse(JSON.stringify(await run() ?? null))); return memory.get(name); } };
  return { started, calls, step, memory, restartContainer: () => { loaded = false; } };
}

/** 擁有者已經同意付費，等著轉錄。 */
const approve = (app: TestApp, ...ids: string[]) => { for (const trackId of ids) app.db.insert('transcript_index', { trackId, status: 'pending', createdAt: 1, updatedAt: 1 }); };

test('排程一次只轉錄一場，沒有同意付費的不會轉錄，失敗的不會自動重試', async () => {
  const app = await setup();
  app.track({ id: 'old', uploadDate: '2026-01-01' });
  app.track({ id: 'new', uploadDate: '2026-09-01' });
  app.track({ id: 'bad', uploadDate: '2026-10-01' });
  app.track({ id: 'silent', uploadDate: '2026-11-01' });
  app.db.insert('transcript_index', { trackId: 'bad', status: 'failed', error: '音檔壞了', createdAt: 1, updatedAt: 1 });
  approve(app, 'old', 'new');
  await migrate(app.env);
  assert.equal(await startNextTranscript(app.env), null);
  const { started } = fakeCloud(app);
  assert.deepEqual(await Promise.all([startNextTranscript(app.env), startNextTranscript(app.env)]), ['new', null]);
  assert.deepEqual(started.map(item => item.params), [{ trackId: 'new' }]);
  assert.match(started[0].id, /^[A-Za-z0-9_-]{1,100}$/);
  assert.equal(await startNextTranscript(app.env), null);
  assert.equal(app.db.rows("SELECT status FROM transcript_index WHERE trackId='bad'")[0].status, 'failed');
});

test('自動轉錄每天最多 50 場，額滿就留到明天', async () => {
  const app = await setup();
  app.track({ id: 'new' });
  approve(app, 'new');
  await migrate(app.env);
  const { started } = fakeCloud(app);
  app.db.insert('qa_daily', { identity: '__transcripts__', day: taiwanDay(), used: 50 });
  assert.equal(await startNextTranscript(app.env), null);
  assert.deepEqual([started.length, app.db.rows("SELECT status FROM transcript_index WHERE trackId='new'")[0].status], [0, 'pending']);
  app.db.sqlite.exec("UPDATE qa_daily SET used=49 WHERE identity='__transcripts__'");
  assert.equal(await startNextTranscript(app.env), 'new');
});

test('啟動不了會放回去等下次；卡住時，還沒開始的自動重排，做到一半的不會自動再付一次錢', async () => {
  const app = await setup();
  app.track({ id: 'new' });
  approve(app, 'new');
  await migrate(app.env);
  fakeCloud(app);
  app.env.TRANSCRIPT_WORKFLOW.create = async () => { throw new Error('busy'); };
  const row = () => app.db.rows("SELECT status,error FROM transcript_index WHERE trackId='new'")[0];
  await startNextTranscript(app.env);
  assert.equal(row().status, 'pending');
  const { started } = fakeCloud(app);
  await startNextTranscript(app.env);
  const stall = (status: string) => app.db.sqlite.exec(`UPDATE transcript_index SET status='${status}',updatedAt=${Date.now() - 2 * HOUR} WHERE trackId='new'`);
  stall('queued');
  assert.equal(await startNextTranscript(app.env), 'new');
  stall('processing');
  assert.equal(await startNextTranscript(app.env), null);
  assert.deepEqual([row().status, row().error, started.length], ['failed', '轉錄到一半中斷了，請按重試', 2]);
});

test('整場轉錄：切段、轉繁體、清理、三種檔案；做完自動接下一場', async () => {
  const app = await setup();
  app.track({ id: 'long', durationSeconds: 400 });
  app.track({ id: 'next', uploadDate: '2026-01-01' });
  await app.files.put('uploads/long.mp3', 'audio');
  approve(app, 'long', 'next');
  await migrate(app.env);
  const { step, calls, started, memory } = fakeCloud(app);
  await startNextTranscript(app.env);
  await transcribe(app.env, JSON.stringify({ trackId: 'long' }), step);
  const file = JSON.parse(await (await app.files.get('transcripts/long/transcript.json'))!.text());
  assert.deepEqual([file.version, file.language, file.durationSeconds, file.segments.length, file.segments[2].start, file.segments[2].id], [5, 'zh-Hant-TW', 400, 6, 180, 's000003']);
  assert.match(file.segments[0].text, /我們今天在這裡|我們今天在這里/);
  assert.equal(file.cleanedSegments[0].text.startsWith('呃'), false);
  assert.ok((await (await app.files.get('transcripts/long/transcript.vtt'))!.text()).startsWith('WEBVTT\n\n1\n00:00:00.000 -->'));
  const [index] = app.db.rows("SELECT * FROM transcript_index WHERE trackId='long'");
  assert.deepEqual([index.status, index.r2Key, index.chunkCount, index.segmentCount, index.error], ['ready', 'transcripts/long/transcript.json', 3, 6, null]);
  assert.deepEqual(started.map(item => item.params.trackId), ['long', 'next']);
  assert.equal(app.db.rows("SELECT bioStatus FROM ai_speaker_profiles")[0].bioStatus, 'pending');
  // 同一場又被啟動一次：沒搶到就什麼都不做
  const other = fakeCloud(app);
  await transcribe(app.env, { trackId: 'long' }, other.step);
  assert.equal(other.calls.length, 0);
  // 流程中途重開：做過的步驟不重做，也就不會重複付費
  const paid = calls.length;
  memory.delete('store-transcript-formats');
  await transcribe(app.env, { trackId: 'long' }, step);
  assert.equal(calls.length, paid);
});

test('轉錄失敗：記下原因、舊稿還在、接下一場；容器重開會重新載入錄音', async () => {
  const app = await setup();
  await app.files.put('uploads/talk.mp3', 'audio');
  await migrate(app.env);
  const broken = fakeCloud(app, { failAt: 'whisper' });
  const queue = () => app.db.sqlite.exec("UPDATE transcript_index SET status='queued' WHERE trackId='talk'");
  queue();
  await assert.rejects(transcribe(app.env, { trackId: 'talk' }, broken.step), /模型壞了/);
  const row = () => app.db.rows("SELECT status,error,r2Key FROM transcript_index WHERE trackId='talk'")[0];
  assert.deepEqual(row(), { status: 'failed', error: '模型壞了', r2Key: 'transcripts/talk/transcript.json' });
  queue();
  const healthy = fakeCloud(app);
  await healthy.step.do('prepare-audio-container', {}, async () => ({ ok: true }));
  await transcribe(app.env, { trackId: 'talk' }, healthy.step);
  assert.deepEqual([row().status, row().error], ['ready', null]);
});

test('重新轉錄要先同意費用，金額不能超過確認視窗上的；失敗的可以重試', async () => {
  const app = await setup();
  const queue = (body: any, as = 'owner') => app.call('POST', '/api/manage/transcripts/queue', { as, body });
  assert.equal((await queue({ trackIds: ['talk'], usd: 1 })).status, 402);
  assert.equal((await queue({ trackIds: ['talk'], usd: 1, pay: true }, 'auditor')).status, 403);
  assert.equal((await queue({ trackIds: ['talk'], usd: .001, pay: true })).status, 409);
  const { started } = fakeCloud(app);
  assert.deepEqual((await queue({ trackIds: ['talk'], usd: transcribeCostUsd(100), pay: true, language: 'nan' })).data, { queued: 1 });
  assert.equal(started[0].params.trackId, 'talk');
  assert.equal((await queue({ trackIds: ['talk'], usd: 1, pay: true })).status, 409);
  assert.deepEqual(app.db.rows('SELECT trackId,languageHint FROM transcript_language_hints'), [{ trackId: 'talk', languageHint: 'nan' }]);
  assert.equal((await app.call('GET', '/api/manage/transcripts', { as: 'owner' })).data.rows.find((r: any) => r.trackId === 'talk').status, 'queued');
  app.db.sqlite.exec("UPDATE transcript_index SET status='failed',error='x' WHERE trackId='gold'");
  assert.equal((await queue({ trackIds: ['gold'], usd: 1, pay: true })).status, 200);
});
