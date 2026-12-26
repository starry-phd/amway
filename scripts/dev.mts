/**
 * 本機預覽：整個新網站跑在記憶體裡，不碰正式資料。
 *   npx vite build && npx tsx scripts/dev.mts
 * 右側網址加 ?as=owner｜auditor｜platinum｜silver｜newbie 切換身分，?as=guest 登出。
 * 有 DEV_TRACKS（公開清單的 JSON 檔）就用真的錄音標題，沒有就用內建的假資料。
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { token, testApp } from '../tests/support/app';
import { loadPilots } from '../app/server/ai/stories';
import { migrate } from '../app/server/db/migrate';
import worker from '../app/server/index';
import { cleanName } from '../app/shared/studio';

const PORT = Number(process.env.PORT || 4173);
const DIST = resolve(process.env.DIST || 'dist');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.txt': 'text/plain' };

const app = await testApp();
app.env.STARRY_ID_GOOGLE_CLIENT_ID = 'local-preview';
for (const [key, value] of Object.entries(process.env)) if (/^(LINE_CHANNEL|APPLE)_/.test(key)) app.env[key] = value;
app.env.ASSETS = { fetch: async (request: Request) => {
  const path = decodeURIComponent(new URL(request.url).pathname);
  let file = join(DIST, path);
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  return new Response(new Uint8Array(readFileSync(file)), { headers: { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' } });
} };

const MEMBERS = [
  { id: 'owner', name: '杜杜龍', rank: '鑽石級以上', role: '超級管理員', canUpload: true, batteries: 500 },
  { id: 'auditor', name: '林審核', rank: '翡翠', role: '獎銜審核員', canUpload: true, batteries: 120 },
  { id: 'platinum', name: '陳白金', rank: '白金', batteries: 88 },
  { id: 'silver', name: '王小銀', rank: '銀章', batteries: 12.5 },
  { id: 'newbie', name: '新朋友', rank: '銀章', approved: false },
  ...Array.from({ length: 26 }, (_, i) => ({ id: `m${i}`, name: `夥伴${String.fromCharCode(65 + i)}`, rank: ['3%', '9%', '15%', '21%', '銀章', '金章'][i % 6], batteries: 6 + i * 3 }))
];
for (const member of MEMBERS) await app.member(member);

const list: any[] = process.env.DEV_TRACKS ? JSON.parse(readFileSync(process.env.DEV_TRACKS, 'utf8')) : Array.from({ length: 24 }, (_, i) => ({
  id: `t-${1791000000000 + i * 86400000}`, title: ['成功之路', '快速換聘的關鍵', '從零開始', '堅持的力量', '時間管理', '團隊合作'][i % 6], speaker: ['胡志鋼', '廖季姍', '鄭連平', '王凱'][i % 4],
  speakers: [['胡志鋼'], ['廖季姍'], ['鄭連平', '林美'], ['王凱']][i % 4], speakerRank: ['鑽石', '皇冠大使', '翡翠', '白金'][i % 4], categories: [['事業', '心態思維', '營養'][i % 3]],
  keywords: ['夢想', '堅持'], durationSeconds: 900 + i * 137, requiredRank: ['無', '無', '銀章', '白金'][i % 4], stickerUnlockCost: i % 5 === 1 ? 5 : 0, series: '安麗表揚大會', uploadDate: '2026-10-02', description: '這是一場示範錄音。'
}));
for (const t of list) {
  app.track({ id: t.id, title: t.title, speaker: t.speaker, speakerRank: t.speakerRank, speakerAvatar: t.speakerAvatar || '', categories: JSON.stringify(t.categories || []), keywords: JSON.stringify(t.keywords || []),
    keywordMeta: '{}', durationSeconds: t.durationSeconds || 600, requiredRank: t.requiredRank || '無', stickerUnlockCost: t.stickerUnlockCost || 0, commentStickerReward: t.commentStickerReward || 2, series: t.series || '', seriesOrder: t.seriesOrder || '',
    speechDate: t.speechDate || '', uploadDate: t.uploadDate || '', description: t.description || '', isPrivateVip: t.isPrivateVip ? 1 : 0, playCount: t.playCount || 0, shareSlug: t.shareSlug || null, uploaderId: 'owner',
    likedBy: JSON.stringify(MEMBERS.filter((_, i) => (i * 7 + t.title.length) % 5 === 0).map(m => m.id)), ratings: JSON.stringify(Object.fromEntries(MEMBERS.filter((_, i) => (i * 3 + t.title.length) % 9 === 0).map((m, i) => [m.id, 3 + i % 3]))) });
  (t.speakers?.length ? t.speakers : [t.speaker]).forEach((name: string, position: number) => app.db.insert('track_speakers', { trackId: t.id, speakerName: name, position }));
}
const day = 86400_000;
const words = ['聽完好有感動，謝謝分享！', '「堅持」這兩個字我記下來了，明天開始每天打三通電話。', '第二次聽還是有新的收穫。', '這段故事讓我想到自己剛開始的時候。\n謝謝講師願意分享低潮的那幾年，真的很不容易。', '推薦給夥伴了！'];
list.slice(0, 30).forEach((t, i) => { for (let n = 0; n <= i % 4; n += 1) {
  const who = MEMBERS[(i * 5 + n * 3) % MEMBERS.length];
  app.db.insert('comments', { id: `c-${i}-${n}`, trackId: t.id, authorName: who.name, authorEmail: `${who.id}@example.com`, content: words[(i + n) % words.length], createdAt: Date.now() - (i * 3 + n) * day / 2, likedBy: n ? '["silver"]' : '[]', replyToId: n === 2 ? `c-${i}-0` : null });
} });
list.slice(0, 40).forEach((t, i) => { const who = MEMBERS[i % 6]; const done = i % 3 === 0;
  app.db.insert('playback_memories', { key: `k${i}`, trackId: t.id, userIdentifier: who.id, memberId: who.id, currentTime: done ? 580 : 40 + i * 9, duration: t.durationSeconds || 600, progressPercent: done ? 100 : 5 + i * 2, lastPlayedAt: Date.now() - i * day, completed: Number(done), firstListenDate: '2026/10/05', finishDate: done ? '2026/10/08' : null }); });
for (const [i, name] of ['事業', '心態思維', '營養', '安麗產品', '影集', '未分類'].entries()) app.db.insert('categories', { name, createdAt: i });
await worker.fetch(new Request('http://localhost/api/session'), app.env, { waitUntil() {}, passThroughOnException() {} } as any);

// 逐字稿、問答、講師介紹、多人故事的假資料；AI 一律回同一段話，不會真的付費
{
  const now = Date.now();
  const talk = ['各位夥伴大家好，今天很高興可以站在這裡跟大家分享我這三年來的心路歷程。', '我記得剛開始的時候，身邊沒有一個人看好我。', '那時候我每天下班之後，還是堅持打三通電話，再累也不放棄。', '列名單的時候不要先替別人決定，先寫下一百個名字再說。', '名單分成三類，熟的朋友先聯絡，不熟的先關心，還不認識的就多參加聚會。', '有一次我媽媽問我，你這樣做到底值不值得？我說，媽，再給我一年的時間。', '結果那一年的年底，我帶著她一起去海外旅遊。', '所以我想跟大家說，堅持不是做大事，而是把小事每天做好。', '跟進要在四十八小時內完成，先關心對方，再談產品。', '最後我要謝謝我的上手，在我最低潮的時候陪我走過來。'];
  for (const [i, t] of list.entries()) {
    if (i % 9 === 7) { app.db.insert('transcript_index', { trackId: t.id, status: 'failed', error: '轉錄到一半中斷了，請按重試', createdAt: 1, updatedAt: now - i * 3600_000 }); continue; }
    if (i === 5) { app.db.insert('transcript_index', { trackId: t.id, status: 'processing', createdAt: 1, updatedAt: now - 60_000 }); continue; }
    if (i === 6) continue;
    const duration = t.durationSeconds || 600, count = Math.min(400, Math.floor(duration / 7));
    const segments = Array.from({ length: count }, (_, n) => ({ id: `s${String(n + 1).padStart(6, '0')}`, start: n * 7, end: n * 7 + 6.8, text: talk[n % talk.length] }));
    const r2Key = `transcripts/${t.id}/transcript.json`;
    await app.files.put(r2Key, JSON.stringify({ version: 5, trackId: t.id, model: 'whisper', language: 'zh-Hant-TW', createdAt: 1000, durationSeconds: duration, text: segments.map(s => s.text).join('\n'), segments }));
    app.db.insert('transcript_index', { trackId: t.id, status: 'ready', r2Key, segmentCount: count, wordCount: count * 28, createdAt: 1, updatedAt: now - i * 3600_000 });
  }
  app.db.insert('qa_settings', { key: 'enabled', value: 'true', updatedAt: 1 });
  app.central.insert('starryguard_state', { name: 'status', value: JSON.stringify({ okAt: now + 86400_000, items: [{ id: 'ai', used: 423 }] }), updatedAt: now });
  const answer = '我相信你做得到！😊🌟💪 我剛剛分享的時候提到，先寫下一百個名字，不要替別人決定[2]。\n\n名單分成三類，熟的朋友先聯絡，不熟的先關心[9]。今天就從第一通電話開始，你想先打給誰呢？';
  app.env.AI = { run: async (_: string, input: any) => { await new Promise(done => setTimeout(done, 1500)); return { response: /故事歸屬/.test(input.messages?.[0]?.content || '') ? '[]' : answer }; } } as any;
  app.env.TRANSCRIPT_WORKFLOW = { create: async () => ({ id: 'x' }) } as any; app.env.AUDIO_SEGMENTER = {} as any;
  const claims = JSON.stringify([{ trackId: list[0].id, title: list[0].title, start: 21, text: talk[3] }, { trackId: list[0].id, title: list[0].title, start: 28, text: talk[4] }]);
  await migrate(app.env);
  const said = answer.replace(/\[\d+\]/g, ''), him = list[0].speakers?.[0] || list[0].speaker;
  const asks: { who: string; text: string; status?: string; error?: string; follows?: number }[] = [
    { who: 'silver', text: '列名單要怎麼開始？' }, { who: 'silver', text: '先從大學同學開始，但是好久沒聯絡了，會不會很突然？', follows: 0 }, { who: 'platinum', text: '低潮的時候怎麼撐過來？' }, { who: 'm3', text: '跟進要多久一次？' },
    { who: 'silver', text: '家人反對怎麼辦？', status: 'failed', error: '服務暫時無法回答，沒有扣電池' }, { who: 'm4', text: '第一次上台分享很緊張，怎麼準備？' }, { who: 'm5', text: '小孩還小，時間怎麼安排？' }
  ];
  for (const [n, { who, text, status = 'done', error = null, follows }] of asks.entries()) {
    const at = now - (asks.length - n) * 5400_000;
    app.db.insert('comments', { id: `c-qa${n}`, trackId: list[0].id, authorId: who, authorName: who, authorBadge: 'AI_QUESTION', content: text, createdAt: at, replyToId: follows === undefined ? null : `qa-${follows}` });
    app.db.insert('qa_claims', { commentId: `c-qa${n}`, identity: `member:${who}`, day: '2026-12-22', trackId: list[0].id, mode: 'all', speaker: him, status, error, citations: status === 'done' ? claims : '[]', createdAt: at });
    if (status === 'done') app.db.insert('comments', { id: `qa-${n}`, trackId: list[0].id, authorName: him, authorBadge: 'AI_SPEAKER', content: `${said}\n<本留言由ai回覆，僅供參考，非本人回覆！>`, createdAt: at + 20_000, replyToId: `c-qa${n}` });
  }
  const names = [...new Set(list.flatMap(t => t.speakers?.length ? t.speakers : [t.speaker]))] as string[];
  names.forEach((name, i) => app.db.insert('ai_speaker_profiles', { id: `sp${i}`, nameKey: cleanName(name).replace(/\s+/g, '').toLowerCase(), displayName: name, bioStatus: i % 11 === 5 ? 'failed' : i % 11 === 8 ? 'pending' : 'ready', biography: i % 11 === 8 ? '' : `${name}從一份兼差開始，花了三年的時間，把每天打三通電話的小習慣，變成整個團隊的文化。他常說堅持不是做大事，而是把小事每天做好。\n\n在演講中，他多次提到媽媽的支持，以及在低潮時上手陪伴的故事。`, error: i % 11 === 5 ? '公開逐字稿目前讀不到' : null, bioUpdatedAt: now - i * day, sourceRevision: 'x', updatedAt: now }));
  const multi = list.filter(t => t.speakers?.length > 1).slice(0, 5);
  for (const [i, t] of multi.entries()) app.db.insert('ai_story_pilots', { trackId: t.id, updatedAt: i });
  for (const [i, pilot] of [...(await loadPilots(app.env)).values()].entries()) {
    const [a, b] = pilot.speakers;
    const items = [[a, a, 'personal', '剛開始身邊沒有人看好，下班後堅持每天打三通電話', 1], ['shared', 'unknown', 'shared', '兩人一起帶媽媽去海外旅遊', 6], [b, a, 'retold', '媽媽問他這樣做值不值得，他請媽媽再給他一年', 5], ['unknown', 'unknown', 'unknown', '在最低潮的時候有上手陪伴', 9]].map(([owner, narrator, kind, summary, n]: any, k) => ({ id: `fact-${k}`, segmentId: `s${String(n + 1).padStart(6, '0')}`, owner, narrator, kind, summary, evidence: talk[n], start: n * 7, end: n * 7 + 6 }));
    const cursor = i === 0 ? 85 : i === 1 ? 50 : i === 2 ? 25 : 0;
    if (cursor) await app.files.put(`transcripts/${encodeURIComponent(pilot.trackId)}/story-owner-draft-v1.json`, JSON.stringify({ version: 2, trackId: pilot.trackId, revision: pilot.revision, items, cursor, total: 85, done: i === 0 }));
    app.db.sqlite.prepare('UPDATE ai_story_pilots SET revision=?,cursor=?,status=?,autoRun=?,error=?,approvedAt=? WHERE trackId=?').run(pilot.revision, cursor, i === 0 ? 'approved' : i === 2 ? 'failed' : 'pending', Number(i === 1), i === 2 ? 'AI 回傳的格式不完整，已重試一次；進度保留著，可以再繼續' : null, i === 0 ? 1 : 0, pilot.trackId);
  }
}

/** 沒有真的錄音檔：做一段很小的測試音（每秒一聲），長度照實。 */
function tone(seconds: number) {
  const rate = 4000, samples = Math.min(seconds, 1800) * rate, bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer), text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i += 1) bytes[44 + i] = 128 + (i % rate < 300 ? Math.sin(i / rate * 2 * Math.PI * 440) * 40 : 0);
  return bytes;
}
const readR2 = app.files.get.bind(app.files);
app.files.get = async (key: string, options?: any) => {
  const thumb = join('public/thumbs', `${createHash('sha256').update(key).digest('hex').slice(0, 16)}.webp`);
  if (key.startsWith('cover/') && !app.files.files.has(key) && existsSync(thumb)) await app.files.put(key, new Uint8Array(readFileSync(thumb)));
  if (!app.files.files.has(key) && key.startsWith('uploads/')) {
    const row = app.db.rows('SELECT durationSeconds FROM tracks WHERE audioUrl LIKE ?', `%${encodeURIComponent(key)}`)[0];
    await app.files.put(key, tone(row?.durationSeconds || 60), { httpMetadata: { contentType: 'audio/wav' } });
  }
  return readR2(key, options);
};
app.db.sqlite.exec("UPDATE tracks SET audioUrl='/api/r2/file/uploads%2F'||id||'.wav'");

createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url!, `http://${incoming.headers.host}`);
  const as = url.searchParams.get('as');
  if (as) {
    url.searchParams.delete('as');
    outgoing.writeHead(302, { Location: url.pathname + url.search, 'Set-Cookie': `echostars_session=${as === 'guest' ? '' : token(as)}; Path=/; HttpOnly${as === 'guest' ? '; Max-Age=0' : ''}` });
    return outgoing.end();
  }
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk);
  const body = ['GET', 'HEAD'].includes(incoming.method!) ? undefined : Buffer.concat(chunks);
  const response = await worker.fetch(new Request(url, { method: incoming.method, headers: incoming.headers as any, body }), app.env, { waitUntil: (p: Promise<unknown>) => void p.catch(console.error), passThroughOnException() {} } as any);
  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((value, key) => { if (key !== 'strict-transport-security') headers[key] = value; });
  // 本機是 http，拿掉 Secure 才存得了 Cookie
  headers['set-cookie'] = response.headers.getSetCookie().map(line => line.startsWith('__Host-') ? line : line.replace(/; Secure/i, ''));
  outgoing.writeHead(response.status, headers);
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}).listen(PORT, () => console.log(`http://localhost:${PORT}/?as=silver`));
