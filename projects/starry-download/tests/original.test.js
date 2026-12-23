import assert from 'node:assert/strict';
import test from 'node:test';
import {sha256} from '../worker/http.js';
import {combine} from '../worker/original.js';
import {handle} from '../worker/router.js';
import {createD1} from './d1.js';

const SHARE = 'https://weixin.qq.com/sph/AAes3OFGNS';
const WEB = {
  title: '農場', platform: 'WeChat', channel: '安利', resolution: '576×1024・H.264・621 kbps・5 MB', duration: null, qualities: [], published_at: '2026-08-13T07:00:01+08:00',
  fields: [{key: 'feedInfo.likeCountFmt', label: '讚', value: '9'}, {key: 'versions.0', label: '採用的畫質', value: '網頁版'}], youtube: {title: '農場', notes: `原始連結：${SHARE}`},
};
const APP = {...WEB, resolution: '1080×1920・H.264・6000 kbps・50 MB', duration: 61, fields: [{key: 'versions.0', label: '採用的畫質', value: 'App 版'}], youtube: {title: '農場', notes: ''}};

async function ask(t, body, {user = 'owner', key = 'key', tikhub, web = WEB, app = APP, later = []} = {}) {
  t.mock.method(console, 'error', () => {});
  const asked = [], calls = [], background = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(JSON.parse(init.body));
    return tikhub?.() ?? Response.json({code: 200, params: calls[0], data: {objects: [{id: 1, createtime: 1786575601, contact: {nickname: '安利'}, objectDesc: {description: '農場', mediaType: 4,
      media: [{url: 'https://finder.video.qq.com/a?encfilekey=K&X-snsvideoflag=xWT111', urlToken: '&token=T', decodeKey: 7, mediaType: 4, spec: [{fileFormat: 'xWT112'}]}]}}]}});
  });
  const db = createD1();
  db.exec("CREATE TABLE users (id TEXT, primaryEmail TEXT, status TEXT); CREATE TABLE profiles (userId TEXT, name TEXT, avatar TEXT, googleAvatar TEXT); INSERT INTO users VALUES ('owner', 'yukidu@gmail.com', 'active'), ('member', 'm@example.com', 'active')");
  const env = {
    AUTH_PASSWORD: 'p'.repeat(30), STARRY_ID_DB: db, PLATFORMS: {tikhubKey: async () => key},
    DOWNLOADER: {getByName: () => ({fetch: async request => {
      const {url} = await request.json();
      asked.push(url);
      const info = url.startsWith('https://weixin') ? web : typeof app === 'function' ? app(url) : app;
      return info.error ? Response.json(info, {status: 502}) : Response.json(info);
    }})},
  };
  const context = {waitUntil: task => background.push(task)};
  const call = (path, init) => handle(new Request(`https://download.starry.phd${path}`, init), env, context);
  await call('/api/reports', {method: 'POST', body: JSON.stringify({url: 'https://x.com/a'})}); // 建立資料表
  await db.prepare('INSERT INTO downloadstarry_sessions VALUES (?, ?, ?, ?)').bind(await sha256(user.padEnd(40, '0')), user, Date.now() + 60000, 0).run();
  const send = async next => {
    const response = await call('/api/info', {method: 'POST', headers: {Cookie: `downloadstarry_session=${user.padEnd(40, '0')}`}, body: JSON.stringify(next)});
    await Promise.all(background);
    return response;
  };
  const response = await send(body);
  const next = [];
  for (const step of later) next.push(await (await send(typeof step === 'function' ? await step(db) : step)).json());
  const saved = (await db.prepare('SELECT url, data FROM downloadstarry_video_details').all()).results;
  return {status: response.status, info: await response.json(), asked, calls, saved, next, db};
}

test('a share link gets the app version, with every field of the web version', async t => {
  const {info, asked, calls, saved} = await ask(t, {url: `${SHARE}?from=x`, original: 'pay'});
  assert.deepEqual(calls, [{share_url: SHARE, raw: true}]);
  assert.equal(info.resolution, APP.resolution);
  assert.equal(info.duration, 61);
  assert.match(info.source, /^https:\/\/finder\.video\.qq\.com\/a\?.+&token=T#key=7&/);
  assert.ok(asked.includes(info.source));
  assert.deepEqual(info.fields.map(({value}) => value), ['9', 'App 版']);
  assert.match(info.youtube.notes, /原始連結/);
  // 帶授權的下載網址不能存進資料庫。
  assert.equal(saved[0].url, SHARE);
  assert.doesNotMatch(JSON.stringify(saved), /encfilekey|token=/);
});

test('the same video is not paid for twice while its link still works', async t => {
  const OTHER = {url: 'https://weixin.qq.com/sph/Another123', original: true};
  const AGAIN = {...OTHER, original: 'pay'}, old = [];
  let problem = '';
  const {info, calls, next, saved} = await ask(t, {url: SHARE, original: 'pay'}, {
    app: () => problem && !old.length ? {error: problem} : APP,
    later: [{url: SHARE, original: true}, OTHER, () => { problem = '暫時讀不到最高畫質，請稍後再試'; return OTHER; }, () => { problem = '這支影片的下載網址已經過期，請重新抓取一次'; return OTHER; }, AGAIN,
      () => { old.push(1); return OTHER; }],
  });
  assert.equal(info.original_charged, true);
  // 同一個連結、另一個分享連結、暫時連不上、失效、同意再付一次、之後又能用
  assert.deepEqual(next.map(item => item.original_charged), [false, false, undefined, undefined, undefined, false]);
  assert.deepEqual(next.map(item => item.original_price), [undefined, undefined, undefined, 0.01, undefined, undefined]);
  assert.deepEqual([next[0].source, next[1].source, next[1].resolution], [info.source, info.source, APP.resolution]);
  assert.match(next[2].original_error, /暫時讀不到/);
  assert.match(next[3].original_error, /過期/);
  assert.deepEqual(calls.map(call => call.share_url), [SHARE, OTHER.url]); // 只有第一次，和擁有者同意的那一次
  assert.doesNotMatch(JSON.stringify(saved), /encfilekey|token=/);
});

test('videos of a synced account use the link their list came with', async t => {
  let expired = false;
  const link = 'https://finder.video.qq.com/s?encfilekey=S&token=T#key=7';
  const {calls, next} = await ask(t, {url: 'https://x.com/a', original: true}, {
    app: url => url === link && expired ? {error: '這支影片的下載網址已經過期，請重新抓取一次'} : APP,
    later: [async db => {
      await db.prepare("INSERT INTO downloadstarry_sync_sources (id, userId, channelId, username, name, settings, createdAt) VALUES ('s', 'owner', 'c', 'u', '安利', '{}', 0)").run();
      await db.prepare("INSERT INTO downloadstarry_sync_videos (sourceId, videoId, publishedAt) VALUES ('s', 'v', ?)").bind(Date.parse(WEB.published_at) / 1000).run();
      await db.prepare("INSERT INTO downloadstarry_sync_links VALUES ('s', 'v', ?, 1)").bind(link).run();
      return {url: SHARE, original: true};
    }, async db => {
      expired = true;
      await db.prepare("INSERT INTO downloadstarry_sync_files (sourceId, videoId, fileId) VALUES ('s', 'v', 'drive')").run();
      return {url: 'https://weixin.qq.com/sph/Another123', original: true};
    }],
  });
  assert.equal(calls.length, 0);
  assert.deepEqual([next[0].source, next[0].original_charged], [link, false]);
  assert.deepEqual([next[1].source, next[1].original_price], [undefined, 0.01]);
});

test('a paid answer that could not be read is used again', async t => {
  let busy = true;
  const {info, calls, next} = await ask(t, {url: SHARE, original: 'pay'}, {
    app: () => busy ? {error: '暫時讀不到最高畫質，請稍後再試'} : APP, later: [() => { busy = false; return {url: SHARE, original: true}; }],
  });
  assert.match(info.original_error, /最高畫質/);
  assert.deepEqual([calls.length, next[0].original_charged, next[0].resolution], [1, false, APP.resolution]);
});

test('a different video published at the same second is not mixed up', async t => {
  const other = {...WEB, youtube: {...WEB.youtube, title: '另一支'}};
  const web = {...WEB};
  const {calls, next} = await ask(t, {url: SHARE, original: 'pay'}, {web, later: [() => { Object.assign(web, other); return {url: 'https://weixin.qq.com/sph/Another123', original: true}; }]});
  assert.equal(calls.length, 1);
  assert.equal(next[0].original_price, 0.01);
});

test('nothing is paid for before the owner has seen the price and agreed', async t => {
  for (const original of [true, 'again', 'yes', 1]) assert.equal((await ask(t, {url: SHARE, original})).calls.length, 0);
  const {status, info} = await ask(t, {url: SHARE, original: true});
  assert.deepEqual([status, info.resolution, info.original_price], [200, WEB.resolution, 0.01]);
  assert.match(info.original_error, /還沒抓過最高畫質/);
  const unread = await ask(t, {url: SHARE, original: true}, {web: {error: '騰訊元寶登入已過期'}});
  assert.deepEqual([unread.status, unread.info.code, unread.info.original_price, unread.calls.length], [402, 'PAYMENT', 0.01, 0]);
});

test('TikHub is only paid for when the owner asks', async t => {
  for (const [body, options] of [
    [{url: SHARE}, {}], [{url: SHARE, original: 'pay'}, {user: 'member'}], [{url: SHARE, original: 'pay'}, {key: ''}], [{url: 'https://x.com/a', original: 'pay'}, {}],
  ]) {
    const {info, calls} = await ask(t, body, options);
    assert.equal(calls.length, 0);
    assert.equal(info.source, undefined);
  }
});

test('the web version still works when TikHub does not', async t => {
  const {info, status} = await ask(t, {url: SHARE, original: 'pay'}, {tikhub: () => new Response('{}', {status: 402})});
  assert.equal(status, 200);
  assert.equal(info.resolution, WEB.resolution);
  assert.match(info.original_error, /餘額不足/);
  const expired = await ask(t, {url: SHARE, original: 'pay'}, {app: {error: '這支影片的下載網址已經過期，請重新抓取一次'}});
  assert.match(expired.info.original_error, /過期/);
  const both = await ask(t, {url: SHARE, original: 'pay'}, {web: {error: '騰訊元寶登入已過期'}, tikhub: () => new Response('{}', {status: 500})});
  assert.deepEqual([both.status, both.info.error], [502, '騰訊元寶登入已過期']);
});

test('the app version rescues a link the web version cannot read', async t => {
  const {info, status} = await ask(t, {url: SHARE, original: 'pay'}, {web: {error: '騰訊元寶登入已過期'}});
  assert.deepEqual([status, info.resolution, Boolean(info.source)], [200, APP.resolution, true]);
});

test('the sharper version wins', () => {
  assert.equal(combine(APP, WEB, 'x').source, undefined);
  assert.equal(combine(WEB, APP, 'x').source, 'x');
});
