import assert from 'node:assert/strict';
import test from 'node:test';
import {sha256} from '../worker/http.js';
import {alertOwner, mayRun} from '../worker/guard.js';
import {handle} from '../worker/router.js';
import {cleanMetadata, cleanTags, youtubeErrorMessage} from '../worker/youtube.js';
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

test('other platforms are managed by the owner, and connecting needs a real login', async () => {
  const {call, env, sent} = await setup();
  const seen = [];
  env.PLATFORMS = {
    status: async () => ({gjw: {connected: true, name: '杜杜龍'}}),
    connectOdysee: async input => { seen.push(input); return input.token.startsWith('bad') ? {ok: false, error: '不接受'} : {ok: true, channel: {id: 'c', name: 'n'}, channels: []}; },
    disconnectOdysee: async () => { seen.push('gone'); },
    odyseeChannels: async () => ({channel: 'c', channels: [{id: 'c', name: 'n'}]}),
    driveLogin: async () => 'https://accounts.google.com/x', disconnectDrive: async () => { seen.push('drive gone'); },
    gjwApp: async () => ({id: '1234567890', approved: false}), saveGjwApp: async ({id, secret}) => { seen.push(secret); return {id, approved: null}; },
  };
  for (const user of [undefined, MEMBER]) {
    const status = user ? 403 : 401;
    assert.equal((await call('/api/platforms', {user})).status, status);
    for (const path of ['/api/platforms/gjw', '/api/platforms/odysee', '/api/platforms/gdrive', '/api/publish/gjw', '/api/publish/odysee', '/api/publish/gdrive']) assert.equal((await call(path, {method: 'POST', body: {jobId: JOB, title: 'a'}, user})).status, status, path);
  }
  const {key} = await (await call('/api/keys', {method: 'POST', body: {name: 'app'}, user: OWNER})).json();
  const headers = {Authorization: `Bearer ${key}`};
  assert.equal((await (await call('/api/platforms', {headers})).json()).gjw.name, '杜杜龍');
  assert.equal((await (await call('/api/platforms/odysee', {headers})).json()).channels[0].id, 'c');
  assert.equal((await call('/api/platforms/odysee', {user: MEMBER})).status, 403);
  assert.equal((await call('/api/platforms/odysee', {method: 'POST', body: {token: 'a'.repeat(32)}, headers})).status, 403);
  assert.equal((await call('/api/platforms/odysee', {method: 'POST', body: {token: ` auth_token=${'a'.repeat(32)} `}, user: OWNER})).status, 200);
  assert.equal((await call('/api/platforms/odysee', {method: 'POST', body: {token: `bad${'a'.repeat(32)}`}, user: OWNER})).status, 422);
  for (const body of [{}, {email: 'a@b.c', password: 'x'}, {token: 'short'}]) assert.equal((await call('/api/platforms/odysee', {method: 'POST', body, user: OWNER})).status, 400);
  assert.equal((await call('/api/platforms/odysee', {method: 'DELETE', user: OWNER})).status, 200);
  assert.equal((await call('/api/platforms/gdrive', {method: 'POST', body: {}, headers})).status, 403);
  assert.match((await (await call('/api/platforms/gdrive', {method: 'POST', body: {}, user: OWNER})).json()).url, /accounts\.google\.com/);
  assert.equal((await call('/api/platforms/gdrive', {method: 'DELETE', user: OWNER})).status, 200);
  assert.equal((await call('/api/publish/facebook', {method: 'POST', body: {jobId: JOB, title: 'a'}, user: OWNER})).status, 404); // 已移除
  const app = (body, as) => call('/api/platforms/gjw', {method: 'POST', body, ...as});
  assert.deepEqual(await (await call('/api/platforms/gjw', {headers})).json(), {appId: '1234567890', approved: false});
  assert.equal((await call('/api/platforms/gjw', {user: MEMBER})).status, 403);
  assert.equal((await app({appId: '1234567890', appSecret: 's'.repeat(32)}, {headers})).status, 403); // API 金鑰不能換應用程式
  for (const body of [{}, {appId: 'abc', appSecret: 's'.repeat(32)}, {appId: '1234567890', appSecret: '••••••••••••••••••••'}]) assert.equal((await app(body, {user: OWNER})).status, 400);
  assert.deepEqual(await (await app({appId: ' 1234567890 ', appSecret: ` ${'s'.repeat(32)} `}, {user: OWNER})).json(), {appId: '1234567890', approved: null}); // 不傳回 Secret
  assert.deepEqual(seen, [{token: 'a'.repeat(32)}, {token: `bad${'a'.repeat(32)}`}, 'gone', 'drive gone', 's'.repeat(32)]);
  for (const [path, body] of [['/api/publish/gjw', {title: 'a'}], ['/api/publish/gjw', {jobId: JOB}], ['/api/publish/odysee', {jobId: JOB, title: 'a', publishAt: '2099-01-01T00:00:00Z'}], ['/api/publish/gdrive', {jobId: JOB, title: 'a', key: "' or trashed"}]]) {
    assert.equal((await call(path, {method: 'POST', body, user: OWNER})).status, 400);
  }
  assert.equal((await call('/api/publish/toString', {method: 'POST', body: {}, user: OWNER})).status, 404);
  assert.equal(sent.length, 0);
});

test('the owner can create a playlist', async () => {
  const made = [];
  const {call} = await setup({youtube: {createPlaylist: async ({channel, ...item}) => { made.push(channel); return item.title === '滿' ? {ok: false, status: 403, error: 'quotaExceeded'} : {ok: true, playlist: {id: 'PL9', ...item}}; }}});
  const create = (body, user) => call('/api/youtube/playlists', {method: 'POST', body, user});
  assert.equal((await create({title: 'x'})).status, 401);
  assert.equal((await create({title: 'x'}, MEMBER)).status, 403);
  assert.equal((await create({title: ' <> '}, OWNER)).status, 400);
  assert.equal((await create({title: '滿'}, OWNER)).status, 502);
  assert.deepEqual(await (await create({title: ' 健康 <b>', privacy: 'public'}, OWNER)).json(), {id: 'PL9', title: '健康 b', privacy: 'public'});
  await create({title: '新頻道的清單', channelId: 'UC0123456789abcdefghijkl'}, OWNER);
  assert.equal((await create({title: 'x', channelId: 'https://youtube.com'}, OWNER)).status, 400);
  assert.deepEqual(made, ['', '', 'UC0123456789abcdefghijkl']);
});

test('another YouTube channel is added by the owner in person, and one always stays', async () => {
  const id = 'UC0123456789abcdefghijkl', gone = [];
  const {call} = await setup({youtube: {
    channels: async () => [{id: '', name: '杜杜龍', connected: true}, ...(gone.length ? [] : [{id, name: '微信專用', connected: true}])],
    login: async () => 'https://accounts.google.com/x', removeChannel: async item => { gone.push(item.id); return item.id; },
  }});
  const path = '/api/youtube/channels';
  for (const [user, status] of [[undefined, 401], [MEMBER, 403]]) for (const method of ['GET', 'POST', 'DELETE']) assert.equal((await call(path, {method, user, ...(method !== 'GET' && {body: {id}})})).status, status);
  const {key} = await (await call('/api/keys', {method: 'POST', body: {name: 'app'}, user: OWNER})).json();
  const headers = {Authorization: `Bearer ${key}`};
  assert.equal((await (await call(path, {headers})).json()).channels.length, 2);
  assert.equal((await call(path, {method: 'POST', body: {}, headers})).status, 403);
  assert.match((await (await call(path, {method: 'POST', body: {}, user: OWNER})).json()).url, /accounts\.google\.com/);
  // 一鍵上傳預設的頻道跟著帳號走；頻道移除後回到主要頻道。
  assert.equal((await (await call(path, {headers})).json()).default, '');
  assert.equal((await call(path, {method: 'POST', body: {default: 'UCsomebodyelse'}, user: OWNER})).status, 400);
  await call(path, {method: 'POST', body: {default: id}, user: OWNER});
  assert.equal((await (await call(path, {headers})).json()).default, id);
  const left = await (await call(path, {method: 'DELETE', body: {id}, user: OWNER})).json();
  assert.deepEqual([left.channels.length, left.default], [1, '']);
  assert.equal((await call(path, {method: 'DELETE', body: {id: ''}, user: OWNER})).status, 400); // 最後一個不能中斷
  assert.deepEqual(gone, [id]);
});

test('pinned playlists follow the account, not the browser', async () => {
  const {call, db} = await setup({youtube: {status: async () => ({connected: true, playlists: []})}});
  db.exec('DROP TABLE downloadstarry_pinned_playlists'); // 既有的資料庫還沒有這個資料表
  const pins = async () => (await (await call('/api/youtube', {user: OWNER})).json()).pins;
  const change = (body, user = OWNER) => call('/api/youtube/pins', {method: 'POST', body, user});
  assert.deepEqual(await pins(), []);
  assert.deepEqual(await (await change({add: ['PLb', 'PLa']})).json(), {pins: ['PLb', 'PLa']});
  await change({add: ['PLa', 'PLc']}); // 另一台裝置合併自己的釘選
  assert.deepEqual(await pins(), ['PLb', 'PLa', 'PLc']);
  await change({remove: ['PLa']});
  assert.deepEqual((await (await call('/api/youtube/pins', {user: OWNER})).json()).pins, ['PLb', 'PLc']);
  for (const body of [{}, {add: 'PLa'}, {add: ['a b']}, {remove: Array(51).fill('PLa')}]) assert.equal((await change(body)).status, 400);
  assert.equal((await change({add: ['PLx']}, MEMBER)).status, 403);
  assert.equal((await call('/api/youtube/pins')).status, 401);
  assert.deepEqual(await pins(), ['PLb', 'PLc']);
});

test('an API key gives another app the full rights of the owner', async () => {
  const {call, db, env, sent} = await setup({youtube: {status: async () => ({connected: true, playlists: []})}});
  env.LIMITER = {limit: async () => ({success: false})};
  assert.equal((await call('/api/keys', {method: 'POST', body: {name: 'x'}})).status, 401);
  assert.equal((await call('/api/keys', {method: 'POST', body: {name: 'x'}, user: MEMBER})).status, 403);
  const made = await (await call('/api/keys', {method: 'POST', body: {name: '另一個 App'}, user: OWNER})).json();
  assert.match(made.key, /^catcher_[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(await db.prepare('SELECT * FROM downloadstarry_api_keys').first()).includes(made.key), false);

  const headers = {Authorization: `Bearer ${made.key}`, Origin: 'https://other.example', 'Sec-Fetch-Site': 'cross-site'};
  const status = await call('/api/youtube', {headers});
  assert.deepEqual([status.status, status.headers.get('Access-Control-Allow-Origin')], [200, '*']);
  assert.equal((await call('/api/info', {method: 'POST', headers, body: {url: 'https://x.com/a'}})).status, 200, '金鑰不受每分鐘次數限制');
  assert.equal(sent.at(-1).request.headers.has('Authorization'), false);
  assert.equal((await call('/api/library', {headers})).status, 200);
  assert.equal((await call('/api/keys', {headers})).status, 403, '金鑰不能再產生金鑰');
  const preflight = await call('/api/jobs', {method: 'OPTIONS', headers: {Origin: 'https://other.example'}});
  assert.deepEqual([preflight.status, /Authorization/.test(preflight.headers.get('Access-Control-Allow-Headers'))], [204, true]);

  const listed = await (await call('/api/keys', {user: OWNER})).json();
  assert.equal(listed.keys.length, 1);
  assert.ok(listed.keys[0].lastUsedAt && !JSON.stringify(listed).includes(made.key));
  await call('/api/keys', {method: 'DELETE', body: {id: made.id}, user: MEMBER});
  assert.equal((await call('/api/youtube', {headers})).status, 200);
  await call('/api/keys', {method: 'DELETE', body: {id: made.id}, user: OWNER});
  assert.equal((await call('/api/youtube', {headers})).status, 401);
  assert.equal((await call('/api/info', {method: 'POST', headers: {Authorization: 'Bearer wrong'}, body: {}, user: OWNER})).status, 401, '錯的金鑰不會改用登入狀態');
});

test('every WeChat field the owner parses is saved', async () => {
  let likes = '1';
  const info = () => ({platform: 'WeChat', title: '土地', published_at: '2026-09-17T12:00:01+08:00', fields: [{key: 'feedInfo.favCountFmt', label: '讚', value: likes}]});
  const {call, background} = await setup({container: () => Response.json(info())});
  const parse = async user => {
    const response = await call('/api/info', {method: 'POST', body: {url: 'https://weixin.qq.com/sph/abc?x=1'}, user});
    assert.equal((await response.json()).title, '土地');
    await Promise.all(background);
  };
  await parse();
  await parse(MEMBER);
  assert.deepEqual((await (await call('/api/details', {user: OWNER})).json()).videos, []);
  await parse(OWNER);
  likes = '2';
  await parse(OWNER);
  const {videos} = await (await call('/api/details', {user: OWNER})).json();
  assert.equal(videos.length, 1);
  assert.deepEqual([videos[0].url, videos[0].publishedAt, videos[0].fields[0].value], ['https://weixin.qq.com/sph/abc', '2026-09-17T12:00:01+08:00', '2']);
  assert.equal((await call('/api/details', {user: MEMBER})).status, 403);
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
  assert.deepEqual(library.history.map(({kind, title, thumbnail}) => [kind, title, thumbnail]).sort(), [['audio', '新', ''], ['video', '新', '']]);
  assert.equal(library.favorites.length, 1);
  assert.deepEqual((await (await call('/api/library', {user: OWNER})).json()).history, []);
  assert.equal((await call('/api/library')).status, 401);
  await call('/api/library', {method: 'DELETE', body: {list: 'favorites', url}, user: MEMBER});
  library = await (await call('/api/library', {user: MEMBER})).json();
  assert.equal(library.favorites.length, 0);
});

test('every download and upload stays as its own record', async () => {
  const {call} = await setup();
  const url = 'https://weixin.qq.com/sph/a';
  const send = (body, method = 'POST', user = MEMBER) => call('/api/library', {method, body: {list: 'history', url, title: '影片', ...body}, user});
  const read = async (query = '', user = MEMBER) => (await call(`/api/library${query}`, {user})).json();
  const id = crypto.randomUUID();
  const start = Date.now() - 1000000;
  await send({id, kind: 'grab', thumbnail: 'https://x.com/t.jpg', createdAt: start});
  await send({id, kind: 'upload', quality: 'YouTube、Odysee', createdAt: start + 5});
  // 晚到或重送的抓取不能蓋掉上傳，別人也不能改這一筆。
  await send({id, kind: 'grab', createdAt: start});
  await send({id, kind: 'video', createdAt: start + 9}, 'POST', OWNER);
  let {history, more} = await read();
  assert.deepEqual(history, [{id, url, kind: 'upload', quality: 'YouTube、Odysee', createdAt: start + 5, title: '影片', thumbnail: 'https://x.com/t.jpg'}]);
  assert.equal(more, false);
  assert.deepEqual((await read('', OWNER)).history, []);

  for (let n = 1; n <= 120; n++) await send({id: crypto.randomUUID(), kind: 'video', createdAt: start + 1000 + n});
  ({history, more} = await read());
  assert.deepEqual([history.length, more, history[0].createdAt], [100, true, start + 1120]);
  const older = await read(`?before=${history.at(-1).createdAt}`);
  assert.equal(older.more, false);
  assert.equal(new Set([...history, ...older.history].map(item => item.id)).size, 121);

  // 一次只刪一筆，而且只能刪自己的；沒有指定時間或時間在未來時，以伺服器時間為準。
  await send({id}, 'DELETE', OWNER);
  assert.equal((await read(`?before=${start + 5}`)).history.length, 1);
  await send({id}, 'DELETE');
  assert.equal((await read(`?before=${start + 5}`)).history.length, 0);
  assert.equal((await read()).history.length, 100);
  await send({kind: 'cover', createdAt: Date.now() + 9e9});
  assert.ok((await read()).history[0].createdAt <= Date.now());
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
  assert.deepEqual([true, 'true', undefined].map(containsSyntheticMedia => cleanMetadata({title: 'x', containsSyntheticMedia}).containsSyntheticMedia), [true, undefined, undefined], 'AI 聲明');
  assert.deepEqual(cleanMetadata({title: 'x', tags: '安利, #營養，, 安利'}, now).tags, ['安利', '營養']);
  assert.equal('tags' in cleanMetadata({title: 'x', tags: []}, now), false);
  assert.ok(cleanTags(Array.from({length: 90}, (_, i) => `標籤 ${i}`)).map(tag => `"${tag}"`).join().length <= 500);
  assert.match(youtubeErrorMessage(403, 'quotaExceeded'), /額度/);
  assert.match(youtubeErrorMessage(401), /重新連接/);
});

const COVER = 'c'.repeat(32);

async function runUpload(t, {body = {}, upload, addToPlaylist = async () => ({ok: true}), setThumbnail = async () => ({ok: true})} = {}) {
  const calls = {sessions: [], puts: [], playlists: [], covers: []};
  const {call, background} = await setup({
    container: request => request.url.includes(COVER) ? new Response('jpg', {headers: {'Content-Length': '3', 'Content-Type': 'image/jpeg'}}) : new Response('video-bytes', {status: 206, headers: {'Content-Range': 'bytes 0-10/11', 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="a.mp4"'}}),
    youtube: {
      createSession: async video => { calls.sessions.push(video); return {ok: true, uploadUrl: 'https://upload.example/1', accessToken: 'tok'}; },
      setThumbnail: async item => { calls.covers.push(item); return setThumbnail(item); },
      addToPlaylist: async item => { calls.playlists.push(item); return addToPlaylist(item); },
    },
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.puts.push({url, auth: init.headers.Authorization, body: await new Response(init.body).text()});
    return upload?.() ?? Response.json({id: 'vid1', status: {privacyStatus: 'private'}});
  });
  const response = await call('/api/youtube', {method: 'POST', user: OWNER, body: {jobId: JOB, title: '標題', playlistId: 'PLmine', ...body}});
  const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
  await Promise.all(background);
  return {calls, events, last: events.at(-1), response};
}

test('a video is streamed to YouTube and filed into the playlist', async t => {
  const {calls, events, last} = await runUpload(t, {body: {playlistId: 'PLtravel', recordingDate: '2026-12-01', privacy: 'unlisted'}});
  assert.deepEqual(calls.sessions[0], {title: '標題', description: '', privacy: 'unlisted', recordingDate: '2026-12-01', fileSize: 11, mimeType: 'video/mp4', channel: ''});
  assert.deepEqual(calls.puts[0], {url: 'https://upload.example/1', auth: 'Bearer tok', body: 'video-bytes'});
  assert.deepEqual(calls.playlists, [{playlistId: 'PLtravel', videoId: 'vid1', channel: ''}]);
  assert.deepEqual(events[0], {type: 'progress', sent: 11, total: 11});
  assert.deepEqual([last.type, last.videoId, last.playlist], ['done', 'vid1', true]);
});

test('a video can go to another channel, together with its cover and playlist', async t => {
  const channelId = 'UC0123456789abcdefghijkl';
  const {calls} = await runUpload(t, {body: {channelId, playlistId: 'PLnew', coverJobId: COVER}});
  assert.deepEqual([calls.sessions[0].channel, calls.playlists[0].channel, calls.covers[0].channel], [channelId, channelId, channelId]);
});

test('the cover is set after the upload and never fails it', async t => {
  await t.test('set', async t => {
    const {calls, last} = await runUpload(t, {body: {coverJobId: COVER}});
    assert.deepEqual([last.type, last.cover, calls.covers.length], ['done', true, 1]);
    assert.deepEqual([calls.covers[0].videoId, calls.covers[0].mimeType, new TextDecoder().decode(calls.covers[0].image)], ['vid1', 'image/jpeg', 'jpg']);
  });
  await t.test('channel not verified', async t => {
    const {last} = await runUpload(t, {body: {coverJobId: COVER}, setThumbnail: async () => ({ok: false, status: 403, error: 'forbidden'})});
    assert.deepEqual([last.type, last.cover], ['done', 'verify']);
  });
  await t.test('rejected image', async t => {
    const {calls, last} = await runUpload(t, {body: {coverJobId: COVER}, setThumbnail: async () => ({ok: false, status: 400, error: 'invalidImage'})});
    assert.deepEqual([last.type, last.cover, calls.covers.length], ['done', false, 1]);
  });
  await t.test('not requested', async t => {
    const {calls, last} = await runUpload(t);
    assert.deepEqual([last.cover, calls.covers.length], [null, 0]);
  });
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
  const upload = body => call('/api/youtube', {method: 'POST', user: OWNER, body: {playlistId: 'PLmine', ...body}});
  assert.equal((await upload({jobId: JOB, title: 'x'})).status, 404);
  for (const playlistId of ['', undefined]) assert.match((await (await upload({jobId: JOB, title: 'x', playlistId})).json()).error, /請選播放清單/);
  assert.equal((await upload({jobId: '../x', title: 'x'})).status, 400);
  assert.equal((await upload({jobId: JOB, title: ''})).status, 400);
  assert.equal((await upload({jobId: JOB, title: 'x', playlistId: 'a b'})).status, 400);
  assert.equal(sessions.length, 0);
});

const guardState = (db, name, value) => db.exec(`CREATE TABLE IF NOT EXISTS starryguard_state (name TEXT PRIMARY KEY, value TEXT NOT NULL, updatedAt INTEGER NOT NULL);
  INSERT OR REPLACE INTO starryguard_state VALUES ('${name}', '${JSON.stringify(value)}', 0)`);

test('when the usage guard pauses the app, only single downloads and resuming still work', async context => {
  const {call, db, env} = await setup();
  context.mock.timers.enable({apis: ['Date'], now: Date.now() + 31000}); // 沒有暫停的結果會記 30 秒
  assert.equal(await mayRun(env), true); // 保全還沒部署時照常運作
  guardState(db, 'pause:download', {at: 5, reason: '讀太多'});
  for (const path of ['/api/sync', '/api/library', '/api/details', '/api/sync/00000000-0000-4000-8000-000000000000/videos']) {
    const response = await call(path, {user: OWNER});
    assert.equal(response.status, 503, path);
    assert.equal((await response.json()).code, 'PAUSED');
  }
  assert.equal((await call('/api/session', {user: OWNER})).status, 200);
  assert.equal((await call('/api/info', {method: 'POST', body: {url: 'https://x.com/a'}})).status, 200);
  assert.equal(await mayRun(env), false);
  let resumed = 0;
  env.GUARD = {resume: async () => { resumed++; guardState(db, 'pause:download', {at: 0, resumedAt: 6}); }, overview: async () => ({ready: true, checkedAt: Date.now(), account: 'abc', paused: null})};
  assert.equal((await call('/api/guard', {method: 'POST', body: {resume: true}, user: MEMBER})).status, 403);
  const state = await (await call('/api/guard', {method: 'POST', body: {resume: true}, user: OWNER})).json();
  assert.deepEqual([resumed, state.stale, 'account' in state], [1, false, false]);
  assert.equal(new URL(state.keyUrl).searchParams.get('permissionGroupKeys'), '[{"key":"account_analytics","type":"read"}]');
  assert.equal((await call('/api/library', {user: OWNER})).status, 200);
  assert.equal(await mayRun(env), true);
});

test('the usage key is only accepted from the signed-in owner and goes straight to the guard', async () => {
  const {call, env} = await setup();
  assert.equal((await call('/api/guard', {user: OWNER})).status, 503);
  const saved = [];
  env.GUARD = {saveKey: async key => { saved.push(key); return key.startsWith('bad') ? '不接受' : ''; }, setCycleDay: async day => saved.push(day), overview: async () => ({ready: true, checkedAt: 1, account: 'abc'})};
  const send = body => call('/api/guard', {method: 'POST', body, user: OWNER});
  assert.equal((await send({key: 'short'})).status, 400);
  assert.equal((await send({key: `bad${'x'.repeat(40)}`})).status, 400);
  assert.equal((await (await send({key: ` Bearer ${'k'.repeat(40)}\n`})).json()).stale, true);
  assert.equal((await send({cycleDay: 32})).status, 400);
  assert.equal((await send({cycleDay: 9})).status, 200);
  assert.equal((await send({})).status, 400);
  assert.deepEqual(saved, [`bad${'x'.repeat(40)}`, 'k'.repeat(40), 9]);
  const {key} = await (await call('/api/keys', {method: 'POST', body: {name: 'app'}, user: OWNER})).json(), headers = {Authorization: `Bearer ${key}`};
  assert.equal((await call('/api/guard', {headers})).status, 200);
  assert.equal((await call('/api/guard', {method: 'POST', body: {resume: true}, headers})).status, 403);
});

test('a guard that stopped checking is reported once a day', async () => {
  const {db, env} = await setup(), now = Date.now(), hour = 3600000;
  const watched = async () => (await db.prepare("SELECT value FROM starryguard_state WHERE name = 'watch'").first())?.value;
  guardState(db, 'status', {checkedAt: now - hour / 2});
  assert.equal(await mayRun(env, now), true);
  assert.equal(await watched(), undefined);
  assert.equal(await mayRun(env, now + hour), true);
  const first = await watched();
  assert.ok(first);
  await mayRun(env, now + 2 * hour);
  assert.equal(await watched(), first);
  await mayRun(env, now + 26 * hour);
  assert.notEqual(await watched(), first);
  assert.equal(await alertOwner(env, {title: 'a', body: 'b'}), 0); // 沒有設定通知金鑰時老實回報沒送到
});
