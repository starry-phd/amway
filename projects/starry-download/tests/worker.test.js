import assert from 'node:assert/strict';
import test from 'node:test';
import {sha256} from '../worker/http.js';
import {handle} from '../worker/router.js';
import {cleanMetadata, youtubeErrorMessage} from '../worker/youtube.js';
import {createD1} from './d1.js';

const ORIGIN = 'https://download.starry.phd';
const JOB = 'a'.repeat(32);
const OWNER = 'owner';
const MEMBER = 'member';

async function setup({container, youtube} = {}) {
  const db = createD1();
  db.exec(`CREATE TABLE users (id TEXT, primaryEmail TEXT, status TEXT);
    CREATE TABLE profiles (userId TEXT, name TEXT, avatar TEXT, googleAvatar TEXT);
    INSERT INTO users VALUES ('owner', 'yukidu@gmail.com', 'active'), ('member', 'member@example.com', 'active'), ('blocked', 'x@example.com', 'blocked');
    INSERT INTO profiles VALUES ('owner', '杜杜龍', '', 'https://i/avatar')`);
  const sent = [];
  const env = {
    AUTH_PASSWORD: 'p'.repeat(30), STARRY_ID_DB: db, YOUTUBE: youtube,
    DOWNLOADER: {getByName: name => ({fetch: async request => {
      sent.push({name, request});
      return container ? container(request, sent.length) : Response.json({ok: true});
    }})},
  };
  const background = [];
  const call = (path, {method = 'GET', body, headers = {}, user} = {}) => {
    const request = new Request(ORIGIN + path, {method, headers: {...headers, ...(user && {Cookie: `x=1; downloadstarry_session=${user.padEnd(40, '0')}`})},
      body: body === undefined ? undefined : JSON.stringify(body)});
    return handle(request, env, {waitUntil: task => background.push(task)});
  };
  await call('/api/reports', {method: 'POST', body: {url: 'https://x.com/setup'}}); // 建立資料表
  db.exec('DELETE FROM downloadstarry_reports; DELETE FROM downloadstarry_report_rate');
  for (const user of [OWNER, MEMBER, 'blocked']) {
    await db.prepare('INSERT INTO downloadstarry_sessions VALUES (?, ?, ?, ?)').bind(await sha256(user.padEnd(40, '0')), user, Date.now() + 60000, 0).run();
  }
  return {call, db, env, sent, background};
}

test('parsing and downloading need no login', async () => {
  const {call, sent} = await setup();
  for (const path of ['/api/info', '/api/playlist', '/api/jobs']) {
    assert.equal((await call(path, {method: 'POST', body: {url: 'https://x.com/a'}})).status, 200, path);
  }
  assert.equal((await call(`/api/jobs/${JOB}/file`, {headers: {Range: 'bytes=0-1', Cookie: 'secret=1', 'cf-container-target-port': '22'}})).status, 200);
  const {name, request} = sent.at(-1);
  assert.equal(name, 'personal-downloader');
  assert.equal(request.headers.get('Range'), 'bytes=0-1');
  assert.equal(request.headers.get('X-Backend-Token'), await sha256(`backend:${'p'.repeat(30)}`));
  assert.equal(request.headers.has('Cookie') || request.headers.has('cf-container-target-port'), false);
});

test('unknown routes never reach the container', async () => {
  const {call, sent} = await setup();
  for (const path of ['/api/jobs', '/api/jobs/../etc', `/api/jobs/${JOB}/other`, '/api/admin']) assert.equal((await call(path)).status, 404, path);
  assert.equal(sent.length, 0);
  assert.equal((await call('/account')).headers.get('Location'), `${ORIGIN}/`);
  assert.equal((await call('/report')).headers.get('Location'), `${ORIGIN}/?reports=1`);
});

test('changes from other websites are refused', async () => {
  const {call, sent} = await setup();
  assert.equal((await call('/api/jobs', {method: 'POST', body: {}, headers: {Origin: 'https://evil.example'}})).status, 403);
  assert.equal((await call('/api/jobs', {method: 'POST', body: {}, headers: {'Sec-Fetch-Site': 'cross-site'}})).status, 403);
  assert.equal(sent.length, 0);
});

test('a waking container is retried with the same body', async () => {
  const bodies = [];
  const {call} = await setup({container: async (request, count) => {
    bodies.push(await request.text());
    if (count === 1) throw new Error('not listening');
    return count === 2 ? new Response('starting', {status: 503}) : Response.json({id: JOB}, {status: 202});
  }});
  assert.equal((await call('/api/jobs', {method: 'POST', body: {url: 'u'}})).status, 202);
  assert.deepEqual(bodies, Array(3).fill('{"url":"u"}'));
});

test('per-visitor limit applies to parsing but not to progress', async () => {
  const {call, env} = await setup();
  env.LIMITER = {limit: async ({key}) => ({success: key !== '1.1.1.1'})};
  const headers = {'CF-Connecting-IP': '1.1.1.1'};
  assert.equal((await call('/api/info', {method: 'POST', body: {}, headers})).status, 429);
  assert.equal((await call(`/api/jobs/${JOB}`, {headers})).status, 200);
});

test('login codes work once and only for active accounts', async () => {
  const {call, db} = await setup();
  const login = async (code, user, expires = Date.now() + 60000) => {
    await db.prepare('INSERT INTO starry_app_auth_codes VALUES (?, ?, ?, ?, ?)').bind(await sha256(code), 'downloadstarry', user, expires, 0).run();
    return call(`/auth/callback?code=${code}`);
  };
  const code = 'c'.repeat(40);
  const response = await login(code, MEMBER);
  assert.equal(response.headers.get('Location'), `${ORIGIN}/?login=ok`);
  assert.match(response.headers.get('Set-Cookie'), /^downloadstarry_session=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax/);
  const Cookie = response.headers.get('Set-Cookie').split(';')[0];
  assert.equal((await (await call('/api/session', {headers: {Cookie}})).json()).member.name, 'member');
  assert.match((await call(`/auth/callback?code=${code}`)).headers.get('Location'), /error$/);
  assert.match((await login('d'.repeat(40), 'blocked')).headers.get('Location'), /error$/);
  assert.match((await login('e'.repeat(40), MEMBER, 1)).headers.get('Location'), /error$/);
  await call('/api/logout', {method: 'POST', headers: {Cookie}});
  assert.equal((await (await call('/api/session', {headers: {Cookie}})).json()).member, null);
});

test('YouTube and report management belong to the owner only', async () => {
  const {call} = await setup({youtube: {status: async () => ({connected: true, channelName: '杜杜龍', playlists: []})}});
  for (const [path, method] of [['/api/youtube', 'GET'], ['/api/youtube', 'POST'], ['/api/reports', 'GET'], ['/api/reports/123e4567-e89b-12d3-a456-426614174000', 'POST']]) {
    const body = method === 'POST' ? {jobId: JOB, title: 'x', status: 'new'} : undefined;
    assert.equal((await call(path, {method, body})).status, 401, `${method} ${path} guest`);
    assert.equal((await call(path, {method, body, user: MEMBER})).status, 403, `${method} ${path} member`);
    assert.equal((await call(path, {method, body, user: 'blocked'})).status, 401, `${method} ${path} blocked`);
  }
  assert.equal((await call('/api/youtube', {user: OWNER})).status, 200);
});

test('the owner can create a playlist', async () => {
  const made = [];
  const {call} = await setup({youtube: {createPlaylist: async item => { made.push(item); return item.title === '滿' ? {ok: false, status: 403, error: 'quotaExceeded'} : {ok: true, playlist: {id: 'PL9', ...item}}; }}});
  const create = (body, user) => call('/api/youtube/playlists', {method: 'POST', body, user});
  assert.equal((await create({title: 'x'})).status, 401);
  assert.equal((await create({title: 'x'}, MEMBER)).status, 403);
  assert.equal((await create({title: ' <> '}, OWNER)).status, 400);
  assert.equal((await create({title: '滿'}, OWNER)).status, 502);
  assert.deepEqual(await (await create({title: ' 健康 <b>', privacy: 'public'}, OWNER)).json(), {id: 'PL9', title: '健康 b', privacy: 'public'});
  assert.equal(made.length, 2);
});

test('history and favorites are kept per member', async () => {
  const {call} = await setup();
  const url = 'https://x.com/a';
  const add = body => call('/api/library', {method: 'POST', body, user: MEMBER});
  await add({list: 'history', url, title: '舊', kind: 'video'});
  await add({list: 'history', url, title: '新', thumbnail: 'javascript:alert(1)', kind: 'audio'});
  await add({list: 'favorites', url, title: '收藏'});
  assert.equal((await add({list: 'favorites', url: 'javascript:alert(1)'})).status, 400);
  let library = await (await call('/api/library', {user: MEMBER})).json();
  assert.deepEqual(library.history.map(({title, thumbnail}) => [title, thumbnail]), [['新', '']]);
  assert.equal(library.favorites.length, 1);
  assert.deepEqual((await (await call('/api/library', {user: OWNER})).json()).history, []);
  assert.equal((await call('/api/library')).status, 401);
  await call('/api/library', {method: 'DELETE', body: {list: 'favorites', url}, user: MEMBER});
  library = await (await call('/api/library', {user: MEMBER})).json();
  assert.equal(library.favorites.length, 0);
});

test('reports work without login, are rate limited, and can be resolved', async () => {
  const {call, db, env, background} = await setup();
  const mails = [];
  env.REPORT_EMAIL = {send: async mail => mails.push(mail)};
  assert.equal((await call('/api/reports', {method: 'POST', body: {url: 'https://x.com/b', note: '壞了'}, user: MEMBER})).status, 200);
  for (let n = 0; n < 6; n++) assert.equal((await call('/api/reports', {method: 'POST', body: {url: 'https://x.com/b'}})).status, 200);
  assert.equal((await call('/api/reports', {method: 'POST', body: {url: 'https://x.com/b'}})).status, 429);
  await Promise.all(background);
  assert.equal(mails.length, 7);
  const {reports} = await (await call('/api/reports', {user: OWNER})).json();
  const mine = reports.find(report => report.note === '壞了');
  assert.equal((await call(`/api/reports/${mine.id}`, {method: 'POST', body: {status: 'resolved'}, user: OWNER})).status, 200);
  const row = await db.prepare('SELECT status, resolvedBy FROM downloadstarry_reports WHERE id = ?').bind(mine.id).first();
  assert.deepEqual(row, {status: 'resolved', resolvedBy: OWNER});
  assert.equal((await (await call('/api/library', {user: MEMBER})).json()).reports[0].status, 'resolved');
});

test('metadata follows YouTube limits and dates', () => {
  const now = Date.parse('2026-12-22T00:00:00Z');
  const meta = cleanMetadata({title: `  <b>${'長'.repeat(120)}`, description: '說'.repeat(3000), privacy: 'everyone'}, now);
  assert.equal(Array.from(meta.title).length, 100);
  assert.ok(new TextEncoder().encode(meta.description).length <= 5000);
  assert.equal(meta.privacy, 'private');
  assert.equal(cleanMetadata({title: 'x', publishAt: '2026-12-23T08:00:00+08:00', recordingDate: '2026-12-01'}, now).publishAt, '2026-12-23T00:00:00.000Z');
  assert.throws(() => cleanMetadata({title: ' '}, now), /標題/);
  assert.throws(() => cleanMetadata({title: 'x', publishAt: '2026-12-21'}, now), /晚於現在/);
  assert.throws(() => cleanMetadata({title: 'x', recordingDate: '12/01'}, now), /拍攝日期/);
  assert.match(youtubeErrorMessage(403, 'quotaExceeded'), /額度/);
  assert.match(youtubeErrorMessage(401), /重新授權/);
});

async function runUpload(t, {body = {}, upload, addToPlaylist = async () => ({ok: true})} = {}) {
  const calls = {sessions: [], puts: [], playlists: []};
  const {call, background} = await setup({
    container: () => new Response('video-bytes', {headers: {'Content-Length': '11', 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="a.mp4"'}}),
    youtube: {
      createSession: async video => { calls.sessions.push(video); return {ok: true, uploadUrl: 'https://upload.example/1', accessToken: 'tok'}; },
      addToPlaylist: async item => { calls.playlists.push(item); return addToPlaylist(item); },
    },
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.puts.push({url, auth: init.headers.Authorization, body: await new Response(init.body).text()});
    return upload?.() ?? Response.json({id: 'vid1', status: {privacyStatus: 'private'}});
  });
  const response = await call('/api/youtube', {method: 'POST', user: OWNER, body: {jobId: JOB, title: '標題', ...body}});
  const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
  await Promise.all(background);
  return {calls, events, last: events.at(-1), response};
}

test('a video is streamed to YouTube and filed into the playlist', async t => {
  const {calls, events, last} = await runUpload(t, {body: {playlistId: 'PLtravel', recordingDate: '2026-12-01', privacy: 'unlisted'}});
  assert.deepEqual(calls.sessions[0], {title: '標題', description: '', privacy: 'unlisted', recordingDate: '2026-12-01', fileSize: 11, mimeType: 'video/mp4'});
  assert.deepEqual(calls.puts[0], {url: 'https://upload.example/1', auth: 'Bearer tok', body: 'video-bytes'});
  assert.deepEqual(calls.playlists, [{playlistId: 'PLtravel', videoId: 'vid1'}]);
  assert.deepEqual(events[0], {type: 'progress', sent: 11, total: 11});
  assert.deepEqual([last.type, last.videoId, last.playlist], ['done', 'vid1', true]);
});

test('a playlist failure does not turn a finished upload into an error', async t => {
  const {last} = await runUpload(t, {body: {playlistId: 'PLgone'}, addToPlaylist: async () => { throw new Error('down'); }});
  assert.deepEqual([last.type, last.playlist], ['done', false]);
});

test('rejected and interrupted uploads are explained and never retried', async t => {
  await t.test('rejected', async t => {
    const {calls, last} = await runUpload(t, {body: {playlistId: 'PLtravel'}, upload: () => new Response('uploadLimitExceeded', {status: 400})});
    assert.match(last.error, /已達上限/);
    assert.deepEqual([calls.puts.length, calls.playlists.length], [1, 0]);
  });
  await t.test('interrupted', async t => {
    const {calls, last} = await runUpload(t, {upload: () => { throw new Error('reset'); }});
    assert.match(last.error, /YouTube Studio/);
    assert.equal(calls.puts.length, 1);
  });
});

test('expired downloads and bad input stop before contacting YouTube', async () => {
  const sessions = [];
  const {call} = await setup({container: () => Response.json({error: '找不到'}, {status: 404}), youtube: {createSession: async video => sessions.push(video)}});
  const upload = body => call('/api/youtube', {method: 'POST', user: OWNER, body});
  assert.equal((await upload({jobId: JOB, title: 'x'})).status, 404);
  assert.equal((await upload({jobId: '../x', title: 'x'})).status, 400);
  assert.equal((await upload({jobId: JOB, title: ''})).status, 400);
  assert.equal((await upload({jobId: JOB, title: 'x', playlistId: 'a b'})).status, 400);
  assert.equal(sessions.length, 0);
});
