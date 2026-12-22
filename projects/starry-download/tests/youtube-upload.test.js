import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {cleanMetadata, handleYouTubeRequest, youtubeErrorMessage} from '../cloudflare/youtube-upload.js';

const JOB = 'a'.repeat(32);
const SESSION = 's'.repeat(40);
const ORIGIN = 'https://download.starry.phd';

function setup({email = 'yukidu@gmail.com', file, session} = {}) {
  const calls = {sessions: [], container: 0};
  const hash = createHash('sha256').update(SESSION).digest('hex');
  const env = {
    AUTH_PASSWORD: 'test-only-password-123456789',
    STARRY_ID_DB: {prepare: () => ({bind: value => ({first: async () => value === hash
      ? {primaryEmail: email, status: 'active', expiresAt: Date.now() + 60000} : null})})},
    DOWNLOADER: {getByName: () => ({fetch: async () => {
      calls.container++;
      return file ? file() : new Response('video-bytes', {headers: {
        'Content-Length': '11', 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="download.mp4"',
      }});
    }})},
    YOUTUBE: {
      status: async () => ({connected: true, channelName: '測試頻道'}),
      createSession: async input => {
        calls.sessions.push(input);
        return session || {ok: true, uploadUrl: 'https://upload.example/session', accessToken: 'secret-token'};
      },
    },
  };
  return {env, calls};
}
const request = (path, {body, cookie = `downloadstarry_session=${SESSION}`, origin = ORIGIN} = {}) =>
  new Request(`${ORIGIN}${path}`, body === undefined ? {headers: {Cookie: cookie}} : {
    method: 'POST', body: JSON.stringify(body), headers: {Cookie: cookie, Origin: origin, 'Content-Type': 'application/json'},
  });
const events = async response => (await response.text()).trim().split('\n').map(line => JSON.parse(line));

async function withFetch(fake, run) {
  const original = globalThis.fetch;
  globalThis.fetch = fake;
  try { return await run(); } finally { globalThis.fetch = original; }
}

test('只有超級管理員能查狀態或上傳，其他人不會觸發下載或 YouTube', async () => {
  for (const [options, cookie] of [[{email: 'member@example.test'}, undefined], [{}, '']]) {
    const {env, calls} = setup(options);
    const extra = cookie === undefined ? {} : {cookie};
    assert.equal((await handleYouTubeRequest(request('/api/youtube/status', extra), env)).status, 403);
    assert.equal((await handleYouTubeRequest(request('/api/youtube/upload', {body: {jobId: JOB, title: 'x'}, ...extra}), env)).status, 403);
    assert.deepEqual(calls, {sessions: [], container: 0});
  }
});

test('拒絕其他網站發起的上傳', async () => {
  const {env, calls} = setup();
  const response = await handleYouTubeRequest(request('/api/youtube/upload', {body: {jobId: JOB, title: 'x'}, origin: 'https://evil.example'}), env);
  assert.equal(response.status, 403);
  assert.equal(calls.container, 0);
});

test('影片由伺服器直接傳到 YouTube，回報進度且不洩漏權杖', async () => {
  const {env, calls} = setup();
  let put;
  await withFetch(async (url, init) => {
    put = {url, auth: init.headers.Authorization, body: await new Response(init.body).text()};
    return Response.json({id: 'abc123', status: {privacyStatus: 'private'}});
  }, async () => {
    const response = await handleYouTubeRequest(request('/api/youtube/upload', {body: {jobId: JOB, title: '標題', description: '說明'}}), env);
    assert.equal(response.status, 200);
    const list = await events(response);
    assert.deepEqual(list, [{type: 'progress', sent: 11, total: 11}, {type: 'done', videoId: 'abc123', privacy: 'private'}]);
  });
  assert.deepEqual(calls.sessions, [{title: '標題', description: '說明', privacy: 'private', fileSize: 11, mimeType: 'video/mp4'}]);
  assert.deepEqual(put, {url: 'https://upload.example/session', auth: 'Bearer secret-token', body: 'video-bytes'});
});

test('YouTube 拒絕或中斷時回報可理解的錯誤', async () => {
  for (const [fake, pattern] of [
    [async () => new Response('{"reason":"uploadLimitExceeded"}', {status: 400}), /達上限/],
    [async () => { throw new Error('socket'); }, /YouTube Studio 確認/],
  ]) {
    const {env} = setup();
    await withFetch(fake, async () => {
      const last = (await events(await handleYouTubeRequest(request('/api/youtube/upload', {body: {jobId: JOB, title: 'x'}}), env))).at(-1);
      assert.equal(last.type, 'error');
      assert.match(last.error, pattern);
    });
  }
  const {env} = setup({session: {ok: false, status: 401, error: 'expired'}});
  const response = await handleYouTubeRequest(request('/api/youtube/upload', {body: {jobId: JOB, title: 'x'}}), env);
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /重新授權/);
});

test('檔案逾時、非影片或缺少標題時不會建立 YouTube 影片', async () => {
  const cases = [
    [{file: () => Response.json({error: '找不到下載檔案，可能已逾時'}, {status: 404})}, {jobId: JOB, title: 'x'}, 404],
    [{file: () => new Response('zip', {headers: {'Content-Length': '3', 'Content-Type': 'application/zip'}})}, {jobId: JOB, title: 'x'}, 422],
    [{}, {jobId: JOB, title: ' <> '}, 400],
    [{}, {jobId: '../x', title: 'x'}, 400],
  ];
  for (const [options, body, status] of cases) {
    const {env, calls} = setup(options);
    assert.equal((await handleYouTubeRequest(request('/api/youtube/upload', {body}), env)).status, status);
    assert.equal(calls.sessions.length, 0);
  }
});

test('標題與說明符合 YouTube 限制，隱私預設為私人', () => {
  const data = cleanMetadata({title: `<b>${'字'.repeat(150)}`, description: '說'.repeat(3000), privacy: 'everyone'});
  assert.equal(Array.from(data.title).length, 100);
  assert.doesNotMatch(data.title, /[<>]/);
  assert.ok(new TextEncoder().encode(data.description).length <= 5000);
  assert.equal(data.privacy, 'private');
  assert.match(youtubeErrorMessage(403, 'quotaExceeded'), /額度/);
});

test('上傳功能不放進首頁核心程式，載入失敗也不影響下載', async () => {
  const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  assert.match(await read('static/result-loader.js'), /loadScript\('\/static\/youtube-upload\.js[^']*'\)\.catch/);
  assert.doesNotMatch(await read('static/app.js'), /youtube-upload/);
});
