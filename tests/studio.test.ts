import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyTrash } from '../app/server/studio/files';
import { DAY } from '../app/shared/time';
import { audienceText, EMPTY_TRACK, PART_BYTES, sniffAudio, speechDate, type TrackInput } from '../app/shared/studio';
import { transcribeCostUsd } from '../app/shared/transcripts';
import { guessFromName, readTags } from '../app/web/features/studio/tags';
import { testApp, type TestApp } from './support/app';

const setup = async () => {
  const app = await testApp();
  await app.member({ id: 'owner', role: '超級管理員', rank: '鑽石級以上' });
  await app.member({ id: 'ann', rank: '銀章', canUpload: true, batteries: 1 });
  await app.member({ id: 'ben', rank: '白金', canUpload: true, batteries: 0 });
  await app.member({ id: 'mia', rank: '3%' });
  await app.member({ id: 'auditor', role: '獎銜審核員', rank: '白金' });
  for (const [i, name] of ['事業', '營養', '美容', '心態'].entries()) app.db.insert('categories', { name, createdAt: i });
  app.track({ id: 'of-owner' });
  app.track({ id: 'of-ann', uploaderId: 'ann', uploaderEmail: 'ann@example.com', keywords: '["舊字"]', keywordMeta: '{"舊字":{"creatorId":"mia"}}' });
  return app;
};
const mp3 = (size: number) => { const bytes = new Uint8Array(size).fill(7); bytes.set([0x49, 0x44, 0x33, 4]); return bytes; };
const head = (bytes: Uint8Array) => Buffer.from(bytes.slice(0, 64)).toString('base64');
const input = (change: Partial<TrackInput> = {}): TrackInput => ({ ...EMPTY_TRACK, title: '夢想的起點', speakers: ['陳維德', '呂素如'], speakerRank: 'GAR皇冠大使', categories: ['事業'], keywords: ['夢想'], ...change });

async function upload(app: TestApp, as: string, bytes = mp3(5000), fileName = '錄音.mp3') {
  const started = await app.call('POST', '/api/uploads', { as, body: { fileName, size: bytes.length, head: head(bytes), title: '夢想/的起點', speakers: ['陳維德'], speakerRank: '翡翠' } });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  for (let part = 1; part <= started.data.parts; part += 1) {
    assert.equal((await app.call('PUT', `/api/uploads/${started.data.id}/${part}`, { as, body: bytes.slice((part - 1) * PART_BYTES, part * PART_BYTES) })).status, 200);
  }
  assert.equal((await app.call('POST', `/api/uploads/${started.data.id}/complete`, { as })).status, 200);
  return { uploadId: started.data.id as string, duration: 1830.4 };
}
const create = async (app: TestApp, as: string, change: Partial<TrackInput> = {}, operationId = crypto.randomUUID()) =>
  app.call('POST', '/api/studio/tracks', { as, body: { operationId, input: input(change), audio: await upload(app, as) } });
const row = (app: TestApp, id: string) => app.db.rows('SELECT * FROM tracks WHERE id=?', id)[0];

test('一般會員與審核員不能進音檔管理；貢獻者只看到、只能改自己的錄音', async () => {
  const app = await setup();
  for (const as of ['mia', 'auditor']) assert.equal((await app.call('GET', '/api/studio/tracks', { as })).status, 403, as);
  const seen = async (as: string) => (await app.call('GET', '/api/studio/tracks', { as })).data.tracks.map((t: any) => t.id).sort();
  assert.deepEqual([await seen('ann'), await seen('ben'), await seen('owner')], [['of-ann'], [], ['of-ann', 'of-owner']]);

  const body = { input: input() };
  assert.equal((await app.call('GET', '/api/studio/tracks/of-owner', { as: 'ann' })).status, 404);
  assert.equal((await app.call('PUT', '/api/studio/tracks/of-owner', { as: 'ann', body })).status, 404);
  assert.equal((await app.call('DELETE', '/api/studio/tracks/of-owner', { as: 'ann', body: { confirm: '刪除' } })).status, 404);
  assert.equal((await app.call('PUT', '/api/studio/tracks', { as: 'ann', body: { ids: ['of-ann', 'of-owner'], change: { unlockCost: 5 } } })).status, 404);
  assert.deepEqual(app.db.rows('SELECT DISTINCT title=id AS same,stickerUnlockCost AS cost FROM tracks'), [{ same: 1, cost: 0 }]);
  assert.equal((await app.call('PUT', '/api/studio/tracks/of-ann', { as: 'ann', body })).status, 200);
  assert.equal((await app.call('PUT', '/api/studio/tracks/of-ann', { as: 'owner', body })).status, 200);
});

test('大檔案分段上傳：可以續傳、少一段不能完成、檔名流水號不重複', async () => {
  const app = await setup();
  app.track({ id: 'last', audioUrl: '/api/r2/file/uploads%2FES00112-%E8%AC%9B%E5%B8%AB-x.mp3' });
  const bytes = mp3(PART_BYTES + 1000);
  const body = { fileName: 'a.mp3', size: bytes.length, head: head(bytes), title: '夢想', speakers: ['陳維德'], speakerRank: '翡翠' };
  const [first, second] = await Promise.all([app.call('POST', '/api/uploads', { as: 'ann', body }), app.call('POST', '/api/uploads', { as: 'ben', body })]);
  const keys = app.db.rows('SELECT fileKey FROM audio_uploads ORDER BY fileKey').map(item => item.fileKey);
  assert.deepEqual(keys, ['uploads/ES00113-陳維德翡翠-夢想.mp3', 'uploads/ES00114-陳維德翡翠-夢想.mp3']);
  const { id, parts } = first.data;
  assert.equal(parts, 2);

  assert.equal((await app.call('PUT', `/api/uploads/${id}/2`, { as: 'ann', body: bytes.slice(PART_BYTES) })).status, 200);
  assert.equal((await app.call('PUT', `/api/uploads/${id}/1`, { as: 'ann', body: bytes.slice(0, 500) })).data.code, 'PART_INCOMPLETE');
  assert.equal((await app.call('PUT', `/api/uploads/${id}/3`, { as: 'ann', body: bytes.slice(0, 500) })).status, 400);
  assert.equal((await app.call('POST', `/api/uploads/${id}/complete`, { as: 'ann' })).data.code, 'PARTS_MISSING');
  assert.deepEqual((await app.call('GET', `/api/uploads/${id}`, { as: 'ann' })).data, { done: false, parts: [2] });
  assert.equal((await app.call('GET', `/api/uploads/${id}`, { as: 'ben' })).status, 404);
  assert.equal((await app.call('PUT', `/api/uploads/${id}/1`, { as: 'ann', body: bytes.slice(0, PART_BYTES) })).status, 200);
  for (let i = 0; i < 2; i += 1) assert.equal((await app.call('POST', `/api/uploads/${id}/complete`, { as: 'ann' })).status, 200);
  const { fileKey } = app.db.rows('SELECT fileKey FROM audio_uploads WHERE id=?', id)[0]; // 兩人同時開始，誰先拿到號碼不一定
  assert.ok(Buffer.from(app.files.files.get(fileKey)!.bytes).equals(Buffer.from(bytes)));

  assert.equal((await app.call('DELETE', `/api/uploads/${second.data.id}`, { as: 'ben' })).status, 200);
  assert.equal(app.files.multiparts.size, 0);
});

test('上傳只收真的錄音：副檔名、檔頭、大小、內容前後不一都會擋', async () => {
  const app = await setup();
  const good = mp3(5000);
  const png = new Uint8Array(5000); png.set([0x89, 0x50, 0x4e, 0x47]);
  const start = (change: object) => app.call('POST', '/api/uploads', { as: 'ann', body: { fileName: 'a.mp3', size: 5000, head: head(good), title: '', speakers: [], speakerRank: '無', ...change } });
  assert.equal((await start({ fileName: 'a.exe' })).status, 415);
  assert.equal((await start({ head: head(png) })).status, 415);
  assert.equal((await start({ size: 501 * 1024 * 1024 })).status, 413);
  assert.equal((await start({ size: 0 })).status, 400);
  assert.equal((await app.call('POST', '/api/uploads', { as: 'mia', body: {} })).status, 403);
  const { data } = await start({});
  assert.equal((await app.call('PUT', `/api/uploads/${data.id}/1`, { as: 'ann', body: png })).status, 415);
  assert.equal((await app.call('POST', '/api/studio/tracks', { as: 'ann', body: { operationId: crypto.randomUUID(), input: input(), audio: { uploadId: data.id, duration: 1 } } })).data.code, 'UPLOAD_NOT_READY');

  const bytes = (text: string) => Uint8Array.from(text, char => char.charCodeAt(0));
  assert.deepEqual(['\0\0\0 ftypM4A ', 'RIFF0000WAVE', 'OggS\0OpusHead', 'OggS\0vorbis', '\x1aE\xdf\xa3', '\xff\xf1', '\xff\xfb', '<html>', '\0\0\0 ftypheic'].map(text => sniffAudio(bytes(text))),
    ['m4a', 'wav', 'opus', 'ogg', 'webm', 'aac', 'mp3', null, null]);
});

test('重複送出只建立一筆，欄位寫成舊版也讀得懂的格式', async () => {
  const app = await setup();
  const audio = await upload(app, 'ann');
  const body = { operationId: crypto.randomUUID(), audio, input: input({ speakers: ['陳維德＆呂素如', ' 陳維德 '], speechDate: '2024-11', categories: ['營養', '不存在'], isHidden: true, guestVisible: true, hiddenShare: true, videos: [{ name: '影片', url: 'youtu.be/abc' }] }) };
  const results = await Promise.all([1, 2, 3].map(() => app.call('POST', '/api/studio/tracks', { as: 'ann', body })));
  assert.deepEqual(results.map(({ status, data }) => [status, data.id]), Array(3).fill([200, `t-${body.operationId}`]));
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM tracks WHERE id LIKE 't-%'")[0].n, 1);

  const saved = row(app, results[0].data.id);
  assert.deepEqual([saved.speaker, saved.speakerRank, saved.categories, saved.speechDate, saved.durationSeconds, saved.duration, saved.uploaderId, saved.uploaderEmail, saved.guestVisible, saved.authorizedOnlyVisible, saved.hiddenShareAllowed],
    ['陳維德&呂素如', 'GAR皇冠大使', '["營養"]', '2024/11', 1830, '約 31 分鐘', 'ann', 'ann@example.com', 0, 1, 1]);
  assert.match(saved.audioUrl, /^\/api\/r2\/file\/uploads%2FES\d{5}-/);
  assert.equal(saved.externalVideos, '[{"name":"影片","url":"https://youtu.be/abc"}]');
  assert.deepEqual(app.db.rows('SELECT speakerName,position FROM track_speakers WHERE trackId=? ORDER BY position', saved.id), [{ speakerName: '陳維德', position: 0 }, { speakerName: '呂素如', position: 1 }]);
  assert.deepEqual(app.db.rows('SELECT authorizedOnlyVisible AS a,hiddenShareAllowed AS b FROM track_visibility_settings WHERE trackId=?', saved.id), [{ a: 1, b: 1 }]);
  const edit = (await app.call('GET', `/api/studio/tracks/${saved.id}`, { as: 'ann' })).data;
  assert.deepEqual([edit.input.speechDate, edit.input.speakers, edit.input.speakerRank, edit.input.isHidden], ['2024-11', ['陳維德', '呂素如'], 'GAR皇冠大使', true]);
  // 別人不能拿同一個代碼或同一個檔案來用
  assert.equal((await app.call('POST', '/api/studio/tracks', { as: 'ben', body })).status, 404);
  assert.equal((await app.call('POST', '/api/studio/tracks', { as: 'ann', body: { ...body, operationId: crypto.randomUUID() } })).data.code, 'UPLOAD_NOT_READY');
});

test('填錯的欄位會說明原因', async () => {
  const app = await setup();
  const save = (change: Partial<TrackInput>) => app.call('PUT', '/api/studio/tracks/of-ann', { as: 'ann', body: { input: input(change) } });
  for (const [change, message] of [
    [{ title: '  ' }, /標題/], [{ speakers: [] }, /講師/], [{ speakers: ['a', 'b', 'c', 'd', 'e', 'f'] }, /最多 5 位/], [{ categories: ['事業', '營養', '美容', '心態'] }, /最多 3 個/],
    [{ speakerRank: 'GAR銀章' }, /獎銜/], [{ requiredRank: '隨便' }, /權限/], [{ unlockCost: 51 }, /最多 50/], [{ unlockCost: 1.5 }, /整數/], [{ commentReward: 21 }, /最多 20/],
    [{ keywords: Array.from({ length: 21 }, (_, i) => `字${i}`) }, /20 個關鍵字/], [{ videos: [{ name: '', url: 'javascript:alert(1)' }] }, /網址不正確/], [{ cover: '/media/cover/nope.jpg' }, /封面/],
    [{ cover: '/media/cover/..%2Fuploads%2Fof-ann.mp3' }, /封面/]
  ] as [Partial<TrackInput>, RegExp][]) {
    const { status, data } = await save(change);
    assert.ok(status >= 400 && status < 500, JSON.stringify(change));
    assert.match(data.error, message);
  }
  assert.equal(row(app, 'of-ann').title, 'of-ann');
  assert.deepEqual(['2016/11/27', '2015/12/6', '2011', '2024-13-01', '2026/2/30', 'x'].map(speechDate), ['2016-11-27', '2015-12-06', '2011', '2024', '2026-02', '']);
});

test('私密錄音第一次才扣電池，重送、取消再設定都不重複扣；電池不夠不會建立', async () => {
  const app = await setup();
  const spent = (id: string) => app.central.rows("SELECT COUNT(*) AS n,COALESCE(SUM(deltaUnits),0) AS units FROM battery_transactions WHERE type='vip_upload_cost' AND userId=?", id)[0];
  const operationId = crypto.randomUUID();
  const audio = await upload(app, 'ann');
  const send = () => app.call('POST', '/api/studio/tracks', { as: 'ann', body: { operationId, input: input({ isVip: true }), audio } });
  const { data: { id } } = await send();
  await send();
  assert.deepEqual(spent('ann'), { n: 1, units: -1 });

  app.db.sqlite.exec(`UPDATE tracks SET shareSlug='x-S001',vipExpiresAt=123456 WHERE id='${id}'`);
  app.db.insert('vip_share_access', { trackId: id, password: '1234', updatedAt: 1 });
  const save = (change: Partial<TrackInput>) => app.call('PUT', `/api/studio/tracks/${id}`, { as: 'ann', body: { input: input(change) } });
  await save({ isVip: true });
  assert.deepEqual([row(app, id).vipExpiresAt, row(app, id).shareSlug], [123456, 'x-S001'], '只改文字不影響發出去的連結');
  await save({ isVip: false });
  assert.deepEqual([row(app, id).shareSlug, app.db.rows('SELECT * FROM vip_share_access').length], [null, 0], '公開後舊的私密連結失效');
  await save({ isVip: true });
  assert.deepEqual([spent('ann').n, row(app, id).vipExpiresAt], [1, null]);

  assert.equal((await create(app, 'ben', { isVip: true })).status, 402);
  assert.deepEqual([spent('ben').n, app.db.rows("SELECT COUNT(*) AS n FROM tracks WHERE uploaderId='ben'")[0].n], [0, 0]);
  for (let i = 0; i < 9; i += 1) app.track({ id: `v${i}`, uploaderId: 'ann', isPrivateVip: 1 });
  assert.equal((await create(app, 'ann', { isVip: true })).data.code, 'VIP_LIMIT');
});

test('換錄音檔：舊檔過期才刪、還有人用就不刪、逐字稿重做；沒存檔的上傳也會清掉', async () => {
  const app = await setup();
  const old = 'uploads/of-ann.mp3';
  await app.files.put(old, 'old');
  await app.files.put('cover/陳維德.jpg', 'c');
  app.db.insert('transcript_index', { trackId: 'of-ann', status: 'ready', r2Key: 'transcripts/old.json', createdAt: 1, updatedAt: 1 });
  const audio = await upload(app, 'ann');
  const unused = await upload(app, 'ann');
  assert.equal((await app.call('GET', '/api/studio/tracks/of-ann', { as: 'ann' })).data.redoTranscript, true);
  const save = (as: string, change: object = {}) => app.call('PUT', '/api/studio/tracks/of-ann', { as, body: { input: input(), audio, ...change } });
  assert.equal((await save('ann')).status, 200);
  assert.deepEqual(app.db.rows("SELECT status,r2Key FROM transcript_index WHERE trackId='of-ann'"), [{ status: 'waiting', r2Key: null }], '貢獻者換檔不會自動花錢重做逐字稿');
  const keyOf = (id: string) => app.db.rows('SELECT fileKey FROM audio_uploads WHERE id=?', id)[0].fileKey;

  await emptyTrash(app.env);
  assert.ok(app.files.files.has(old));
  app.track({ id: 'twin', audioUrl: '/api/r2/file/uploads%2Fof-ann.mp3' });
  await emptyTrash(app.env, Date.now() + 8 * DAY);
  assert.ok(app.files.files.has(old), '別的錄音還在用');
  assert.ok(app.files.files.has(keyOf(audio.uploadId)));
  assert.ok(!app.files.files.has(keyOf(unused.uploadId)), '沒存成錄音的檔案');

  app.db.insert('file_trash', { fileKey: 'cover/陳維德.jpg', deleteAfter: 0 });
  app.db.insert('file_trash', { fileKey: 'uploads/../cover/x.mp3', deleteAfter: 0 });
  await emptyTrash(app.env);
  assert.ok(app.files.files.has('cover/陳維德.jpg'), '只刪 uploads/ 的錄音');
});

test('超級管理員換錄音檔：重做逐字稿要付費，看過金額並同意才會執行', async () => {
  const app = await setup();
  app.db.insert('transcript_index', { trackId: 'of-owner', status: 'ready', r2Key: 'transcripts/old.json', createdAt: 1, updatedAt: 1 });
  const audio = await upload(app, 'owner');
  const save = (change: object) => app.call('PUT', '/api/studio/tracks/of-owner', { as: 'owner', body: { input: input(), audio, ...change } });
  const refused = await save({});
  assert.equal(refused.status, 402);
  const usd = transcribeCostUsd(audio.duration);
  assert.equal((await save({ pay: true, usd: usd - .01 })).data.code, 'PRICE_CHANGED', '不能超過視窗上同意的金額');
  assert.equal(row(app, 'of-owner').title, 'of-owner');
  assert.equal((await save({ pay: true, usd })).status, 200);
  const transcript = () => app.db.rows("SELECT status,r2Key FROM transcript_index WHERE trackId='of-owner'");
  assert.deepEqual(transcript(), [{ status: 'pending', r2Key: null }]);

  app.db.sqlite.exec("UPDATE transcript_index SET status='ready'");
  const unknown = { ...await upload(app, 'owner'), duration: 0 };
  assert.equal((await save({ audio: unknown })).status, 200);
  assert.equal(transcript()[0].status, 'waiting', '讀不到長度就算不出金額，不自動付費');
});

test('新錄音要超級管理員同意付費才會轉錄逐字稿；別人上傳的會通知他決定', async () => {
  const app = await setup();
  const status = (id: string) => app.db.rows('SELECT status FROM transcript_index WHERE trackId=?', id)[0].status;
  const usd = transcribeCostUsd(1830.4);
  const publish = async (as: string, payment: object = {}) => app.call('POST', '/api/studio/tracks', { as, body: { operationId: crypto.randomUUID(), input: input(), audio: await upload(app, as), ...payment } });
  assert.equal((await publish('owner', { pay: true, usd: usd - .01 })).data.code, 'PRICE_CHANGED');
  assert.equal(status((await publish('owner', { pay: true, usd })).data.id), 'pending');
  assert.equal(status((await publish('owner')).data.id), 'waiting');
  assert.deepEqual(app.db.rows("SELECT detail FROM admin_logs WHERE action='付費轉錄逐字稿'"), [{ detail: `同意最高 US$${usd.toFixed(2)}` }], '同意過的金額查得到');
  const { id } = (await publish('ann', { pay: true, usd: 999 })).data;
  assert.equal(status(id), 'waiting', '貢獻者不能替擁有者同意付費');
  assert.deepEqual(app.db.rows("SELECT userId,link FROM member_notifications WHERE type='transcript_waiting'"), [{ userId: 'owner', link: '/manage/transcripts' }]);
  assert.equal((await app.call('GET', '/api/manage/overview', { as: 'owner' })).data.transcripts.waiting, 2);
});

test('刪除錄音要輸入確認，而且每一張表都清乾淨', async () => {
  const app = await setup();
  const id = 'of-ann';
  await app.call('GET', '/api/session', { as: 'mia' });
  app.db.insert('comments', { id: 'c1', trackId: id, authorName: 'mia', content: '好', createdAt: 1 });
  app.db.insert('comment_likes', { commentId: 'c1', actor: 'ben', createdAt: 1 });
  app.db.insert('track_likes', { trackId: id, actor: 'mia', createdAt: 1 });
  app.db.insert('track_ratings', { trackId: id, actor: 'mia', score: 5, createdAt: 1 });
  app.db.insert('track_favorites', { trackId: id, userId: 'mia', createdAt: 1 });
  app.db.insert('listens', { trackId: id, listener: 'mia', firstAt: 1, lastAt: 1 });
  app.db.insert('sticker_unlocks', { userId: 'mia', trackId: id, costUnits: 10, createdAt: 1 });
  app.db.insert('transcript_index', { trackId: id, status: 'ready', createdAt: 1, updatedAt: 1 });
  app.db.insert('vip_share_access', { trackId: id, password: '1234', updatedAt: 1 });
  app.db.insert('member_notifications', { id: 'n1', userId: 'mia', type: 'x', title: 't', message: 'm', createdAt: 1, link: `/track/${id}#comments` });
  app.db.insert('track_likes', { trackId: 'of-owner', actor: 'mia', createdAt: 1 });

  assert.equal((await app.call('DELETE', `/api/studio/tracks/${id}`, { as: 'ann', body: { confirm: '好' } })).status, 400);
  assert.equal((await app.call('DELETE', `/api/studio/tracks/${id}`, { as: 'ann', body: { confirm: '刪除' } })).status, 200);
  const tables = app.db.rows("SELECT name FROM sqlite_master WHERE type='table'").map(table => table.name);
  for (const table of tables) for (const column of app.db.rows(`SELECT name FROM pragma_table_info('${table}')`).map(item => item.name)) {
    const left = app.db.rows(`SELECT COUNT(*) AS n FROM "${table}" WHERE "${column}"='${id}' OR "${column}"='c1'`)[0].n;
    assert.equal(left, 0, `${table}.${column}`);
  }
  assert.equal(app.db.rows("SELECT link FROM member_notifications WHERE id='n1'")[0].link, null);
  assert.equal(app.db.rows("SELECT COUNT(*) AS n FROM track_likes WHERE trackId='of-owner'")[0].n, 1);
  assert.deepEqual(app.db.rows('SELECT actorId,action FROM admin_logs'), [{ actorId: 'ann', action: '刪除錄音' }]);
});

test('批次修改同步顯示設定；關鍵字的加入者保留', async () => {
  const app = await setup();
  const batch = (change: object, ids = ['of-ann', 'of-owner']) => app.call('PUT', '/api/studio/tracks', { as: 'owner', body: { ids, change } });
  assert.equal((await batch({})).status, 400);
  assert.equal((await batch({ guestVisible: true, categories: ['營養', '不存在'], requiredRank: '白金', unlockCost: 3 })).data.changed, 2);
  assert.equal((await batch({ isHidden: true, hiddenShare: true })).status, 200);
  assert.deepEqual(app.db.rows('SELECT DISTINCT categories,requiredRank,stickerUnlockCost AS cost,guestVisible AS guest,authorizedOnlyVisible AS hidden FROM tracks'), [{ categories: '["營養"]', requiredRank: '白金', cost: 3, guest: 0, hidden: 1 }]);
  assert.equal(app.db.rows('SELECT COUNT(*) AS n FROM track_visibility_settings WHERE authorizedOnlyVisible=1 AND hiddenShareAllowed=1')[0].n, 2);
  await batch({ isHidden: false });
  assert.equal(app.db.rows('SELECT SUM(hiddenShareAllowed) AS n FROM tracks')[0].n, 0);
  assert.equal(app.db.rows("SELECT detail FROM admin_logs ORDER BY createdAt,rowid")[1].detail, '隱藏：是，隱藏但可分享：是', '操作紀錄寫成看得懂的文字');

  await app.call('PUT', '/api/studio/tracks/of-ann', { as: 'ann', body: { input: input({ keywords: ['舊字', '#新字'] }) } });
  const meta = JSON.parse(row(app, 'of-ann').keywordMeta);
  assert.deepEqual([meta['舊字'].creatorId, meta['新字'].creatorId], ['mia', 'ann']);
});

test('封面：只收圖片、同名自動加號、縮圖一起存、沒換封面就保留原值', async () => {
  const app = await setup();
  await app.call('GET', '/api/session');
  const jpg = new Uint8Array(100); jpg.set([0xff, 0xd8, 0xff]);
  const send = (image: Uint8Array, as = 'ann') => {
    const form = new FormData();
    form.set('name', '陳 維/德'); form.set('image', new Blob([image as any])); form.set('thumb', new Blob([jpg as any]));
    return app.call('POST', '/api/covers', { as, body: form });
  };
  assert.equal((await send(jpg, 'mia')).status, 403);
  assert.equal((await send(new Uint8Array(50))).status, 415);
  const first = (await send(jpg)).data;
  assert.equal((await send(jpg)).data.cover, `/media/cover/${encodeURIComponent('陳-維德2.jpg')}`);
  assert.ok(app.files.files.has('thumb/陳-維德.jpg.webp'));
  assert.deepEqual((await app.call('GET', '/api/covers', { as: 'ann' })).data.covers.map((item: any) => item.name), ['陳 維德', '陳 維德']);

  await app.call('PUT', '/api/studio/tracks/of-ann', { as: 'ann', body: { input: input({ cover: first.cover }) } });
  assert.equal(row(app, 'of-ann').speakerAvatar, `/api/r2/file/${encodeURIComponent('cover/陳-維德.jpg')}`);
  app.db.sqlite.exec("UPDATE tracks SET speakerAvatar='https://img.example/a.jpg' WHERE id='of-ann'");
  assert.equal((await app.call('PUT', '/api/studio/tracks/of-ann', { as: 'ann', body: { input: input({ cover: 'https://img.example/a.jpg' }) } })).status, 200);
  assert.equal((await app.call('PUT', '/api/studio/tracks/of-ann', { as: 'ann', body: { input: input({ cover: 'https://img.example/b.jpg' }) } })).status, 404);
});

test('誰聽得到的提示和實際人數一致', async () => {
  const app = await setup();
  const { audience, vipLeft } = (await app.call('GET', '/api/studio/options', { as: 'ann' })).data;
  assert.equal(vipLeft, 10);
  const say = (change: Partial<TrackInput>) => audienceText({ ...EMPTY_TRACK, ...change }, audience);
  assert.match(say({}), /所有人都聽得到/);
  assert.match(say({ requiredRank: '銀章' }), /銀章以上的 4 位/);
  assert.match(say({ requiredRank: '白金', unlockCost: 5 }), /3 位會員聽得到，第一次聽要用 5 顆電池/);
  assert.match(say({ isVip: true }), /專屬分享連結/);
});

test('選檔後自動填表：讀 mp3 與 m4a 的標籤，沒有標籤就從檔名猜', async () => {
  const bytes = (...parts: (string | number[] | Uint8Array)[]) => new Uint8Array(Buffer.concat(parts.map(part => typeof part === 'string' ? Buffer.from(part) : Buffer.from(part))));
  const id3 = (id: string, body: Uint8Array) => bytes(id, [0, 0, 0, body.length], [0, 0], body);
  const frames = bytes(id3('TIT2', bytes([3], '夢想的力量')), id3('TPE1', bytes([1, 0xff, 0xfe], Buffer.from('陳維德', 'utf16le'))), id3('TALB', bytes([0], [0xa4, 0xa4, 0xa4, 0xe5])), id3('APIC', bytes([0], 'image/png', [0, 3, 0], [0x89, 0x50, 1, 2])));
  const mp3 = await readTags(new Blob([bytes('ID3', [4, 0, 0], [0, 0, frames.length >> 7, frames.length & 127], frames, [0xff, 0xfb, 0x90, 0])]));
  assert.deepEqual([mp3.title, mp3.artist, mp3.album, mp3.cover?.type, mp3.cover?.size], ['夢想的力量', '陳維德', '中文', 'image/png', 4], '舊軟體寫的 Big5 也讀得懂');

  const atom = (type: string, ...body: (string | number[] | Uint8Array)[]) => { const content = bytes(...body); return bytes([0, 0, 0, content.length + 8], Buffer.from(type, 'latin1'), content); };
  const value = (type: string, text: string) => atom(type, atom('data', [0, 0, 0, 1, 0, 0, 0, 0], text));
  const moov = atom('moov', atom('udta', atom('meta', [0, 0, 0, 0], atom('ilst', value('\u00a9nam', '目標'), value('\u00a9ART', '胡志鋼')))));
  const m4a = await readTags(new Blob([atom('ftyp', 'M4A ', [0, 0, 0, 0]), atom('mdat', new Uint8Array(40)), moov] as BlobPart[]));
  assert.deepEqual([m4a.title, m4a.artist], ['目標', '胡志鋼'], '標籤寫在檔案最後面也找得到');
  assert.deepEqual(await readTags(new Blob(['不是錄音'])), {});

  assert.deepEqual(guessFromName('ES00012-陳維德皇冠大使-成功之路.mp3', ['陳維德']), { speaker: '陳維德', title: '成功之路' });
  assert.deepEqual(guessFromName('王小明_第一步.m4a', []), { speaker: '王小明', title: '第一步' });
  assert.deepEqual(guessFromName('20240101_120000.m4a', []), { speaker: '', title: '' }, '錄音程式的流水號不能當標題');
});
