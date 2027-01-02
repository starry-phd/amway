import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {Platforms, YouTube} from '../worker/connections.js';
import {sha256} from '../worker/http.js';
import {moveIn, withConnections} from '../worker/move.js';
import {handle} from '../worker/router.js';
import {accessToken, NotConnected, read, save} from '../worker/vault.js';
import {keepSpent, quotaDay} from '../worker/quota.js';
import * as api from '../worker/youtube-api.js';
import {createD1} from './d1.js';

const ORIGIN = 'https://download.starry.phd';
const DRIVE = 'https://www.googleapis.com/auth/drive.file';
const YOUTUBE = ['upload', 'readonly', 'force-ssl'].map(name => `https://www.googleapis.com/auth/youtube.${name}`).join(' ');
const key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');

/** 假的 Google、YouTube、乾淨世界與 Odysee。world 可以在測試裡改。 */
function outside(t) {
  const world = {
    registered: new Set(), approved: new Set(), scope: DRIVE, channel: {id: 'UCaaaaaaaaaa', snippet: {title: '杜杜龍'}}, refused: new Set(), calls: [], secret: 'google-secret', gjwRefresh: 1,
    odysee: {items: [{claim_id: 'c1', name: '@a', value: {title: '安利'}}, {claim_id: 'c2', name: '@b'}]},
  };
  const answer = async (url, init = {}) => {
    const {origin, pathname, searchParams: query} = url, method = init.method || 'GET', auth = new Headers(init.headers).get('Authorization') || '';
    const form = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : {}, body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    world.calls.push({path: `${method} ${pathname}`, query, form, body, auth, headers: new Headers(init.headers)});
    if (origin === 'https://accounts.google.com') {
      assert.equal(init.redirect, 'manual');
      return new Response(null, {status: 302, headers: {Location: world.registered.has(query.get('redirect_uri')) ? 'https://accounts.google.com/v3/signin/identifier' : 'https://accounts.google.com/signin/oauth/error?authError=x'}});
    }
    if (url.href === 'https://oauth2.googleapis.com/token') {
      assert.deepEqual([form.client_id, form.client_secret], ['42-abc.apps', world.secret]);
      if (form.grant_type === 'refresh_token') return world.refused.has(form.refresh_token) ? Response.json({error: 'invalid_grant'}, {status: 400}) : Response.json({access_token: `fresh-${form.refresh_token}`, expires_in: 3600});
      world.redirect = form.redirect_uri;
      return Response.json({access_token: `access-${form.code}`, refresh_token: world.noRefresh ? undefined : `refresh-${form.code}`, expires_in: 3600, scope: world.scope});
    }
    if (pathname === '/drive/v3/about') return world.driveOff ? Response.json({error: {errors: [{reason: 'accessNotConfigured'}]}}, {status: 403}) : Response.json({user: {emailAddress: 'me@example.test'}, storageQuota: {limit: '100', usage: '40'}});
    if (pathname === '/youtube/v3/channels') return Response.json({items: world.channel ? [world.channel] : []});
    if (pathname === '/youtube/v3/playlists') return Response.json({items: [{id: 'PL1', snippet: {title: '健康'}, status: {privacyStatus: 'unlisted'}}]});
    if (pathname === '/youtube/v3/videos') return method === 'GET' ? Response.json({items: world.video ? [world.video] : []}) : world.updateRefused ? Response.json({error: {errors: [{reason: world.updateRefused[1]}]}}, {status: world.updateRefused[0]}) : Response.json({});
    if (pathname === '/upload/youtube/v3/thumbnails/set') return world.coverRefused ? Response.json({error: {errors: [{reason: world.coverRefused[1]}]}}, {status: world.coverRefused[0]}) : Response.json({});
    if (pathname === '/upload/youtube/v3/videos') return new Response(null, {headers: {Location: 'https://upload.test/1'}});
    if (pathname === '/v1/oauth2/authorize') return new Response(null, {status: world.offline ? 503 : world.approved.has(query.get('redirect_uri')) ? 302 : 400, headers: {Location: '/login'}});
    if (pathname === '/v1/oauth2/token') {
      world.gjwLogin = form;
      return Response.json({access_token: 'gjw-1', refresh_token: 'gjw-refresh-1', expires_in: world.gjwExpires ?? 3600});
    }
    if (pathname === '/v1/oauth2/refresh') return Response.json({access_token: `gjw-${++world.gjwRefresh}`, refresh_token: `gjw-refresh-${world.gjwRefresh}`, expires_in: 3600});
    if (pathname === '/v1/oauth2/me') return Response.json({data: {pid: 'p1', channel_name: '安利君'}});
    if (pathname === '/v1/media/token') return Response.json({data: {upload_token: 'gjw-upload'}});
    if (pathname === '/v1/content/create') return world.inactive ? Response.json({message: 'App is not active'}, {status: 403}) : Response.json({data: {content_id: 'v1'}});
    if (pathname === '/v1/media/upload/id') return Response.json({});
    if (pathname === '/v1/content/update') return Response.json({result: {result_code: world.update ?? 200, message: 'no'}});
    if (pathname === '/v1/playlist/list') return world.noScope ? Response.json({message: 'Insufficient Scope'}, {status: 403}) : Response.json({result: {result_code: 201000}, data: world.lists?.[query.get('start_key') || ''] || {list: []}});
    if (pathname === '/v1/playlist/create') return Response.json({result: {result_code: 201000}, data: {id: 'made'}});
    if (pathname === '/v1/playlist/assign') return Response.json({result: {result_code: world.assign ?? 201000, message: 'Server internal error'}});
    if (url.href === 'https://imgapi.cloudokyo.cloud/api/v2/image') return Response.json({body: {image_url: {672: {jpg: 'https://i.test/672.jpg', webp: 'https://i.test/672.webp'}, origin: 'https://i.test/origin.jpg'}}});
    if (url.host === 'api.na-backend.odysee.com') return Response.json(new Headers(init.headers).get('X-Lbry-Auth-Token') === 'good' ? {result: world.odysee} : {error: {message: 'authentication required'}});
    throw new Error(`unexpected ${method} ${url.href.slice(0, 80)}`);
  };
  t.mock.method(globalThis, 'fetch', (input, init) => answer(new URL(input), init));
  t.mock.method(console, 'error', () => {});
  world.asked = path => world.calls.filter(call => call.path.endsWith(path));
  return world;
}

async function setup(t, extra = {}) {
  const world = outside(t), db = createD1();
  db.exec(`CREATE TABLE users (id TEXT, primaryEmail TEXT, status TEXT); CREATE TABLE profiles (userId TEXT, name TEXT, avatar TEXT, googleAvatar TEXT);
    INSERT INTO users VALUES ('owner', 'yukidu@gmail.com', 'active'), ('member', 'member@example.com', 'active')`);
  const raw = {STARRY_ID_DB: db, TOKEN_ENCRYPTION_KEY: key(), ...extra}, env = withConnections(raw);
  const call = (path, {method = 'GET', body, user = 'owner', headers = {}} = {}) => handle(new Request(path.startsWith('http') ? path : ORIGIN + path, {
    method, headers: {...headers, ...(user && {Cookie: `downloadstarry_session=${user.padEnd(40, '0')}`})}, body: body && JSON.stringify(body)}), env, {waitUntil() {}});
  await read(raw, 'x'); // 建立資料表
  for (const user of ['owner', 'member']) await db.prepare('INSERT INTO downloadstarry_sessions VALUES (?, ?, ?, ?)').bind(await sha256(user.padEnd(40, '0')), user, Date.now() + 600000, 0).run();
  await save(raw, 'google-app', {access: world.secret, id: '42-abc.apps'});
  const post = async (path, body = {}, as = {}) => call(path, {method: 'POST', body, ...as});
  /** 從按下連接開始，走到平台把使用者送回來。 */
  const login = async (path, {code = 'one', from = 'google', user = 'owner', change = state => state} = {}) => {
    const {url} = await (await post(path)).json(), sent = new URL(url).searchParams;
    const back = await call(`/auth/${from}?${new URLSearchParams({state: change(sent.get('state')), ...(code && {code})})}`, {user});
    return {sent, target: new URL(back.headers.get('Location')), back};
  };
  return {world, db, raw, env, call, post, login, row: name => db.prepare('SELECT * FROM downloadstarry_connections WHERE provider = ?').bind(name).first()};
}

test('tokens are unreadable in the database and tied to their platform and key', async t => {
  const {raw, db, row} = await setup(t);
  await save(raw, 'odysee', {access: 'plain-token', refresh: 'plain-refresh', id: 'c1', name: '安利'});
  assert.doesNotMatch(JSON.stringify(await row('odysee')), /plain/);
  assert.deepEqual(await read(raw, 'odysee').then(({access, refresh, id, name}) => [access, refresh, id, name]), ['plain-token', 'plain-refresh', 'c1', '安利']);
  await db.prepare("INSERT INTO downloadstarry_connections SELECT 'tikhub', accountId, accountName, access, refresh, expiresAt, updatedAt FROM downloadstarry_connections WHERE provider = 'odysee'").run();
  await assert.rejects(read(raw, 'tikhub'), '把密文搬到另一個平台要解不開');
  await assert.rejects(read({...raw, TOKEN_ENCRYPTION_KEY: key()}, 'odysee'));
  await assert.rejects(read({...raw, TOKEN_ENCRYPTION_KEY: 'c2hvcnQ='}, 'odysee'), /32 bytes/);
});

test('a token is renewed only when it is about to expire, and the refresh token is kept', async t => {
  const {raw} = await setup(t);
  const renew = t.mock.fn(async refresh => ({access: `new-${refresh}`, expiresIn: 3600}));
  await save(raw, 'gdrive', {access: 'old', refresh: 'r', expiresIn: 3600, name: 'me'});
  assert.equal(await accessToken(raw, 'gdrive', renew), 'old');
  await save(raw, 'gdrive', {access: 'old', refresh: 'r', expiresIn: 30, name: 'me'});
  assert.equal(await accessToken(raw, 'gdrive', renew), 'new-r');
  assert.equal(await accessToken(raw, 'gdrive', renew), 'new-r');
  assert.equal(renew.mock.callCount(), 1);
  assert.deepEqual(await read(raw, 'gdrive').then(({refresh, name}) => [refresh, name]), ['r', 'me']);
  await assert.rejects(accessToken(raw, 'gjw', renew), NotConnected);
});

test('Google Drive is connected by the owner, once, with only its own permission', async t => {
  const {world, call, login, post, env, row} = await setup(t);
  assert.equal((await post('/api/platforms/gdrive', {}, {user: 'member'})).status, 403);
  world.registered.add(`${ORIGIN}/auth/google`);
  const {sent, target, back} = await login('/api/platforms/gdrive');
  assert.deepEqual([sent.get('scope'), sent.get('redirect_uri'), sent.get('access_type'), sent.get('prompt')], [DRIVE, `${ORIGIN}/auth/google`, 'offline', 'select_account consent']);
  assert.equal(target.href, `${ORIGIN}/settings?drive=new#platforms`);
  assert.equal(back.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(world.redirect, `${ORIGIN}/auth/google`, '換權杖時要用同一個網址');
  assert.equal((await call(`/auth/google?state=${sent.get('state')}&code=two`)).headers.get('Location'), `${ORIGIN}/settings?drive=late#platforms`, '同一次登入不能用第二次');
  assert.doesNotMatch(JSON.stringify(await row('gdrive')), /access-one|refresh-one/);

  const status = await (await call('/api/platforms')).text();
  assert.deepEqual(JSON.parse(status).gdrive, {connected: true, name: 'me@example.test', channel: '', total: 100, free: 60, problem: '', enable: 'https://console.cloud.google.com/apis/library/drive.googleapis.com?project=42'});
  assert.doesNotMatch(status, /access-|refresh-|secret/);
  assert.equal(await env.PLATFORMS.driveToken(), 'access-one');
  assert.equal((await login('/api/platforms/gdrive', {code: 'again'})).target.searchParams.get('drive'), 'ok');
  assert.equal((await call('/api/platforms/gdrive', {method: 'DELETE'})).status, 200);
  assert.equal((await (await call('/api/platforms')).json()).gdrive.connected, false);
});

test('a login that is not the owner’s, too late, refused or incomplete saves nothing', async t => {
  const {world, login, db, row} = await setup(t);
  const result = async options => (await login('/api/platforms/gdrive', options)).target.searchParams.get('drive');
  assert.equal(await result({user: 'member'}), 'late');
  assert.equal(await result({user: ''}), 'late');
  assert.equal(await result({change: () => 'catcher.guess'}), 'late');
  assert.equal(await result({change: state => { db.exec('UPDATE downloadstarry_logins SET expiresAt = 1'); return state; }}), 'late');
  assert.equal((await login('/api/platforms/gdrive', {from: 'gjw'})).target.searchParams.get('gjw'), 'late');
  assert.equal(await result({code: ''}), 'denied');
  world.scope = 'openid';
  assert.equal(await result(), 'denied');
  world.scope = DRIVE;
  world.noRefresh = true;
  assert.equal(await result(), 'failed');
  world.secret = 'rotated';
  assert.equal(await result(), 'failed');
  assert.equal(await row('gdrive'), null);
});

test('until the new address is registered at Google, the former one is used and still works', async t => {
  const {world, login} = await setup(t), former = 'https://sync.starry.phd/api/auth/youtube/callback';
  const {sent, target} = await login('/api/platforms/gdrive');
  assert.equal(sent.get('redirect_uri'), former);
  assert.match(sent.get('state'), /^catcher\./);
  assert.equal(world.redirect, former);
  assert.equal(target.searchParams.get('drive'), 'new');
});

test('a project without the Drive API is told apart from a lost authorization', async t => {
  const {world, call, login} = await setup(t);
  world.driveOff = true;
  assert.equal((await login('/api/platforms/gdrive')).target.searchParams.get('drive'), 'new');
  assert.equal((await (await call('/api/platforms')).json()).gdrive.problem, 'api');
});

test('YouTube channels: the first is the main one, others can be added, reconnected and removed', async t => {
  const {world, call, login, env} = await setup(t), path = '/api/youtube/channels';
  world.scope = YOUTUBE;
  const result = async options => (await login(path, options)).target.searchParams.get('youtube');
  const list = async () => (await (await call(path)).json()).channels.map(({id, name, connected}) => [id, name, connected]);
  world.channel = null;
  assert.equal(await result(), 'none');
  world.channel = {id: 'UCaaaaaaaaaa', snippet: {title: '杜杜龍'}};
  assert.equal(await result({code: 'a'}), 'first');
  world.channel = {id: 'UCbbbbbbbbbb', snippet: {title: '安利'}};
  assert.equal(await result({code: 'b'}), 'UCbbbbbbbbbb');
  world.channel = {id: 'UCaaaaaaaaaa', snippet: {title: '杜杜龍'}};
  assert.equal(await result({code: 'a2'}), 'main');
  assert.deepEqual(await list(), [['', '杜杜龍', true], ['UCbbbbbbbbbb', '安利', true]]);
  world.scope = YOUTUBE.split(' ')[0];
  assert.equal(await result(), 'denied');

  const session = await env.YOUTUBE.createSession({channel: 'UCbbbbbbbbbb', title: 'a', description: '', privacy: 'unlisted', fileSize: 9, mimeType: 'video/mp4'});
  assert.deepEqual(session, {ok: true, uploadUrl: 'https://upload.test/1', accessToken: 'access-b'});
  assert.deepEqual(await env.YOUTUBE.status({channel: ''}), {connected: true, channelName: '杜杜龍', playlists: [{id: 'PL1', title: '健康', privacy: 'unlisted'}], complete: true});
  assert.equal(await env.YOUTUBE.removeChannel({id: ''}), 'UCaaaaaaaaaa');
  assert.equal((await env.YOUTUBE.status()).channelName, '安利', '主要頻道中斷後，改用另外加入的第一個');
});

test('a YouTube channel that was renamed shows its new name, and its earlier uploads are still recognised', async t => {
  const {world, raw, db} = await setup(t), youtube = new YouTube(raw), names = async () => (await youtube.channels()).map(({name, handle, connected}) => [handle, name, connected]);
  await save(raw, 'youtube:UCbbbbbbbbbb', {access: 'b', refresh: 'b', expiresIn: 3600, id: 'UCbbbbbbbbbb', name: '舊名'});
  const add = (id, type, quality) => db.prepare("INSERT INTO downloadstarry_history (id, userId, type, quality, createdAt) VALUES (?, 'owner', ?, ?, 1)").bind(id, type, quality).run();
  await add('1', 'upload', 'YouTube（舊名）、Odysee'); await add('2', 'upload', 'YouTube'); await add('3', 'video', 'YouTube（舊名）'); await add('4', 'upload', 'YouTube（別的）');
  world.channel = {id: 'UCbbbbbbbbbb', snippet: {title: '微信、安利', customUrl: '@wechat'}};
  assert.deepEqual(await names(), [['@wechat', '微信、安利', true]]);
  assert.equal((await youtube.status({channel: 'UCbbbbbbbbbb'})).channelName, '微信、安利');
  assert.deepEqual((await db.prepare('SELECT quality FROM downloadstarry_history ORDER BY id').all()).results.map(({quality}) => quality), ['YouTube（微信 安利）、Odysee', 'YouTube', 'YouTube（舊名）', 'YouTube（別的）']);
  assert.equal((await read(raw, 'youtube:UCbbbbbbbbbb')).refresh, 'b', '授權不變');
  // 問不到或不是同一個頻道，就沿用原本的名稱，也不算中斷。
  world.channel = null;
  assert.deepEqual(await names(), [['@wechat', '微信、安利', true]]);
  world.channel = {id: 'UCaaaaaaaaaa', snippet: {title: '杜杜龍', customUrl: '@dudu'}};
  assert.deepEqual(await names(), [['@wechat', '微信、安利', true]]);
  // 中斷以後，帳號代碼也一起刪掉。
  await youtube.removeChannel({id: 'UCbbbbbbbbbb'});
  assert.deepEqual((await db.prepare("SELECT provider FROM downloadstarry_connections WHERE provider LIKE '%UCbbbbbbbbbb'").all()).results, []);
});

test('a revoked YouTube authorization shows as disconnected and never throws at the caller', async t => {
  const {world, raw} = await setup(t), youtube = new YouTube(raw);
  await save(raw, 'youtube', {access: 'old', refresh: 'gone', id: 'UCaaaaaaaaaa', name: '杜杜龍'});
  world.refused.add('gone');
  assert.deepEqual(await youtube.channels(), [{id: '', name: '杜杜龍', handle: '', connected: false}]);
  assert.equal((await youtube.status()).connected, false);
  assert.equal((await youtube.createSession({title: 'a'})).status, 401);
  assert.equal((await youtube.setPrivacy({videos: []})).stopped.status, 401);
  assert.equal((await new YouTube(raw).status({channel: 'UCunknown0000'})).connected, false);
});

test('YouTube: an uploaded video gets a new title, description and cover, and everything else stays', async t => {
  const {world, raw} = await setup(t), youtube = new YouTube(raw), cover = {image: new Uint8Array([1, 2]).buffer, mimeType: 'image/jpeg'};
  await save(raw, 'youtube', {access: 'a', expiresIn: 3600, id: 'UCaaaaaaaaaa', name: '杜杜龍'});
  const wanted = {id: 'v1', title: '新標題', description: '新說明', tags: ['健康', '安利'], recordingDate: '2024-12-10', cover}, puts = () => world.calls.filter(({path}) => path === 'PUT /youtube/v3/videos'), covers = () => world.asked('/thumbnails/set').length;
  const later = new Date(Date.now() + 86400000).toISOString();
  world.video = {id: 'v1', snippet: {title: '舊', description: '舊', categoryId: '27', defaultLanguage: 'zh-Hant', defaultAudioLanguage: 'zh'},
    status: {privacyStatus: 'private', publishAt: later, uploadStatus: 'processed', embeddable: false, license: 'youtube', publicStatsViewable: false, selfDeclaredMadeForKids: false, containsSyntheticMedia: true}};
  assert.deepEqual(await youtube.rewrite(wanted), {ok: true, note: ''});
  const [{body, query}] = puts();
  assert.equal(query.get('part'), 'snippet,recordingDetails');
  assert.deepEqual(body, {id: 'v1', snippet: {title: '新標題', description: '新說明', tags: ['健康', '安利'], categoryId: '27', defaultLanguage: 'zh-Hant', defaultAudioLanguage: 'zh'},
    // 誰看得到、預約時間、自己勾的「變造或合成內容」沒有要改，就整個不送，才不會被清掉。
    recordingDetails: {recordingDate: '2024-12-10T00:00:00Z'}});
  assert.equal(covers(), 1);

  // 內容已經一樣就不重送，只補封面：上次換到一半額度用完時，不會再花一次。
  world.video = {...world.video, snippet: {...body.snippet, tags: ['安利', '健康']}, recordingDetails: body.recordingDetails};
  assert.equal((await youtube.rewrite(wanted)).ok, true);
  assert.deepEqual([puts().length, covers()], [1, 2]);
  await youtube.rewrite({...wanted, cover: null});
  assert.deepEqual([puts().length, covers()], [1, 2]);

  world.coverRefused = [403, 'forbidden'];
  assert.match((await youtube.rewrite(wanted)).note, /電話驗證/);
  world.coverRefused = [429, 'uploadRateLimitExceeded'];
  assert.equal((await youtube.rewrite(wanted)).busy, true);
  world.coverRefused = [403, 'quotaExceeded'];
  assert.deepEqual([(await youtube.rewrite(wanted)).ok, (await youtube.rewrite(wanted)).status], [false, 403]);
  world.updateRefused = [403, 'forbidden'];
  assert.match((await youtube.rewrite({...wanted, title: 'x'})).refused, /不屬於/);
  world.updateRefused = [403, 'quotaExceeded'];
  assert.deepEqual([(await youtube.rewrite({...wanted, title: 'x'})).refused, (await youtube.rewrite({...wanted, title: 'x'})).status], [undefined, 403]);
  world.video = null;
  assert.match((await youtube.rewrite(wanted)).refused, /找不到/);
  await save(raw, 'youtube', {access: '', id: 'UCaaaaaaaaaa'});
  assert.equal((await youtube.rewrite(wanted)).status, 401);
});

test('YouTube: the fields the owner fixes for every video are filled without touching the title or anything else', async t => {
  const {world, raw} = await setup(t), youtube = new YouTube(raw), later = new Date(Date.now() + 86400000).toISOString();
  await save(raw, 'youtube', {access: 'a', expiresIn: 3600, id: 'UCaaaaaaaaaa', name: '杜杜龍'});
  const puts = () => world.calls.filter(({path}) => path === 'PUT /youtube/v3/videos'), snippet = {title: '標題', description: '說明', tags: ['健康'], categoryId: '22', defaultLanguage: 'zh-TW'};
  world.video = {id: 'v1', snippet, status: {privacyStatus: 'unlisted', publishAt: later, embeddable: true, license: 'youtube', publicStatsViewable: true, selfDeclaredMadeForKids: false}, recordingDetails: {recordingDate: '2024-12-10T00:00:00Z'}};
  assert.equal((await youtube.rewrite({id: 'v1', fixed: {audio: 'zh-CN', language: '', category: '27', paid: 'no', license: '', embed: ''}})).ok, true);
  const [{body, query}] = puts();
  assert.equal(query.get('part'), 'snippet,paidProductPlacementDetails');
  assert.deepEqual(body, {id: 'v1', snippet: {...snippet, categoryId: '27', defaultAudioLanguage: 'zh-CN'}, paidProductPlacementDetails: {hasPaidProductPlacement: false}});
  // 授權和嵌入要連同原本的瀏覽權限與預約時間一起送；AI 聲明 YouTube 讀不到，由呼叫的人告訴它。
  await youtube.rewrite({id: 'v1', containsSyntheticMedia: true, fixed: {license: 'creativeCommon', embed: 'no'}});
  assert.deepEqual(puts()[1].body, {id: 'v1', status: {privacyStatus: 'unlisted', publishAt: later, embeddable: false, license: 'creativeCommon', publicStatsViewable: true, selfDeclaredMadeForKids: false, containsSyntheticMedia: true}});
  // 已經一樣、或沒有指定：不送，也不花額度。
  world.video = {...world.video, snippet: body.snippet, paidProductPlacementDetails: {hasPaidProductPlacement: true}};
  await youtube.rewrite({id: 'v1', fixed: {audio: 'zh-CN', category: '27', paid: 'yes', license: 'youtube', embed: 'yes'}});
  await youtube.rewrite({id: 'v1', fixed: {}});
  assert.equal(puts().length, 2);
});

test('Gan Jing World: login uses PKCE and whichever address the approved app has', async t => {
  const {world, call, login, post, env} = await setup(t), app = {appId: '191376012120988145', appSecret: 's'.repeat(20)};
  assert.deepEqual(await (await call('/api/platforms/gjw')).json(), {appId: '', approved: false});
  assert.deepEqual(await (await post('/api/platforms/gjw', app)).json(), {appId: app.appId, approved: false});
  const refused = await post('/api/platforms/gjw/login');
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /還沒核准/);
  assert.equal((await post('/api/platforms/gjw/login', {}, {user: 'member'})).status, 403);

  const former = 'https://sync.starry.phd/api/auth/gjw/callback', own = `${ORIGIN}/auth/gjw`;
  for (const redirect of [former, own]) {
    world.approved.add(redirect);
    const {sent, target} = await login('/api/platforms/gjw/login', {from: 'gjw', code: 'g'});
    assert.equal(sent.get('redirect_uri'), redirect);
    assert.equal(target.href, `${ORIGIN}/settings?gjw=ok#platforms`);
    assert.deepEqual([world.gjwLogin.redirect_uri, world.gjwLogin.client_id, world.gjwLogin.client_secret, world.gjwLogin.code], [redirect, app.appId, app.appSecret, 'g']);
    assert.equal(createHash('sha256').update(world.gjwLogin.code_verifier).digest('base64url'), sent.get('code_challenge'));
  }
  const {gjw} = await (await call('/api/platforms')).json();
  assert.deepEqual(gjw, {connected: true, name: '安利君', channel: 'p1', playlists: true});
  world.offline = true;
  assert.equal((await env.PLATFORMS.gjwApp()).approved, null, '一時連不上不能說沒通過');
});

test('Gan Jing World: the renewed refresh token replaces the used one', async t => {
  const {raw, world} = await setup(t), platforms = new Platforms(raw);
  await save(raw, 'gjw-app', {access: 'secret', id: '7'});
  await save(raw, 'gjw', {access: 'old', refresh: 'gjw-refresh-1', id: 'p1', name: '安利君'});
  assert.equal(await platforms.gjwToken(), 'gjw-upload');
  assert.deepEqual(world.asked('/oauth2/refresh')[0].body, {grant_type: 'refresh_token', refresh_token: 'gjw-refresh-1', client_id: '7'});
  assert.equal(world.asked('/media/token')[0].auth, 'gjw-2');
  assert.deepEqual(await read(raw, 'gjw').then(({refresh, id}) => [refresh, id]), ['gjw-refresh-2', 'p1']);
});

test('Gan Jing World: a video is created with its cover, and its privacy can be changed later', async t => {
  const {raw, world} = await setup(t), platforms = new Platforms(raw), cover = {image: new Uint8Array([1, 2]).buffer, mimeType: 'image/jpeg'};
  await save(raw, 'gjw', {access: 'gjw-1', expiresIn: 3600, id: 'p1'});
  const made = await platforms.createGjw({title: '農場', description: '說明', privacy: 'unlisted', cover});
  assert.deepEqual([made.ok, made.contentId, made.channelId], [true, 'v1', 'p1']);
  assert.match(made.uploadId, /^[0-9a-f]{32}$/);
  assert.deepEqual(world.asked('/content/create')[0].body, {type: 'Video', title: '農場', description: '說明', category_id: 'cat13', lang: 'zh-TW', visibility: 'unlisted',
    poster_url: 'https://i.test/672.webp', poster_hd_url: 'https://i.test/origin.jpg', made_for_kids: false, user_made_for_kids: false, auto_caption_flag: true, comment_disabled: true});
  assert.deepEqual(world.asked('/media/upload/id')[0].body, {content_id: 'v1', upload_id: made.uploadId, type: 'TUS'});
  const draft = await platforms.createGjw({title: 'a', privacy: 'private', cover});
  assert.deepEqual([draft.record.visibility, draft.record.mode], ['private', 'draft']);

  assert.deepEqual(await platforms.setGjwPrivacy({id: 'v1', record: draft.record, privacy: 'unlisted'}), {ok: true});
  assert.deepEqual([world.calls.at(-1).body.mode, world.calls.at(-1).body.visibility, world.calls.at(-1).body.title], ['ready', 'unlisted', 'a']);
  // 以前上傳的資料沒有關留言的欄位，改瀏覽權限時也一起關。
  const {comment_disabled: closed, ...before} = made.record;
  await platforms.setGjwPrivacy({id: 'v1', record: before, privacy: 'unlisted'});
  assert.deepEqual([closed, world.calls.at(-1).body.comment_disabled], [true, true]);
  // 換標題與說明：整份送回，只有要改的不同；沒有換封面時用原本的。
  const next = await platforms.rewriteGjw({id: 'v1', record: made.record, privacy: 'private', title: '新標題', description: '新說明', cover: null}), sent = world.calls.at(-1).body;
  assert.deepEqual([next.ok, next.record], [true, {...made.record, title: '新標題', description: '新說明'}]);
  assert.deepEqual(sent, {...made.record, id: 'v1', title: '新標題', description: '新說明', visibility: 'private', comment_disabled: true});
  // 以前沒有保存完整資料的，有封面就能重新組一份；沒有封面不可以送，原本的會被清掉。
  const rebuilt = await platforms.rewriteGjw({id: 'v1', record: null, privacy: 'unlisted', title: 'a', description: 'b', cover});
  assert.deepEqual(rebuilt.record, {...made.record, title: 'a', description: 'b'});
  const count = world.calls.length;
  assert.match((await platforms.rewriteGjw({id: 'v1', record: null, privacy: 'unlisted', title: 'a', cover: null})).refused, /封面/);
  assert.equal(world.calls.length, count);

  world.update = 205005; // 錯誤藏在 HTTP 200 裡
  assert.equal((await platforms.setGjwPrivacy({id: 'v1', record: made.record, privacy: 'private'})).ok, false);
  assert.equal((await platforms.rewriteGjw({id: 'v1', record: made.record, privacy: 'private', title: 'a', cover: null})).ok, false);
  world.inactive = true;
  assert.match((await platforms.createGjw({title: 'a', privacy: 'private', cover})).error, /還沒通過審核/);
  await save(raw, 'gjw', {access: '', id: 'p1'});
  assert.match((await platforms.createGjw({title: 'a', privacy: 'private', cover})).error, /授權已過期/);
  assert.equal((await platforms.rewriteGjw({id: 'v1', record: made.record, privacy: 'private', title: 'a', cover: null})).status, 401);
});

test('Gan Jing World: playlists are found by name on any page, or made once', async t => {
  const {raw, world} = await setup(t), platforms = new Platforms(raw), add = (title = '紐崔萊') => platforms.addGjwPlaylist({contentId: 'v1', playlist: {title, privacy: 'unlisted'}});
  await save(raw, 'gjw', {access: 'gjw-1', expiresIn: 3600, id: 'p1'});
  world.lists = {'': {list: [{id: 'l1', name: '雅芝'}], start_key: 'K'}, K: {list: [{id: 'l2', name: '紐崔萊'}]}};
  assert.deepEqual(await add(), {ok: true});
  assert.deepEqual(world.asked('/playlist/assign')[0].body, {content_id: 'v1', list: [{id: 'l2', added: true}]});
  assert.equal(world.asked('/playlist/create').length, 0);
  assert.deepEqual(await add('長'.repeat(120)), {ok: true});
  assert.deepEqual(world.asked('/playlist/create')[0].body, {owner_id: 'p1', type: 'Created', name: '長'.repeat(100), visibility: 'unlisted'});
  world.assign = 205005;
  assert.deepEqual(await add(), {ok: false, missingScope: false});
  world.noScope = true;
  assert.deepEqual(await add(), {ok: false, missingScope: true});
  assert.equal((await platforms.status()).gjw.playlists, false);
});

test('Odysee: only a token that is signed in is saved, and the chosen channel is remembered', async t => {
  const {call, post, env} = await setup(t), path = '/api/platforms/odysee';
  const wrong = await post(path, {token: 'x'.repeat(30)});
  assert.equal(wrong.status, 422);
  assert.match((await wrong.json()).error, /沒有登入 Odysee/);
  assert.deepEqual(await env.PLATFORMS.connectOdysee({token: 'good'}), {ok: true, channel: {id: 'c1', name: '安利'}, channels: [{id: 'c1', name: '安利'}, {id: 'c2', name: '@b'}]});
  assert.equal((await post(path, {channelId: 'c2'})).status, 200);
  assert.equal((await post(path, {channelId: 'c9'})).status, 400);
  assert.deepEqual(await env.PLATFORMS.odyseeTarget(), {token: 'good', channelId: 'c2'});
  assert.equal((await env.PLATFORMS.connectOdysee({token: 'good'})).channel.id, 'c2', '重新連接時沿用原本的頻道');
  assert.equal((await (await call(path)).json()).channel, 'c2');
  await call(path, {method: 'DELETE'});
  assert.equal(await env.PLATFORMS.odyseeTarget(), null);
});

test('the TikHub key is kept and forgotten', async t => {
  const {raw} = await setup(t), platforms = new Platforms(raw);
  assert.equal(await platforms.tikhubKey(), '');
  await platforms.saveTikhub({key: 'tikhub-key-1234'});
  assert.equal(await platforms.tikhubKey(), 'tikhub-key-1234');
  await platforms.removeTikhub();
  assert.equal(await platforms.tikhubKey(), '');
});

// ---------- 從繁星共振搬家 ----------

/** 繁星共振那一端：內部呼叫，方法名稱和搬家後的相同。 */
function former(change = {}) {
  const rows = [
    {provider: 'youtube', id: 'UCaaaaaaaaaa', name: '杜杜龍', access: 'x', refresh: 'main'}, {provider: 'gdrive', id: '', name: 'me@example.test', access: 'x', refresh: 'drive'},
    {provider: 'gjw', id: 'p0', name: '舊頻道', access: 'x', refresh: ''}, {provider: 'odysee', id: 'c2', name: '@b', access: 'good', refresh: ''}, {provider: 'tikhub', id: '', name: '…1234', access: 'tikhub-1234', refresh: ''},
  ];
  return {
    YOUTUBE: {channels: async () => [{id: '', name: '杜杜龍', connected: true}], status: async () => ({connected: true, channelName: '共振'})},
    PLATFORMS: {handover: async () => ({google: {id: '42-abc.apps', secret: 'google-secret'}, app: {id: '7', secret: 'app-secret'}, rows}), tikhubKey: async () => 'tikhub-1234', driveToken: async () => 'former-token', ...change},
  };
}
const ask = db => db.exec("INSERT INTO downloadstarry_connections (provider, accountId) VALUES ('moved', 'asked') ON CONFLICT(provider) DO UPDATE SET accountId = 'asked'");

test('moving: nothing changes until it is asked for, then every connection is proven before switching', async t => {
  const {world, db, raw, env, row, post} = await setup(t, former());
  await moveIn(raw);
  assert.equal(await env.PLATFORMS.driveToken(), 'former-token');
  assert.equal(await row('moved'), null);
  assert.deepEqual(await (await post('/api/platforms/gjw/login')).json(), {url: 'https://sync.starry.phd/'});

  ask(db);
  await moveIn(raw);
  assert.equal((await row('moved')).accountId, 'yes');
  const {good, ...rest} = JSON.parse((await row('moved')).accountName);
  assert.deepEqual([good.sort(), rest], [['gdrive', 'odysee', 'tikhub', 'youtube'], {bad: [], waiting: ['gjw']}]);
  assert.equal(await env.PLATFORMS.driveToken(), 'fresh-drive', '用自己換來的權杖');
  assert.equal((await env.YOUTUBE.status()).channelName, '杜杜龍');
  assert.equal(await env.PLATFORMS.tikhubKey(), 'tikhub-1234');
  assert.deepEqual(await env.PLATFORMS.odyseeTarget(), {token: 'good', channelId: 'c2'});
  assert.equal((await read(raw, 'gjw-app')).access, 'app-secret');
  assert.doesNotMatch(JSON.stringify(await db.prepare('SELECT * FROM downloadstarry_connections').all()), /google-secret|app-secret|tikhub-1234|"good"/);

  const before = world.calls.length;
  await moveIn(raw);
  assert.equal(world.calls.length, before, '搬過就不再搬');
  // 要切回去只要改這一筆，一分鐘內生效。
  db.exec("UPDATE downloadstarry_connections SET accountId = 'no' WHERE provider = 'moved'");
  t.mock.timers.enable({apis: ['Date'], now: Date.now() + 61000});
  assert.equal(await env.PLATFORMS.driveToken(), 'former-token');
});

test('moving: a connection that fails keeps everything on the former side and does not retry by itself', async t => {
  const {world, db, raw, env, row} = await setup(t, former());
  world.refused.add('drive');
  ask(db);
  await moveIn(raw);
  assert.equal((await row('moved')).accountId, 'failed');
  assert.deepEqual(JSON.parse((await row('moved')).accountName).bad, ['gdrive']);
  assert.equal(await env.PLATFORMS.driveToken(), 'former-token');
  const before = world.calls.length;
  await moveIn(raw);
  assert.equal(world.calls.length, before);
});

test('moving: an unreachable former side changes nothing', async t => {
  const {db, raw, env, row} = await setup(t, former({handover: async () => { throw new Error('no such method'); }}));
  ask(db);
  await moveIn(raw);
  assert.equal((await row('moved')).accountId, 'failed');
  assert.equal(await env.PLATFORMS.driveToken(), 'former-token');
});

// ---------- YouTube API ----------

const answers = (t, ...replies) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    calls.push({url: new URL(url), query: new URL(url).searchParams, method: init.method || 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body, headers: new Headers(init.headers)});
    return replies[calls.length - 1] || Response.json({});
  });
  return calls;
};

test('uploads are private unless another privacy is chosen, and a schedule stays private', () => {
  assert.equal(api.buildUpload({title: 'a'}).body.status.privacyStatus, 'private');
  assert.equal(api.buildUpload({title: 'a', privacy: 'unlisted'}).body.status.privacyStatus, 'unlisted');
  const {status} = api.buildUpload({title: 'a', privacy: 'public', publishAt: '2027-01-01T00:00:00Z'}).body;
  assert.deepEqual([status.privacyStatus, status.publishAt], ['private', '2027-01-01T00:00:00Z']);
  const {body, query} = api.buildUpload({title: 'a', recordingDate: '2026-12-01', containsSyntheticMedia: true});
  assert.equal(body.recordingDetails.recordingDate, '2026-12-01T00:00:00Z');
  assert.equal(body.status.containsSyntheticMedia, true);
  assert.deepEqual([query.get('part'), query.get('notifySubscribers')], ['snippet,status,recordingDetails', 'false']);
  assert.equal(api.buildUpload({title: 'a'}).body.status.containsSyntheticMedia, false);
  const fixed = api.buildUpload({title: 'a', fixed: {audio: 'yue', language: 'zh-CN', category: '27', paid: 'yes', license: 'creativeCommon', embed: 'no'}});
  assert.deepEqual([fixed.body.snippet.defaultAudioLanguage, fixed.body.snippet.defaultLanguage, fixed.body.snippet.categoryId, fixed.body.paidProductPlacementDetails, fixed.body.status.license, fixed.body.status.embeddable, fixed.query.get('part')],
    ['yue', 'zh-CN', '27', {hasPaidProductPlacement: true}, 'creativeCommon', false, 'snippet,status,paidProductPlacementDetails']);
  assert.equal('paidProductPlacementDetails' in body, false); // 沒有指定就讓它空著，不替擁有者聲明
});

test('an upload declares the file, and a refusal keeps its status and reason', async t => {
  const calls = answers(t, new Response(null, {headers: {Location: 'https://upload.test/1'}}), new Response('quotaExceeded', {status: 403}), new Response(null));
  assert.deepEqual(await api.startUpload('tok', {title: 'a', fileSize: 9, mimeType: 'video/webm'}), {ok: true, uploadUrl: 'https://upload.test/1'});
  assert.deepEqual([calls[0].headers.get('X-Upload-Content-Length'), calls[0].headers.get('X-Upload-Content-Type'), calls[0].headers.get('Authorization')], ['9', 'video/webm', 'Bearer tok']);
  assert.deepEqual(await api.startUpload('tok', {title: 'a', fileSize: 9}), {ok: false, status: 403, error: 'quotaExceeded'});
  assert.equal((await api.startUpload('tok', {title: 'a', fileSize: 9})).ok, false);
});

test('all playlist pages are read, and a failure is not an empty list', async t => {
  const calls = answers(t, Response.json({items: [{id: 'PL1', snippet: {title: '旅行'}, status: {privacyStatus: 'public'}}], nextPageToken: 'next'}), Response.json({items: [{id: 'PL2', snippet: {title: '家人'}}]}), new Response('no', {status: 403}));
  assert.deepEqual(await api.listPlaylists('tok'), [{id: 'PL1', title: '旅行', privacy: 'public'}, {id: 'PL2', title: '家人', privacy: ''}]);
  assert.equal(calls[1].query.get('pageToken'), 'next');
  await assert.rejects(api.listPlaylists('tok'), /403/);
});

test('playlists: create, add on top, and fall back to the end when YouTube sorts it', async t => {
  const calls = answers(t, Response.json({id: 'PL9', snippet: {title: '健康'}}), new Response('{"reason":"manualSortRequired"}', {status: 400}), Response.json({}), new Response('playlistNotFound', {status: 404}));
  assert.deepEqual(await api.insertPlaylist('tok', '健康', 'unlisted'), {ok: true, playlist: {id: 'PL9', title: '健康', privacy: 'unlisted'}});
  assert.deepEqual(calls[0].body, {snippet: {title: '健康'}, status: {privacyStatus: 'unlisted'}});
  assert.deepEqual(await api.insertPlaylistItem('tok', 'PL1', 'vid', true), {ok: true});
  assert.deepEqual(calls.slice(1, 3).map(({body}) => body.snippet.position), [0, undefined]);
  assert.deepEqual(calls[1].body.snippet.resourceId, {kind: 'youtube#video', videoId: 'vid'});
  assert.equal((await api.insertPlaylistItem('tok', 'PL1', 'vid')).status, 404);
});

test('a video already in the playlist is recognised', async t => {
  const calls = answers(t, Response.json({items: [{id: 'x'}]}), Response.json({items: []}), new Response('no', {status: 500}));
  assert.deepEqual([await api.inPlaylist('tok', 'PL1', 'v1'), await api.inPlaylist('tok', 'PL1', 'v1'), (await api.inPlaylist('tok', 'PL1', 'v1')).status], [true, false, 500]); // 查不到不等於不在裡面
  assert.deepEqual([calls[0].query.get('playlistId'), calls[0].query.get('videoId')], ['PL1', 'v1']);
});

test('renaming a playlist keeps its description, and a deleted one is left alone', async t => {
  const calls = answers(t, Response.json({items: [{id: 'PL1', snippet: {title: '舊', description: '說明', defaultLanguage: 'zh-TW'}}]}), Response.json({}), Response.json({items: []}), new Response('quotaExceeded', {status: 403}));
  assert.deepEqual([await api.renamePlaylist('tok', 'PL1', '新'), await api.renamePlaylist('tok', 'PL2', '新'), (await api.renamePlaylist('tok', 'PL1', '新')).status], [{ok: true}, {ok: true}, 403]);
  assert.deepEqual(calls[1].body, {id: 'PL1', snippet: {title: '新', description: '說明', defaultLanguage: 'zh-TW'}});
});

test('taking a video out of a playlist removes only its entries there', async t => {
  const calls = answers(t, Response.json({items: [{id: 'i1'}, {id: 'i2'}]}), new Response(null, {status: 204}), new Response('gone', {status: 404}), Response.json({items: []}), new Response('playlistNotFound', {status: 404}), Response.json({items: [{id: 'i3'}]}), new Response('quotaExceeded', {status: 403}));
  const leave = () => api.removePlaylistItem('tok', 'PL1', 'v1');
  assert.deepEqual([await leave(), await leave(), await leave()], [{ok: true}, {ok: true}, {ok: true}]);
  assert.deepEqual(await leave(), {ok: false, status: 403, error: 'quotaExceeded'});
  assert.deepEqual(calls.slice(0, 3).map(({query}) => [query.get('playlistId'), query.get('videoId'), query.get('id')]), [['PL1', 'v1', null], [null, null, 'i1'], [null, null, 'i2']]);
});

test('every YouTube call is counted, and what is left today can be read', async t => {
  api.takeSpent();
  const world = outside(t), {raw, env, db, call} = await setup(t);
  void world; void call;
  await save(raw, 'youtube', {access: 'a', refresh: 'r', id: 'UCaaaaaaaaaa', name: '杜杜龍', expiresIn: 3600});
  await db.prepare("INSERT INTO downloadstarry_connections (provider, accountId, accountName, updatedAt) VALUES ('moved', 'yes', '', 1)").run();
  const used = async () => Object.fromEntries((await db.prepare('SELECT name, used FROM downloadstarry_quota WHERE day = ?').bind(quotaDay()).all()).results.map(row => [row.name, row.used]));
  await env.YOUTUBE.createSession({fileSize: 1, title: 'a', description: ''});
  await env.YOUTUBE.status();
  await env.YOUTUBE.setThumbnail({videoId: 'v', image: new Uint8Array(1), mimeType: 'image/jpeg'});
  assert.deepEqual(await used(), {uploads: 1, units: 51, 'uploads/': 1, 'units/': 51}, '合計一份，頻道一份');
  assert.deepEqual([quotaDay(Date.parse('2026-12-25T07:59:00Z')), quotaDay(Date.parse('2026-12-25T08:01:00Z'))], ['2026-12-24', '2026-12-25'], '台灣時間下午 4 點換日');
  await db.prepare("UPDATE downloadstarry_quota SET used = used + 40 WHERE name = 'uploads'").run();
  const read = async () => (await (await import('../worker/quota.js')).readQuota(env, {id: 'u'})).json();
  let quota = await read();
  assert.deepEqual([quota.youtube.left, quota.youtube.uploads, quota.youtube.units, quota.gjw.limit, quota.odysee.balance], [59, {used: 41, limit: 100}, {used: 51, limit: 10000}, null, null]);
  assert.deepEqual([quota.youtube.rules, quota.youtube.channels], [{all: {units: 50, uploads: 50}, channels: {}}, {'': {units: 51, uploads: 1}}], '自動作業預設只用一半');
  await db.prepare("UPDATE downloadstarry_quota SET used = 9000 WHERE name = 'units'").run();
  assert.equal((await read()).youtube.left, 9, '點數先用完');

  // YouTube 說用完了，就是 0；拒絕的只算 1 點；沒有花費的不寫資料庫。
  answers(t, new Response('{"reason":"uploadRateLimitExceeded"}', {status: 429}));
  await api.setThumbnail('tok', 'v', new Uint8Array(1), 'image/jpeg');
  await keepSpent(env);
  assert.equal((await used()).units, 9001);
  answers(t, new Response('{"reason":"quotaExceeded"}', {status: 403}));
  await api.insertPlaylist('tok', '健康', 'unlisted');
  await keepSpent(env); await keepSpent(env);
  quota = await read();
  assert.deepEqual([quota.youtube.left, quota.youtube.units.used, quota.youtube.resetAt > Date.now()], [0, 10000, true]);
});

test('earlier uploads are listed page by page', async t => {
  const calls = answers(t, Response.json({items: [{snippet: {title: '農場', description: '原發布時間', resourceId: {videoId: 'v1'}}}], nextPageToken: 'n2'}), new Response('playlistNotFound', {status: 404}));
  assert.deepEqual(await api.listUploads('tok', 'UCabc', 'n1'), {items: [{id: 'v1', title: '農場', description: '原發布時間'}], next: 'n2'});
  assert.deepEqual([calls[0].query.get('playlistId'), calls[0].query.get('pageToken')], ['UUabc', 'n1']);
  assert.deepEqual(await api.listUploads('tok', 'UCabc'), {items: [], next: ''});
});

test('a custom cover is sent as raw image bytes', async t => {
  const image = new Uint8Array([1, 2, 3]).buffer, calls = answers(t, Response.json({}), new Response('forbidden', {status: 403}));
  assert.deepEqual(await api.setThumbnail('tok', 'vid', image, 'image/jpeg'), {ok: true});
  assert.match(calls[0].url.href, /thumbnails\/set\?videoId=vid&uploadType=media$/);
  assert.deepEqual([calls[0].headers.get('Content-Type'), calls[0].body], ['image/jpeg', image]);
  assert.equal((await api.setThumbnail('tok', 'vid', image, 'image/jpeg')).status, 403);
});

test('changing privacy keeps the other settings, drops a schedule and remembers the old state', async t => {
  const items = [{id: 'a', status: {privacyStatus: 'unlisted', embeddable: false, license: 'youtube', selfDeclaredMadeForKids: false, uploadStatus: 'processed'}}, {id: 'b', status: {privacyStatus: 'private'}},
    {id: 'c', status: {privacyStatus: 'private', publishAt: '2099-01-01T00:00:00Z'}}, {id: 'other', status: {privacyStatus: 'public'}}];
  const calls = answers(t, Response.json({items}), Response.json({}), Response.json({}), new Response('{"reason":"forbidden"}', {status: 403}));
  const result = await api.changePrivacy('tok', ['a', 'b', 'c', 'other', 'gone'].map(id => ({id, privacy: 'private'})));
  assert.deepEqual(result.changed, {a: 'unlisted', b: 'private', c: 'private'});
  assert.deepEqual(Object.keys(result.refused), ['other', 'gone']);
  assert.deepEqual(calls.slice(1).map(({body}) => body.id), ['a', 'c', 'other'], '本來就是私人的不花額度');
  assert.deepEqual(calls[1].body.status, {privacyStatus: 'private', embeddable: false, license: 'youtube', selfDeclaredMadeForKids: false});
  assert.equal('publishAt' in calls[2].body.status, false);
});

test('changing privacy stops when the quota runs out, and reports what was already done', async t => {
  const calls = answers(t, Response.json({items: ['a', 'b', 'c'].map(id => ({id, status: {privacyStatus: 'unlisted'}}))}), Response.json({}), new Response('{"reason":"quotaExceeded"}', {status: 403}));
  const result = await api.changePrivacy('tok', ['a', 'b', 'c'].map(id => ({id, privacy: 'private'})));
  assert.deepEqual([result.changed, result.refused, result.stopped.status, calls.length], [{a: 'unlisted'}, {}, 403, 3]);
});
