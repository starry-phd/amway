import assert from 'node:assert/strict';
import {beforeEach, mock, test} from 'node:test';
import {sha256} from '../worker/http.js';
import {handle} from '../worker/router.js';
import {cleanSettings} from '../worker/sources.js';
import {batchOf, chosen, listTitle, nextQuotaReset, plain, tick} from '../worker/sync.js';
import {openDirect} from '../worker/direct.js';
import {chooseOne, findRepeats} from '../worker/overview.js';
import {cleanExtras, difference, FACTORY, FIELDS, fill, hashtags, NOTHING, shelved, TARGETS} from '../web/js/fields.js';
import {autoTitle, lineUp, tally} from '../web/js/tally.js';
import {enrich, foreign, readRecord, recordOf} from '../worker/record.js';
import {traditional} from '../worker/simplified.js';
import {quotaDay} from '../worker/quota.js';
import {bestSize, parse, toVideo} from '../worker/tikhub.js';
import {publishedIn} from '../worker/youtube.js';
import {explain, suggest} from '../worker/suggest.js';
import {createD1, wasteful} from './d1.js';
import {fakeDrive} from './fake-drive.js';

const KEY = 'tikhub-key-0123456789';
const SESSION = 'owner'.padEnd(40, '0');
const DAY = 86400;
const at = day => Date.parse('2026-08-01T07:00:01+08:00') / 1000 + day * DAY;
const stamp = seconds => new Date((seconds + 8 * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ');
/** 20 位數的編號，超過 JavaScript 數字的精確範圍。 */
const idOf = number => `1469${String(number).padStart(16, '0')}`;

/** 一個假的世界：TikHub、影音容器、YouTube 與其他平台，都會記住收到什麼。 */
function world() {
  const w = {
    videos: [], collections: [], calls: [], jobs: [], uploads: {youtube: [], gjw: [], odysee: []}, filed: [], rpc: [], playlists: [{id: 'PLold', title: '微信安利君｜紐崔萊', privacy: 'unlisted'}],
    items: [], channel: [], connected: ['youtube'], refuse: {}, key: KEY, page: 2, drive: fakeDrive(), channels: [{id: '', name: '杜杜龍'}], asked: new Set(), privacy: {}, changes: [], renewed: [], dressed: [], erased: [], quota: 0,
  };
  w.add = (number, lists = [], more = {}) => {
    const video = {number, id: idOf(number), title: `影片${number}`, time: at(number), ...more};
    w.videos.push(video);
    if (!lists.length) w.env.STARRY_ID_DB.exec(`INSERT INTO loose VALUES ('${video.id}')`);
    for (const name of lists) w.collections.find(item => item.name === name).videos.push(video);
    return video;
  };
  w.collection = name => { w.collections.push({name, id: `99${w.collections.length}00000000000000001`, videos: []}); };
  const object = video => `{"id":${video.id},"objectNonceId":"77${video.number}${video.number % 2 ? '_0_31' : ''}","createtime":${video.time},"contact":{"nickname":"安利"},"objectDesc":{${video.name ? `"shortTitle":[{"shortTitle":"${video.name}"}],` : ''}"description":"《${video.title}》${video.tags ?? '#健康'}","mediaType":${video.type || 4},
    "media":[{"url":"http://finder.video.qq.com/251/${video.number}/stodownload?encfilekey=K","urlToken":"&token=T","decodeKey":18446744073709551615,${video.seconds ? `"videoPlayLen":${video.seconds},` : ''}"mediaType":${video.type || 4},${video.md5 ? `"md5Sum":"${video.md5}",` : ''}"coverUrl":"http://wx.qlogo.cn/c","spec":[{"fileFormat":"xWT111","width":1280,"height":720,"codingFormat":"h264","bypass":"{\\\"video_play_len\\\":9;\\\"size_ps\\\":${video.best || 40};\\\"duration_ps\\\":9.5}"}]}]}}`;
  w.object = object;
  const page = (videos, buffer, flag) => {
    const from = Number(buffer?.slice(1) || 0), rest = videos.length > from + w.page;
    return `{"object":[${videos.slice(from, from + w.page).map(object).join(',')}],"${flag}":${rest ? 1 : 0},"lastBuffer":"b${rest ? from + w.page : from}"}`;
  };
  w.tikhub = (path, body) => {
    const name = path.split('/').at(-1);
    if (name === 'get_user_daily_usage') {
      if (w.officialDown) return new Response('{}', {status: 500});
      const counts = {...w.official};
      for (const call of w.calls) if (call.startsWith('fetch_')) counts[`/api/v1/wechat_channels/v2/${call}`] = (counts[`/api/v1/wechat_channels/v2/${call}`] || 0) + 1;
      const date = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles'}).format(Date.now());
      return Response.json({code: 200, data: {date, usage: 1.23, uri_counts: {'/api/v1/tikhub/user/get_user_info': 9, ...counts}}});
    }
    w.calls.push(name);
    if (w.hiccup?.(name, body)) return new Response('{"code":200,"data":{"baseResponse":{"ret":-1}}}');
    if (w.outage?.(name, body)) return new Response('{"detail":"x"}', {status: w.outage(name, body)});
    const ok = data => new Response(`{"code":200,"params":${JSON.stringify(body || {})},"data":${data}}`, {headers: {'Content-Type': 'application/json'}});
    if (name === 'get_user_info') return Response.json({code: 200, user_data: {email: 'x', balance: 4.5, free_credit: 0.05}});
    if (name === 'fetch_channel_id_to_username') return ok(body.channel_id === 'sph1cdO3ajXT03x' ? '{"username":"v2_abc@finder","nickname":"安利"}' : '{"username":"","error":"not found"}');
    if (name === 'fetch_user_collections') return ok(JSON.stringify({count: 1, collections: w.collections.map(item => ({topic_id: item.id, name: item.name, feed_count: item.videos.length, topic_type: 16}))}));
    if (name === 'fetch_collection_videos') return ok(page([...w.collections.find(item => item.id === body.topic_id).videos].sort((a, b) => b.time - a.time), body.last_buffer, 'downContinueFlag'));
    if (name === 'fetch_user_videos') {
      // 真實情況：upContinueFlag 永遠是 0，最後一頁也有翻頁位置，再往後是空的。
      const from = Number(body.last_buffer?.slice(1) || 0), all = [...w.videos.filter(({pinned}) => pinned), ...[...w.videos].sort((a, b) => b.time - a.time)];
      const start = w.loops && from >= all.length ? 0 : from;
      return ok(`{"object":[${all.slice(start, start + w.page).map(object).join(',')}],"feedsCount":${w.videos.length},"upContinueFlag":0,"continueFlag":0,"lastBuffer":"b${from + w.page}"}`);
    }
    // 官方規格：raw=false 時 data 就是一支影片，帳號代碼在 username。
    if (body.share_url) return ok(body.share_url.endsWith('/ADmz0tSGbz') ? '{"id":"1","username":"v2_abc@finder","nickname":"安利","title":"x"}' : '{"error":"not found"}');
    assert.fail(`paid again for ${name}`);
  };
  w.container = async request => {
    const url = new URL(request.url);
    const body = request.method === 'POST' ? await request.json() : null;
    if (url.pathname === '/api/convert') return Response.json({texts: body.texts.map(text => text.replaceAll('纽', '紐').replaceAll('莱', '萊').replaceAll('说', '說'))});
    if (url.pathname === '/api/info') {
      const [address, extra] = body.url.split('#');
      const about = new URLSearchParams(extra);
      assert.match(address, /^https:\/\/finder\.video\.qq\.com\/.+encfilekey=K&token=T$/);
      assert.deepEqual([about.get('key'), about.get('formats'), about.get('author')], ['18446744073709551615', 'xWT111', '安利']);
      const title = about.get('title').match(/《(.+?)》/)[1];
      if (w.broken?.(title)) return Response.json({error: '這份視頻號資料已經過期'}, {status: 422});
      return Response.json({title: about.get('title'), duration: w.videos.find(video => video.title === title).measured ?? null, thumbnail: 'https://c', youtube: {title: about.get('name') || `《${title}》`, ...(about.get('name') && {guessed_title: `《${title}》`}), caption: '說明', notes: `【原始資料】\n原發布時間：${stamp(Number(about.get('time')))}`, tags: hashtags(about.get('title')).map(traditional), recording_date: '2026-08-01'}});
    }
    if (url.pathname === '/api/direct') return w.direct?.(body.url) || Response.json({error: '不能直接讀'}, {status: 422});
    if (url.pathname === '/api/jobs') {
      w.jobs.push(body.kind);
      await w.onJob?.();
      return Response.json({id: (body.kind === 'video' ? 'a' : 'b').repeat(32), status: 'queued'});
    }
    if (!url.pathname.endsWith('/file')) return Response.json({id: url.pathname.split('/').at(-1), status: 'finished'});
    const isCover = url.pathname.includes('bbbb'), range = request.headers.get('Range')?.match(/^bytes=(\d+)-(\d*)$/);
    const total = w.sizes?.length && !isCover ? w.sizes[0] : 40, from = Number(range?.[1] || 0), to = Math.min(total - 1, Number(range?.[2] || total - 1));
    return new Response(new Uint8Array(isCover ? 3 : to - from + 1), {status: range ? 206 : 200, headers: {
      'Content-Type': isCover ? 'image/jpeg' : 'video/mp4', 'Content-Length': String(isCover ? 3 : to - from + 1), 'Content-Disposition': 'attachment; filename="a.mp4"', ...(range && {'Content-Range': `bytes ${from}-${to}/${total}`}),
    }});
  };
  let made = 0;
  w.env = {
    AUTH_PASSWORD: 'p'.repeat(30), POLL_MS: 1, HURRY_MS: 3000, STARRY_ID_DB: createD1(),
    DOWNLOADER: {getByName: () => ({fetch: request => w.container(request)})},
    YOUTUBE: {
      channels: async () => w.channels,
      removeChannel: async ({id}) => { w.channels = w.channels.filter(channel => channel.id !== id); return id || 'UCmain'; },
      status: async ({channel}) => ({connected: w.connected.includes('youtube') && w.channels.some(({id}) => id === channel), channelName: channel ? '微信專用' : '繁星', playlists: w.playlists.map(item => ({...item})), complete: !w.playlistsDown}),
      listUploads: async ({pageToken, channel}) => {
        const from = Number(pageToken || 0), all = channel ? w.other || [] : w.channel;
        w.asked.add(channel);
        return {items: all.slice(from, from + 2), next: all.length > from + 2 ? String(from + 2) : ''};
      },
      createSession: async video => {
        if (w.refuse.youtube) return {ok: false, ...w.refuse.youtube};
        w.uploads.youtube.push(video);
        return {ok: true, uploadUrl: `https://upload.test/${w.uploads.youtube.length}`, accessToken: 'tok'};
      },
      renamePlaylist: async ({id, title}) => { if (w.refuse.rename) return {ok: false, ...w.refuse.rename}; const found = w.playlists.find(item => item.id === id); if (found) found.title = title; return {ok: true}; },
      createPlaylist: async ({title, privacy, channel}) => { const playlist = {id: `PL${++made}`, title, privacy, ...(channel && {channel})}; w.playlists.push(playlist); return {ok: true, playlist}; },
      addToPlaylist: async item => {
        if (w.refuse.items) return {ok: false, ...w.refuse.items};
        if (w.strict && !w.playlists.some(({id}) => id === item.playlistId)) return {ok: false, status: 404, error: '{"reason":"playlistNotFound"}'};
        if (item.once && w.items.some(({playlistId, videoId}) => playlistId === item.playlistId && videoId === item.videoId)) return {ok: true};
        w.items.push(item);
        return {ok: true};
      },
      removeFromPlaylist: async item => {
        if (w.refuse.leave) return {ok: false, ...w.refuse.leave};
        w.items = w.items.filter(({playlistId, videoId}) => playlistId !== item.playlistId || videoId !== item.videoId);
        return {ok: true};
      },
      deleteVideo: async ({id, channel}) => {
        if (w.refuse.erase && w.quota-- <= 0) return {ok: false, ...w.refuse.erase};
        w.erased.push(['youtube', id, channel]);
        return {ok: true};
      },
      setThumbnail: async item => { if (w.refuse.covers) return {ok: false, ...w.refuse.covers}; w.dressed.push(item); return {ok: true}; },
      rewrite: async video => {
        if (w.refuse.rewrite && w.quota-- <= 0) return {ok: false, ...w.refuse.rewrite};
        if (w.gone?.includes(video.id)) return {ok: false, refused: '找不到'};
        w.renewed.push(['youtube', video]);
        return {ok: true, note: ''};
      },
      // 真實情況：額度用完時，前面改好的照樣算數。
      setPrivacy: async ({channel, videos}) => {
        const result = {changed: {}, refused: {}};
        for (const {id, privacy} of videos) {
          if (w.refuse.privacy && w.quota-- <= 0) return {...result, stopped: w.refuse.privacy};
          if (w.gone?.includes(id)) { result.refused[id] = '找不到'; continue; }
          result.changed[id] = w.privacy[id] ?? 'unlisted';
          w.privacy[id] = privacy;
          w.changes.push([channel, id, privacy]);
        }
        return result;
      },
    },
    PLATFORMS: {
      setGjwPrivacy: async ({id, record, privacy}) => { w.changes.push(['gjw', id, privacy, record.title]); return w.refuse.gjwPrivacy ? {ok: false, ...w.refuse.gjwPrivacy} : {ok: true}; },
      rewriteGjw: async video => { w.renewed.push(['gjw', video]); return w.refuse.gjwRewrite ? {ok: false, ...w.refuse.gjwRewrite} : {ok: true, record: {...video.record, title: video.title}}; },
      status: async () => ({...Object.fromEntries(['gjw', 'odysee'].map(name => [name, {connected: w.connected.includes(name), name, channel: 'main', ...(name === 'gjw' && {playlists: !w.noLists})}])), gdrive: await w.env.PLATFORMS.driveStatus()}),
      ...w.drive.platform, driveStatus: async () => ({...await w.drive.platform.driveStatus(), connected: w.connected.includes('gdrive')}),
      odyseeTarget: async () => ({token: 'OD', channelId: 'main'}), odyseeChannels: async () => ({channel: 'main', channels: [{id: 'main', name: '杜杜龍'}, {id: 'wechat', name: '微信專用'}]}),
      odyseeFunds: async () => 5, tikhubKey: async () => w.key, saveTikhub: async ({key}) => { w.key = key; }, removeTikhub: async () => { w.key = ''; },
      createGjw: async video => w.refuse.gjw ? {ok: false, ...w.refuse.gjw} : {ok: true, contentId: `gj${w.uploads.gjw.push(video)}`, channelId: 'ch', uploadId: 'u', record: {title: video.title, visibility: video.privacy, poster_url: 'p'}},
      gjwToken: async () => 'up', finishGjw: async () => ({ok: true}),
      addGjwPlaylist: async item => { if (w.refuse.filing) return {ok: false}; w.filed.push([item.contentId, item.playlist.title, item.playlist.privacy]); return {ok: true}; },
    },
  };
  w.fetch = async (url, init = {}) => {
    url = new URL(url);
    if (url.hostname === 'api.tikhub.io') {
      if (new Headers(init.headers).get('Authorization') !== `Bearer ${KEY}`) return Response.json({detail: 'no'}, {status: 401});
      return w.tikhub(url.pathname, init.body && JSON.parse(init.body));
    }
    if (url.hostname === 'upload.test') {
      await new Response(init.body).arrayBuffer();
      const number = url.pathname.slice(1);
      const video = w.uploads.youtube[number - 1];
      const id = `yt${number}`;
      if (w.lost !== 'nothing') w.channel.unshift({id, title: video.title, description: video.description});
      if (w.lost) throw new TypeError('reset');
      return Response.json({id});
    }
    if (url.hostname === 'www.googleapis.com') return w.drive.handle(url, init);
    if (url.hostname === 'thumbs.odycdn.com') return Response.json({type: 'success', message: 'https://thumbs.odycdn.com/x.jpg'});
    if (url.hostname === 'api.na-backend.odysee.com') {
      if (url.pathname.endsWith('/uploads/')) return Response.json({payload: {token: 'UP', location: 'https://uploads-v4.test/'}});
      if (url.pathname.endsWith('/q1')) return Response.json({result: {outputs: [{claim_id: `od${w.uploads.odysee.length}`, name: 'n'}]}});
      const {method, params} = JSON.parse(init.body);
      if (url.pathname.endsWith('/asynqueries/')) { w.uploads.odysee.push(params); return Response.json({payload: {query_id: 'q1'}}); }
      w.rpc.push([method, params.channel_id]);
      if (method === 'stream_list') return Response.json({result: {items: params.claim_id.filter(id => w.uploads.odysee[id.slice(2) - 1]).map(id => {
        const {tags, languages, license, license_url} = w.uploads.odysee[id.slice(2) - 1];
        return {claim_id: id, value: {tags, languages, ...(license && {license}), ...(license_url && {license_url})}};
      })}});
      if (method === 'stream_abandon') { w.uploads.odysee[params.claim_id.slice(2) - 1] = null; w.erased.push(['odysee', params.claim_id]); return Response.json({result: {}}); }
      if (method === 'stream_update' && w.refuse.odysee) return Response.json({error: {message: w.refuse.odysee}});
      if (method === 'stream_update' && (params.title || params.license || params.languages)) w.renewed.push(['odysee', params]);
      if (method === 'stream_update') { for (const name of ['tags', 'languages', 'license', 'license_url']) if (name in params) w.uploads.odysee[params.claim_id.slice(2) - 1][name] = params[name]; w.changes.push(['odysee', params.claim_id, params.tags, params.clear_tags]); }
      return Response.json({result: {signature: 's', signing_ts: '1', items: []}});
    }
    if (['vodapi.cloudokyo.cloud', 'uploads-v4.test'].includes(url.hostname)) {
      if (init.method === 'POST') return new Response(null, {status: 201, headers: {Location: '/file'}});
      await new Response(init.body).arrayBuffer();
      return new Response(null, {status: 204, headers: {'Upload-Offset': '40'}});
    }
    throw new Error(`unexpected ${url}`);
  };
  w.env.STARRY_ID_DB.exec('CREATE TABLE loose (videoId TEXT)');
  w.tick = options => tick(w.env, {waitUntil: () => {}}, options);
  w.rows = async sql => (await w.env.STARRY_ID_DB.prepare(sql).all()).results;
  /** 別的執行正在處理這個帳號，要等 w.open()。wait 是擁有者按了以後最多等多久。 */
  w.busy = (wait = 1) => { w.env.HURRY_MS = wait; return w.rows('UPDATE downloadstarry_sync_sources SET leaseUntil = 9e15 RETURNING 1'); };
  w.open = () => { w.env.HURRY_MS = 3000; return w.rows("UPDATE downloadstarry_sync_sources SET leaseUntil = 0, state = json_remove(state, '$.stuck') RETURNING id"); };
  w.api = async (method, path, body) => {
    const pending = [];
    const response = await handle(new Request(`https://download.starry.phd${path}`, {method, headers: {Cookie: `downloadstarry_session=${SESSION}`}, body: body && JSON.stringify(body)}), w.env, {waitUntil: promise => pending.push(promise)});
    await Promise.all(pending);
    return {code: response.status, ...await response.json()};
  };
  return w;
}

let w;
beforeEach(async () => {
  mock.restoreAll();
  w = world();
  mock.method(console, 'error', process.env.SHOW ? console.log : () => {});
  mock.method(globalThis, 'fetch', (url, init) => w.fetch(url, init));
  const db = w.env.STARRY_ID_DB;
  db.exec(`CREATE TABLE users (id TEXT, primaryEmail TEXT, status TEXT); CREATE TABLE profiles (userId TEXT, name TEXT, avatar TEXT, googleAvatar TEXT);
    INSERT INTO users VALUES ('owner', 'yukidu@gmail.com', 'active')`);
  await w.tick(); // 第一次執行會建立資料表
  await db.prepare('INSERT INTO downloadstarry_sessions VALUES (?, ?, ?, ?)').bind(await sha256(SESSION), 'owner', Date.now() + 60000, 0).run();
});

/** 微信的下載網址全部過期。 */
const expire = () => { w.broken = () => true; return w.rows('UPDATE downloadstarry_sync_links SET linkAt = linkAt - 200000000 RETURNING 1'); };
const tomorrow = () => w.rows('UPDATE downloadstarry_sync_videos SET uploadedAt = 1, nextAt = 0 WHERE uploadedAt > 0 RETURNING 1');
/** 沒有分類的影片不會同步。不是在測分類的測試，把沒有放進合集的影片一讀到就分到「日常」；要測沒有分類的，用 sorted: false。 */
const DAILY = 'own-daily';
const daily = () => w.env.STARRY_ID_DB.exec(`CREATE TRIGGER IF NOT EXISTS daily AFTER INSERT ON downloadstarry_sync_videos WHEN NEW.videoId IN (SELECT videoId FROM loose) BEGIN
  INSERT OR IGNORE INTO downloadstarry_sync_lists (sourceId, listId, topic, topicType, name, position) VALUES (NEW.sourceId, '${DAILY}', '日常', 0, '日常', 2000);
  INSERT OR IGNORE INTO downloadstarry_sync_members (sourceId, listId, videoId) VALUES (NEW.sourceId, '${DAILY}', NEW.videoId); END`);
const add = async ({sorted = true, ...settings} = {}) => {
  if (sorted) daily();
  const added = await w.api('POST', '/api/sync', {channelId: 'sph1cdO3ajXT03x', name: '微信安利君', targets: ['youtube'], pay: true, ...settings});
  assert.equal(added.code, 200, added.error);
  return added.id;
};
const read = async () => (await w.api('GET', '/api/sync')).sources[0];
const start = async id => w.api('POST', `/api/sync/${id}`, {action: 'start'});

test('an account is indexed first, and nothing goes to the platforms before the owner turns that on', async () => {
  for (const name of ['纽崔莱', '健康说']) w.collection(name);
  w.add(1, ['纽崔莱']); w.add(2, ['健康说']); w.add(3, ['纽崔莱']); w.add(4); w.add(5, [], {type: 2});
  const id = await add({sorted: false});
  let source = await read();
  assert.deepEqual([source.name, source.settings.backup, source.settings.publish, source.indexed, source.count.total, source.excluded.unsorted], ['微信安利君', true, false, true, 3, 1]); // 圖文不算
  assert.deepEqual(source.lists.map(list => [list.title, list.total]), [['微信安利君-紐崔萊', 2], ['微信安利君-健康說', 1]]);
  const calls = w.calls.length;
  await w.tick();
  assert.equal(w.calls.length, calls); // 讀完就不再花錢查詢
  assert.equal(w.uploads.youtube.length, 0);

  await start(id);
  await w.tick();
  source = await read();
  assert.deepEqual([source.count.done, source.count.waiting, source.problems], [3, 0, {read: null, backup: null, upload: null}]);
  assert.deepEqual(w.uploads.youtube.map(({title, privacy}) => [title, privacy]), [3, 2, 1].map(number => [`《影片${number}》`, 'unlisted']));
  // 名稱相同的清單沿用，沒有的才建立；從新到舊補傳，每支都放最前面。
  assert.deepEqual(w.playlists.map(({title}) => title), ['微信安利君｜紐崔萊', '微信安利君-健康說']);
  assert.deepEqual(w.items.map(({playlistId, videoId, first}) => [playlistId, videoId, first]), [['PLold', 'yt1', true], ['PL1', 'yt2', true], ['PLold', 'yt3', true]]);
  assert.equal(source.recent[0].links[0].url, 'https://youtu.be/yt3');
});

test('videos are saved to Google Drive while the list is still being read, and never paid for twice', async () => {
  w.connected.push('gdrive');
  w.page = 1;
  for (let number = 1; number <= 5; number++) w.add(number);
  w.outage = name => name === 'fetch_user_videos' && w.calls.filter(call => call === name).length > 2 && 402;
  const id = await add({publish: true});
  await w.open();
  assert.equal((await read()).indexed, false);
  // 第三頁一直等到前兩頁的影片都存好才回應：清單沒讀完，也要先存。
  const {tikhub} = w, stored = async () => (await w.rows("SELECT 1 FROM downloadstarry_sync_files WHERE fileId != ''")).length;
  let early = 0;
  w.outage = null;
  w.tikhub = async (path, body) => {
    if (path.endsWith('/fetch_user_videos') && !early) {
      for (let wait = 0; await stored() < 2 && wait < 400; wait++) await new Promise(resolve => setTimeout(resolve, 5));
      early = await stored();
      const {indexed, listing, backup} = await read();
      assert.deepEqual([indexed, listing, backup.done, w.uploads.youtube.length], [false, {read: 2, total: 5, until: 0}, 2, 0], '還沒讀完，第二階段先不傳');
    }
    return tikhub(path, body);
  };
  await w.tick();
  assert.equal(early, 2);
  const source = await read();
  assert.deepEqual([source.indexed, source.listing, source.backup.done, w.drive.videos().length, source.count.done], [true, null, 5, 5, 5]);
  assert.equal(w.calls.filter(name => name === 'fetch_user_videos').length, 7, '每一頁只付一次：2 頁 + 失敗 1 次 + 3 頁 + 確認讀完');
  assert.equal(w.jobs.filter(kind => kind === 'video').length, 5, '每支影片只下載一次');
  assert.ok(id);
});

test('the first read waits until most of what it found is saved, so no paid link expires', async () => {
  w.connected.push('gdrive');
  w.page = 1;
  w.env.AHEAD = 2;
  for (let number = 1; number <= 8; number++) w.add(number);
  await add();
  const now = async () => { const {indexed, listing, backup} = await read(); return [w.calls.filter(name => name === 'fetch_user_videos').length, backup.done, listing?.read, indexed]; };
  assert.deepEqual(await now(), [2, 0, 2, false]);
  await w.tick();
  assert.deepEqual(await now(), [2, 2, 2, false], '還沒存的夠多，先不付費讀下一頁');
  await w.tick();
  assert.deepEqual(await now(), [3, 3, 3, false]);
  // 雲端硬碟斷線時存不了，讀到上限也會停下來等。
  w.connected = ['youtube'];
  await w.tick(); await w.tick(); await w.tick();
  assert.deepEqual(await now(), [5, 3, 5, false]);
  w.connected.push('gdrive');
  for (let round = 0; round < 4; round++) await w.tick();
  assert.deepEqual((await now()).slice(1), [8, undefined, true]);
  assert.equal(w.jobs.filter(kind => kind === 'video').length, 8);
});

test('reading goes on as soon as 70% of what was read is in Google Drive, no matter how long that takes', async () => {
  w.connected.push('gdrive');
  w.page = 1;
  w.env.AHEAD = 10;
  for (let number = 1; number <= 20; number++) w.add(number);
  const id = await add(), pages = () => w.calls.filter(name => name === 'fetch_user_videos').length;
  while ((await read()).listing.read < 10) await w.open();
  w.connected = ['youtube']; // 硬碟先不動，由測試決定存了幾支
  const save = number => w.rows(`INSERT OR REPLACE INTO downloadstarry_sync_files (sourceId, videoId, fileId, savedAt) VALUES ('${id}', '${idOf(number)}', 'file${number}', 1)`);
  for (let number = 20; number > 14; number--) await save(number);
  const before = pages();
  await w.tick(); await w.tick();
  let source = await read();
  assert.deepEqual([pages(), source.listing, source.backup.done, source.problems.read], [before, {read: 10, total: 20, until: 7}, 6, null], '存了 6 成，不付費往下讀');
  await save(14);
  await w.tick();
  source = await read();
  assert.deepEqual([pages(), source.listing], [before + 1, {read: 11, total: 20, until: 8}], '存到 7 成，馬上接著讀');
});

test('a list that breaks off early is tried again later instead of being taken as complete', async () => {
  w.connected.push('gdrive');
  w.page = 1;
  for (let number = 1; number <= 5; number++) w.add(number);
  const {tikhub} = w;
  let broken = true;
  w.tikhub = (path, body) => {
    if (broken && path.endsWith('/fetch_user_videos') && body.last_buffer === 'b2') { w.calls.push('empty'); return new Response('{"code":200,"params":{},"data":{"object":[],"feedsCount":5,"lastBuffer":"b2"}}'); }
    return tikhub(path, body);
  };
  await add();
  await w.tick();
  let source = await read();
  assert.deepEqual([source.indexed, w.calls.filter(name => name === 'empty').length, source.backup.done], [false, 2, 2]);
  assert.match(source.problems.read.reason, /清單讀到 2／5 支就中斷了/);
  broken = false;
  await w.open(); await w.tick(); await w.tick();
  source = await read();
  assert.deepEqual([source.indexed, source.backup.done], [true, 5]);
});

test('the next run takes over as soon as the previous one is done', async () => {
  w.connected.push('gdrive');
  w.add(1);
  await add();
  await w.rows(`UPDATE downloadstarry_sync_sources SET leaseUntil = ${Date.now() + 60000} RETURNING 1`);
  setTimeout(() => w.rows('UPDATE downloadstarry_sync_sources SET leaseUntil = 0 RETURNING 1'), 60);
  await w.tick();
  assert.equal(w.drive.videos().length, 1);
  await w.rows(`UPDATE downloadstarry_sync_sources SET leaseUntil = ${Date.now() + 60000} RETURNING 1`);
  await w.tick({budget: 30100}); // 等不到就留給下一次排程
});

test('when the balance runs out halfway through the list, what was read is saved anyway', async () => {
  w.connected.push('gdrive');
  w.page = 1;
  for (let number = 1; number <= 4; number++) w.add(number);
  w.outage = name => name === 'fetch_user_videos' && w.calls.filter(call => call === name).length > 2 && 402;
  await add({publish: true});
  await w.tick();
  const source = await read();
  assert.deepEqual([source.indexed, source.backup.done, w.uploads.youtube.length], [false, 2, 0]);
  assert.match(source.problems.read.reason, /餘額/);
});

test('new videos are found later and go to the end of the playlist, before the backlog', async () => {
  w.collection('健康说');
  for (let number = 1; number <= 5; number++) w.add(number, ['健康说']);
  const id = await add({perDay: 1});
  await start(id);
  await w.tick();
  assert.deepEqual(w.uploads.youtube.map(({title}) => title), ['《影片5》']);
  w.add(6, ['健康说']);
  await w.tick();
  assert.equal(w.uploads.youtube.length, 1); // 還沒到下次檢查，今天的額度也用完了
  const before = w.calls.length;
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.deepEqual(w.uploads.youtube.map(({title}) => title), ['《影片5》', '《影片6》']);
  assert.equal(w.items.at(-1).first, false);
  // 帳號讀到認得的為止，只重讀有變動的合集。
  assert.deepEqual(w.calls.slice(before), ['fetch_user_videos', 'fetch_user_collections', 'fetch_collection_videos']);

  // 沒有新影片時只查一次；滿一週才再看一次合集。
  const recheck = async () => {
    const from = w.calls.length;
    await w.rows('UPDATE downloadstarry_sync_sources SET nextAt = 0 RETURNING 1');
    await w.tick();
    return w.calls.slice(from);
  };
  assert.deepEqual(await recheck(), ['fetch_user_videos']);
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.listedAt', 1) RETURNING 1");
  assert.deepEqual(await recheck(), ['fetch_user_videos', 'fetch_user_collections']);
});

test('videos already on the channel are not uploaded again', async () => {
  w.collection('健康说');
  for (let number = 1; number <= 4; number++) w.add(number, ['健康说'], number < 3 && {title: '同樣的名字'});
  w.channel = [{id: 'x', title: '別的', description: ''}, {id: 'mine1', title: '改過名字', description: `前面\n原發布時間：${stamp(at(1))}`}, {id: 'mine2', title: '同樣的名字', description: '很早以前'}];
  await start(await add());
  await w.tick();
  assert.deepEqual(w.uploads.youtube.map(({title}) => title), ['《影片4》', '《影片3》']);
  assert.equal((await read()).count.done, 4);
  // 只補進播放清單，而且先查有沒有重複。
  assert.deepEqual(w.items.map(({videoId, once}) => [videoId, once]), [['yt1', false], ['yt2', false], ['mine2', true], ['mine1', true]]);
});

test('videos published at the same second are told apart by their title', async () => {
  const time = at(1), about = `原發布時間：${stamp(time)}`;
  w.connected = ['youtube', 'gjw'];
  w.add(1, [], {time, title: '农场第一天'}); w.add(2, [], {time, title: '农场第二天'}); w.add(3);
  w.channel = [{id: 'before', title: '《农场第一天》', description: about}];
  const id = await add({targets: ['youtube', 'gjw']});
  const [{userId}] = await w.rows('SELECT userId FROM downloadstarry_sync_sources');
  const db = w.env.STARRY_ID_DB;
  await db.prepare("INSERT INTO downloadstarry_history (id, userId, url, type, quality, createdAt) VALUES ('h', ?, 'u', 'upload', '乾淨世界', 1)").bind(userId).run();
  await db.prepare("INSERT INTO downloadstarry_video_details (userId, url, title, publishedAt, data, createdAt, updatedAt) VALUES (?, 'u', '《农场第一天》#健康', ?, '[]', 1, 1)").bind(userId, `${stamp(time).replace(' ', 'T')}+08:00`).run();
  await start(id);
  await w.tick();
  assert.deepEqual(w.uploads.youtube.map(({title}) => title), ['《影片3》', '《农场第二天》']);
  assert.equal(w.uploads.gjw.length, 2);
  assert.equal((await read()).count.done, 3);
});

test('a video uploaded by hand to another platform is skipped there', async () => {
  w.connected = ['youtube', 'gjw'];
  const video = w.add(1);
  const id = await add({targets: ['youtube', 'gjw']});
  const [{userId}] = await w.rows('SELECT userId FROM downloadstarry_sync_sources');
  const db = w.env.STARRY_ID_DB;
  await db.prepare("INSERT INTO downloadstarry_history (id, userId, url, type, quality, createdAt) VALUES ('h', ?, 'u', 'upload', 'YouTube、乾淨世界', 1)").bind(userId).run();
  await db.prepare("INSERT INTO downloadstarry_video_details (userId, url, title, publishedAt, data, createdAt, updatedAt) VALUES (?, 'u', 't', ?, '[]', 1, 1)").bind(userId, `${stamp(video.time).replace(' ', 'T')}+08:00`).run();
  await start(id);
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.gjw.length, w.jobs.length], [0, 0, 0]);
  assert.equal((await read()).count.done, 1);
});

test('YouTube quota stops the run until the next day without marking the video as failed', async () => {
  w.collection('健康说');
  w.add(1, ['健康说']); w.add(2, ['健康说']);
  const id = await add();
  await start(id);
  w.refuse.youtube = {status: 403, error: '{"reason":"quotaExceeded"}'};
  await w.tick();
  let source = await read();
  assert.deepEqual([source.count.waiting, source.count.failed, source.pauses[0].platform], [2, 0, 'youtube']);
  assert.ok(source.pauses[0].until > Date.now() && source.pauses[0].until < Date.now() + 25 * 3600000);
  const jobs = w.jobs.length;
  await w.tick();
  assert.equal(w.jobs.length, jobs); // 暫停期間不下載
  w.refuse = {};
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  assert.equal((await read()).count.done, 2);

  // 影片傳好了，加入清單時才用完額度：之後補上，不重傳。
  w.add(3, ['健康说']);
  w.refuse.items = {status: 403, error: 'quotaExceeded'};
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  source = await read();
  assert.deepEqual([source.count.waiting, source.count.filing, source.count.done], [0, 1, 3], '已經傳過，只差放進清單');
  w.refuse = {};
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.items.at(-1).videoId, (await read()).count.done], [3, 'yt3', 3]);
});

test('an upload whose answer was lost is looked up instead of repeated', async () => {
  w.collection('健康说');
  w.add(1, ['健康说']);
  await start(await add());
  w.lost = 'answer';
  await w.tick();
  assert.equal((await read()).count.waiting, 1);
  w.lost = '';
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.items[0].videoId, (await read()).count.done], [1, 'yt1', 1]);
});

test('an upload that never arrives is tried three times, then reported', async () => {
  w.add(1);
  const id = await add();
  await start(id);
  w.lost = 'nothing';
  for (let round = 0; round < 5; round++) {
    await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
    await w.tick();
  }
  assert.equal(w.uploads.youtube.length, 3);
  let source = await read();
  assert.equal(source.count.failed, 1);
  assert.match(source.recent[0].error, /YouTube：上傳一直中斷/);
  w.lost = '';
  await w.api('POST', `/api/sync/${id}`, {action: 'retry'});
  await w.tick();
  assert.equal((await read()).count.done, 1);
});

test('a run that was cut off never repeats an upload it cannot check', async () => {
  w.connected = ['youtube', 'gjw'];
  w.add(1);
  const id = await add({targets: ['youtube', 'gjw']});
  await start(id);
  await w.env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_videos SET status = 'working', done = ?").bind(JSON.stringify({youtube: {sending: 1}, gjw: {sending: 1}})).run();
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.gjw.length], [1, 0]);
  const source = await read();
  assert.equal(source.count.failed, 1);
  assert.match(source.recent[0].error, /乾淨世界：.*中斷/);
});

test('one platform failing does not hold back the others', async () => {
  w.connected = ['youtube', 'gjw'];
  w.collection('健康说');
  w.add(1, ['健康说']);
  await start(await add({targets: ['youtube', 'gjw']}));
  w.refuse.gjw = {error: '乾淨世界授權已過期，請到設定頁重新連接'};
  await w.tick();
  let source = await read();
  assert.deepEqual([w.uploads.youtube.length, source.count.waiting, source.pauses.map(({platform}) => platform)], [1, 1, ['gjw']]);
  assert.match(source.pauses[0].reason, /重新連接/);
  w.refuse = {};
  await w.api('POST', `/api/sync/${source.id}`, {action: 'check', pay: true});
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  source = await read();
  assert.deepEqual([w.uploads.youtube.length, source.count.done, source.recent[0].links.map(({platform}) => platform)], [1, 1, ['youtube', 'gjw']]);
});

test('a platform connected later catches up', async () => {
  w.add(1);
  await start(await add({targets: ['youtube', 'gjw']}));
  await w.tick();
  assert.equal((await read()).count.done, 1);
  w.connected.push('gjw');
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.connectedAt') RETURNING 1");
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.gjw.length > 0], [1, true]);
});

test('by default an account goes to every platform, unlisted and in prefixed playlists', async () => {
  w.connected = ['youtube', 'gjw', 'odysee', 'gdrive'];
  w.collection('健康说');
  w.add(1, ['健康说']);
  for (const settings of [{targets: []}, {targets: ['facebook']}, {odyseeChannel: 'gone'}, {youtubeChannel: 'UC0123456789gone'}, {youtubeChannel: 'x'}]) assert.equal((await w.api('POST', '/api/sync', {channelId: 'sph1cdO3ajXT03x', pay: true, ...settings})).code, 400);
  const id = await add({targets: undefined, odyseeChannel: 'wechat'});
  await start(id);
  await w.tick();
  const {settings, count, recent} = await read();
  assert.deepEqual([settings.targets, settings.privacy, settings.prefix, count.done], [['youtube', 'gjw', 'odysee'], 'unlisted', '微信安利君-', 1]);
  // 封面和影片在同一個資料夾，檔名相同，多一個 -cover。
  for (const end of ['.mp4', '-cover.jpg']) assert.ok(w.drive.tree().includes(`微信安利君/健康說/${stamp(at(1)).slice(0, 10)} 07.00 《影片1》${end}`));
  assert.deepEqual([w.uploads.youtube[0].privacy, w.uploads.gjw[0].privacy, w.uploads.odysee[0].tags.at(-1)], ['unlisted', 'unlisted', 'c:unlisted']);
  assert.deepEqual(w.filed, [['gj1', '微信安利君-健康說', 'unlisted']]);
  // 指定的頻道同時用在發布與分享連結；不公開的影片不碰清單，也不囉嗦。
  assert.deepEqual([w.uploads.odysee[0].channel_id, w.rpc], ['wechat', [['channel_sign', 'wechat']]]);
  assert.deepEqual([w.playlists.at(-1).title, w.playlists.at(-1).privacy, recent[0].notes], ['微信安利君-健康說', 'unlisted', []]);
  const changed = await w.api('POST', `/api/sync/${id}`, {settings: {targets: ['odysee', 'youtube', 'facebook', 'gdrive']}});
  assert.deepEqual([changed.settings.targets, changed.settings.odyseeChannel], [['youtube', 'odysee'], 'wechat']);
});

test('an account can be added from the share link of any of its videos', async () => {
  const missing = await w.api('POST', '/api/sync', {channelId: 'sphNotFound123', pay: true});
  assert.deepEqual([missing.code, /分享連結/.test(missing.error)], [404, true]);
  assert.equal((await w.api('POST', '/api/sync', {channelId: 'https://weixin.qq.com/sph/Gone12345', pay: true})).code, 404);
  assert.equal((await w.api('POST', '/api/sync', {channelId: 'https://example.com/sph/ADmz0tSGbz'})).code, 400);
  const added = await w.api('POST', '/api/sync', {channelId: '看看這支影片 https://weixin.qq.com/sph/ADmz0tSGbz', pay: true});
  assert.deepEqual([added.code, added.name, added.channelId], [200, '微信安利', 'https://weixin.qq.com/sph/ADmz0tSGbz']);
  // 換一種方式加入同一個帳號，不會變成兩份。
  assert.equal((await w.api('POST', '/api/sync', {channelId: 'sph1cdO3ajXT03x', pay: true})).code, 409);
});

test('a video without a clear category never goes to a platform, and goes by itself once it has one', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('健康说');
  w.add(1, ['健康说']); w.add(2); w.add(3);
  const id = await add({sorted: false, publish: true}), sort = body => w.api('POST', `/api/sync/${id}/sort`, body), sent = () => w.uploads.youtube.map(({title}) => title), look = async () => (await w.api('GET', `/api/sync/${id}/sort`)).lists;
  await w.tick(); await w.tick();
  const source = await read();
  assert.deepEqual([sent(), source.count.total, source.excluded.unsorted, w.drive.videos().length], [['《影片1》'], 1, 2, 3], '照樣存到雲端硬碟，但是不傳');
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/videos?state=unsorted`)).videos.map(({id: video, state, status, platforms}) => [video, state, status, Object.keys(platforms)]), [3, 2].map(number => [idOf(number), 'unsorted', 'skipped', ['gdrive']]));

  // 沒有設定可以略過，用 API 也不行；加入帳號時送了，還沒付費就擋下來。
  const calls = w.calls.length;
  for (const settings of [{loose: true}, {lists: false}]) {
    for (const [path, body] of [['', {settings}], ['/preview', {settings}], ['/figures', {settings}]]) assert.equal((await w.api('POST', `/api/sync/${id}${path}`, body)).code, 400);
    assert.equal((await w.api('POST', '/api/sync', {channelId: 'https://weixin.qq.com/sph/OTHER1', pay: true, ...settings})).code, 400);
  }
  assert.equal(w.calls.length, calls);
  for (const name of ['其他', '其它', '未分類', '未 分类', '沒有分類', '「其他影片」', 'Others', 'uncategorized']) assert.match((await sort({add: [{name, videos: [idOf(2)]}]})).error, /明確的名稱/, name);

  // 新的分類沒有說要傳就不傳；說了要傳，裡面的全部自動排進去。
  const [mine] = (await sort({add: [{name: '其他人的故事', videos: [idOf(2)]}]})).to;
  await w.tick();
  assert.deepEqual([sent().length, (await look()).map(({name, enabled, more}) => [name, enabled, more])], [1, [['健康說', true, 0], ['其他人的故事', false, 1]]]);
  await sort({add: [{list: mine, videos: [idOf(3)], send: true}]});
  await w.tick();
  assert.deepEqual([sent(), (await look())[1].enabled, (await read()).excluded.unsorted], [['《影片1》', '《影片3》', '《影片2》'], true, 0]);
  assert.deepEqual(w.items.map(({playlistId}) => w.playlists.find(({id: list}) => list === playlistId).title), ['微信安利君-健康說', '微信安利君-其他人的故事', '微信安利君-其他人的故事']);
});

test('a collection opened later is announced once and synced by itself', async () => {
  w.collection('健康说');
  w.add(1, ['健康说']);
  const id = await add();
  await start(id);
  await w.tick();
  assert.deepEqual((await read()).news, []); // 一開始就有的不算新的
  w.collection('纽崔莱');
  w.add(2, ['纽崔莱']);
  for (let round = 0; round < 2; round++) {
    await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
    await w.tick();
  }
  const source = await read();
  assert.deepEqual([source.news.map(({title}) => title), source.lists.map(({title, enabled}) => [title, enabled])], [['微信安利君-紐崔萊'], [['微信安利君-健康說', true], ['微信安利君-紐崔萊', true]]]);
  assert.equal(w.items.at(-1).playlistId, 'PLold'); // 放進同名的清單
});

test('the title the creator typed is used, and older uploads are still recognised by the guessed one', async () => {
  w.collection('健康说');
  Object.assign(w.add(1, ['健康说']), {name: '早餐这样吃才对'});
  Object.assign(w.add(2, ['健康说']), {name: '喝水的学问', title: '你每天喝够水了吗'});
  w.add(3, ['健康说']);
  w.channel.push({id: 'old2', title: `《${w.videos[1].title}》`, description: '以前手動上傳，沒有發布時間'});
  const id = await add();
  const titles = async () => Object.fromEntries((await w.env.STARRY_ID_DB.prepare('SELECT videoId, title FROM downloadstarry_sync_videos').all()).results.map(row => [String(row.videoId), row.title]));
  const listed = await titles();
  assert.equal(listed[String(w.videos[0].id)], '早餐这样吃才对');
  assert.deepEqual((await w.env.STARRY_ID_DB.prepare('SELECT data FROM downloadstarry_sync_raw').all()).results.map(row => JSON.parse(row.data).objectDesc.shortTitle?.[0].shortTitle).filter(Boolean).sort(), ['喝水的学问', '早餐这样吃才对'].sort());
  assert.match(listed[String(w.videos[2].id)], /^《/);
  await start(id);
  await w.tick();
  assert.deepEqual(w.uploads.youtube.map(({title}) => title).sort(), ['早餐这样吃才对', `《${w.videos[2].title}》`].sort());
});

test('the whole account is read, not only its first page', async () => {
  w.collection('健康说');
  for (let number = 1; number <= 9; number++) w.add(number, number > 5 ? ['健康说'] : []);
  w.videos[0].pinned = true;
  let failures = 2;
  w.hiccup = (name, body) => name === 'fetch_user_videos' && body.last_buffer === 'b4' && failures-- > 0; // 中途的空回應
  const id = await add();
  const pages = () => w.calls.filter(name => name === 'fetch_user_videos').length;
  assert.deepEqual([(await read()).reading, pages()], [true, 4]); // 還差一半以上：隔一陣子才試最後一次
  await w.open(); await w.tick();
  assert.deepEqual([(await read()).count.total, (await read()).reading, pages()], [9, false, 5 + 2 + 1]);

  // 舊版只讀了第一頁就停：不用重新加入，下一輪自動補讀，而且補到的不算新影片。
  await w.env.STARRY_ID_DB.batch([
    w.env.STARRY_ID_DB.prepare("DELETE FROM downloadstarry_sync_videos WHERE videoId IN (?, ?, ?)").bind(idOf(1), idOf(2), idOf(3)),
    w.env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.listed')"),
  ]);
  w.calls.length = 0;
  assert.equal((await read()).reading, true);
  await w.tick();
  assert.deepEqual([(await read()).count.total, (await read()).reading, pages()], [9, false, 6]);
  assert.deepEqual(await w.rows('SELECT DISTINCT fresh FROM downloadstarry_sync_videos'), [{fresh: 0}]);
  await w.tick();
  assert.equal(pages(), 6); // 讀完一次就不再重讀

  // 讀完後的檢查只看第一頁。
  await start(id);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.equal(pages(), 7);
});

test('a list that starts over again does not keep charging', async () => {
  for (let number = 1; number <= 6; number++) w.add(number);
  w.loops = true;
  await add();
  assert.deepEqual([(await read()).count.total, w.calls.filter(name => name === 'fetch_user_videos').length], [6, 4]);
});

test('every paid query is booked by purpose and checked against the official numbers', async () => {
  w.collection('健康说');
  for (let number = 1; number <= 3; number++) w.add(number, number < 3 ? ['健康说'] : []);
  const id = await add();
  const spent = async () => {
    const {rows, today} = await w.api('GET', '/api/sync/usage');
    return [Object.fromEntries(rows.map(row => [row.kind, [row.count, row.usd]])), today.usd];
  };
  assert.deepEqual(await spent(), [{add: [1, 0.01], lists: [2, 0.02], videos: [3, 0.03]}, 1.23]);
  assert.equal((await w.api('GET', '/api/sync/usage')).rows.find(({kind}) => kind === 'lists').account, '微信安利君');

  // 記帳功能上線以前的、逾時但已扣款的，以及同一把金鑰的其他用途；重看幾次都不會重複累加。
  w.official = {'/api/v1/wechat_channels/v2/fetch_collection_videos': 89, '/api/v1/wechat_channels/v2/fetch_video_detail': 2, '/api/v1/douyin/web/fetch_one_video': 4};
  await spent();
  const [rows] = await spent();
  assert.deepEqual([rows.single, rows.other], [[2, 0.02], [4, null]]);
  const all = (await w.api('GET', '/api/sync/usage')).rows;
  assert.equal(all.filter(({kind}) => kind === 'lists').reduce((sum, row) => sum + row.count, 0), 2 + 89);

  // 讀完以後都算檢查。
  await start(id);
  await w.tick();
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  const [later] = await spent();
  assert.ok(later.check[0] >= 1, JSON.stringify(later));

  // 官方暫時查不到，仍然看得到自己記的。
  w.officialDown = true;
  const [offline, usd] = await spent();
  assert.deepEqual([offline.add[0], usd], [1, null]);
  const anonymous = await handle(new Request('https://download.starry.phd/api/sync/usage', {headers: {Origin: 'https://download.starry.phd'}}), w.env, {waitUntil: () => {}});
  assert.equal(anonymous.status, 401);
});

test('Google Drive is looked through before a video is saved again', async () => {
  w.connected = ['gdrive'];
  w.add(1); w.add(2);
  await add();
  // 上次執行到一半被中斷：一支其實已經傳完，另一支沒有。
  w.drive.add({name: '已經傳好', appProperties: {video: idOf(1)}});
  await w.tick();
  const {backup} = await read();
  assert.deepEqual([backup.total, backup.done, backup.left, backup.lost, backup.bytes, w.drive.videos().length], [2, 2, 0, 0, 0, 1]);
});

test('a full Google Drive waits without downloading anything, and never holds back the platforms', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.drive.free = 1000;
  w.add(1, [], {seconds: 100}); w.add(2, [], {seconds: 60});
  const id = await add();
  assert.equal((await read()).backup.bytes, 160 * 150000);
  await start(id);
  await w.tick();
  let source = await read();
  assert.deepEqual([w.uploads.youtube.length, w.drive.files.length, source.count.done, source.backup.done], [2, 0, 2, 0]);
  assert.match(source.pauses.find(({platform}) => platform === 'gdrive').reason, /空間不夠/);
  // 還是滿的：時間到了再試，也不會花下載或查詢的錢。
  const spent = [w.jobs.length, w.calls.length];
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.pauses.gdrive.until', 1) RETURNING 1");
  await w.tick();
  assert.deepEqual([w.jobs.length, w.calls.length], spent);
  // 清出空間後自動補存，YouTube 不會重傳。
  w.drive.free = null;
  await w.api('POST', `/api/sync/${id}`, {action: 'resume'});
  await w.tick();
  source = await read();
  assert.deepEqual([w.uploads.youtube.length, w.drive.videos().length, source.backup.done, w.calls.length], [2, 2, 2, spent[1]]);
});

test('an account can go to another YouTube channel, which is checked on its own', async () => {
  const other = 'UC0123456789abcdefghijkl';
  w.collection('健康说');
  const [first, second] = [w.add(1, ['健康说']), w.add(2, ['健康说'])];
  // 兩支都已經在主要頻道，其中一支也在新頻道。
  const onChannel = (video, id) => ({id, title: `《${video.title}》`, description: `原發布時間：${stamp(video.time)}`});
  w.channel = [onChannel(first, 'old1'), onChannel(second, 'old2')];
  const id = await add();
  assert.equal((await w.api('POST', `/api/sync/${id}`, {settings: {youtubeChannel: other}})).code, 400);
  w.channels.push({id: other, name: '微信專用'});
  w.other = [onChannel(second, 'new2')];
  assert.equal((await w.api('POST', `/api/sync/${id}`, {settings: {youtubeChannel: other}})).settings.youtubeChannel, other);
  await start(id);
  await w.tick(); // 重新比對新頻道
  await w.tick();
  const source = await read();
  assert.deepEqual([w.uploads.youtube.map(({title, channel}) => [title, channel]), source.count.done, [...w.asked]], [[['《影片1》', other]], 2, [other]]);
  assert.deepEqual([w.playlists.at(-1).channel, w.items.map(({videoId, channel}) => [videoId, channel])], [other, [['new2', other], ['yt1', other]]]);
  // 換回主要頻道：那裡認得出兩支，不再上傳；由同步傳過的也不重傳。
  await w.api('POST', `/api/sync/${id}`, {settings: {youtubeChannel: ''}});
  await w.tick(); await w.tick();
  assert.deepEqual([w.uploads.youtube.length, (await read()).count.done], [1, 2]);
});

test('a one-click upload only counts for the channel it went to', async () => {
  const other = 'UC0123456789abcdefghijkl';
  w.channels.push({id: other, name: '微信專用'});
  const videos = [w.add(1), w.add(2)];
  const id = await add({youtubeChannel: other});
  const [{userId}] = await w.rows('SELECT userId FROM downloadstarry_sync_sources');
  const db = w.env.STARRY_ID_DB;
  for (const [index, quality] of ['YouTube（微信專用）、Odysee', 'YouTube'].entries()) {
    await db.prepare("INSERT INTO downloadstarry_history (id, userId, url, type, quality, createdAt) VALUES (?, ?, ?, 'upload', ?, 1)").bind(`h${index}`, userId, `u${index}`, quality).run();
    await db.prepare("INSERT INTO downloadstarry_video_details (userId, url, title, publishedAt, data, createdAt, updatedAt) VALUES (?, ?, 't', ?, '[]', 1, 1)").bind(userId, `u${index}`, `${stamp(videos[index].time).replace(' ', 'T')}+08:00`).run();
  }
  await start(id);
  await w.tick();
  assert.deepEqual([w.uploads.youtube.map(({title}) => title), (await read()).count.done], [['《影片2》'], 2]);
});

test('nothing goes to Odysee before a channel is chosen, then it catches up there', async () => {
  w.connected = ['youtube', 'odysee'];
  const video = w.add(1); w.add(2);
  const id = await add({targets: ['youtube', 'odysee']});
  // 一鍵上傳傳到主要頻道的影片，專用頻道還是要有。
  const [{userId}] = await w.rows('SELECT userId FROM downloadstarry_sync_sources');
  const db = w.env.STARRY_ID_DB;
  await db.prepare("INSERT INTO downloadstarry_history (id, userId, url, type, quality, createdAt) VALUES ('h', ?, 'u', 'upload', 'Odysee', 1)").bind(userId).run();
  await db.prepare("INSERT INTO downloadstarry_video_details (userId, url, title, publishedAt, data, createdAt, updatedAt) VALUES (?, 'u', 't', ?, '[]', 1, 1)").bind(userId, `${stamp(video.time).replace(' ', 'T')}+08:00`).run();
  await start(id);
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length, (await read()).count.done], [2, 0, 2]);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {settings: {odyseeChannel: 'gone'}})).code, 400);
  await w.api('POST', `/api/sync/${id}`, {settings: {odyseeChannel: 'wechat'}});
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.map(item => item.channel_id), (await read()).count.done], [2, ['wechat', 'wechat'], 2]);
});

test('Gan Jing World waits until its app may use playlists, then catches up', async () => {
  w.connected = ['youtube', 'gjw'];
  w.noLists = true;
  w.collection('健康说');
  w.add(1, ['健康说']);
  await start(await add({targets: ['youtube', 'gjw']}));
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.gjw.length, (await read()).count.done], [1, 0, 1]);
  w.noLists = false;
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.connectedAt') RETURNING 1");
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.gjw.length, w.filed.length], [1, 1, 1]);
});

test('a playlist Gan Jing World could not update is tried again without a new upload', async () => {
  w.connected = ['gjw'];
  w.collection('健康说');
  w.add(1, ['健康说']); w.add(2, ['健康说']);
  await start(await add({targets: ['gjw']}));
  w.refuse.filing = true;
  await w.tick();
  let source = await read();
  assert.deepEqual([w.uploads.gjw.length, source.count.waiting, source.count.filing, source.count.done], [2, 0, 2, 2]);
  assert.match(source.recent[0].notes[0], /沒有加入播放清單「微信安利君-健康說」/);
  w.refuse = {};
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  source = await read();
  assert.deepEqual([w.uploads.gjw.length, w.filed.length, source.count.done, source.recent[0].notes], [2, 2, 2, []]);

  // 一直放不進去也不會永遠重試。
  w.add(3, ['健康说']);
  w.refuse.filing = true;
  await w.api('POST', `/api/sync/${source.id}`, {action: 'check', pay: true});
  for (let round = 0; round < 5; round++) {
    await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
    await w.tick();
  }
  assert.deepEqual([w.uploads.gjw.length, (await read()).count.done], [3, 3]);
});

test('broken videos are retried a few times without blocking the rest', async () => {
  w.add(1); w.add(2); w.add(3);
  await start(await add());
  w.broken = title => title === '影片2';
  const before = w.calls.length;
  for (let round = 0; round < 4; round++) {
    await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
    await w.tick();
  }
  const source = await read();
  assert.deepEqual([source.count.done, source.count.failed, source.platforms, w.calls.length], [2, 1, {youtube: {total: 3, done: 2, failed: 0}}, before]);
  assert.match(source.recent.find(({status}) => status === 'failed').error, /已經過期.*不會再付費/);
});

test('an expired link is reported and never paid for again', async () => {
  for (let number = 1; number <= 9; number++) w.add(number);
  const id = await add();
  await start(id);
  await expire();
  const before = w.calls.length;
  await w.tick();
  await w.tick();
  let source = await read();
  assert.match(source.problems.upload.reason, /連續 3 支影片失敗.*過期/); // 先停下來，不一口氣把每支都試壞
  assert.deepEqual([w.uploads.youtube.length, source.count.waiting], [0, 9]);
  w.broken = null;
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  source = await read();
  assert.deepEqual([source.count.done, source.problems.upload], [6, null]); // 失敗的三支稍後再試
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  assert.deepEqual([(await read()).count.done, new Set(w.calls.slice(before))], [9, new Set(['fetch_user_videos', 'fetch_user_collections'])]); // 只有檢查新影片，沒有 fetch_video_detail
  assert.doesNotMatch(JSON.stringify(await w.api('GET', '/api/sync')), /encfilekey|token=/);

  // 太舊的網址會清空，不會留在資料庫。
  await w.rows('UPDATE downloadstarry_sync_links SET linkAt = 1 RETURNING 1');
  await w.tick();
  assert.deepEqual(await w.rows("SELECT 1 FROM downloadstarry_sync_links WHERE link != ''"), []);
});

test('stage one saves everything to Google Drive, stage two only starts by hand and reads from there', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('健康说');
  for (let number = 1; number <= 5; number++) w.add(number, number < 5 ? ['健康说'] : [], number === 2 ? {seconds: 20} : {});
  const id = await add({sorted: false, targets: ['youtube', 'gjw'], perDay: 1});
  let source = await read();
  assert.deepEqual([source.settings.backup, source.settings.publish], [true, false]);
  // 沒有勾選的合集、短影片也都要存：第一階段不篩選。
  await w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: source.lists[0].id, enabled: false}]});
  await w.tick();
  source = await read();
  assert.deepEqual([w.uploads.youtube.length, source.backup, source.count.waiting], [0, {total: 5, done: 5, left: 0, lost: 0, refused: 0, lower: 0, kept: 0, unsure: 0, covers: 5, records: 5, hourly: 30, bytes: 0}, 0]);
  assert.equal(source.folder.name, '微信安利君');
  assert.equal(source.folder.url, `https://drive.google.com/drive/folders/${w.drive.files.find(({name}) => name === '微信安利君').id}`);
  assert.equal(w.drive.files.filter(file => file.appProperties?.cover).length, 5);
  // 照合集分類，沒有合集的照月份放，封面都跟著影片。
  assert.deepEqual([/^微信安利君\/健康說\/[^/]+mp4$/, /^微信安利君\/健康說\/[^/]+-cover.jpg$/, /^微信安利君\/未分類\/2026-08\/[^/]+(mp4|jpg)$/, /^微信安利君\/[^/]+(mp4|jpg)$/].map(where => w.drive.tree().filter(path => where.test(path)).length), [4, 4, 2, 0]);

  // 網址過期後才打開第二階段：從雲端硬碟讀，不再下載或付費。
  await w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: source.lists[0].id, enabled: true}]});
  await w.api('POST', `/api/sync/${id}/sort`, {add: [{name: '日常', videos: [idOf(5)], send: true}]});
  await w.api('POST', `/api/sync/${id}`, {settings: {skipSeconds: 0}});
  await expire();
  const jobs = w.jobs.length, calls = w.calls.length;
  await start(id);
  await w.tick();
  source = await read();
  assert.deepEqual(source.platforms, {youtube: {total: 5, done: 1, failed: 0}, gjw: {total: 5, done: 0, failed: 0}});
  assert.deepEqual([source.count.done, source.count.today, source.count.waiting], [1, 1, 4]);
  assert.ok(source.resumeAt > Date.now() + 86000000 && source.resumeAt <= Date.now() + 86400000);
  // 乾淨世界後來才連接：已經上傳過的馬上補，不受每天的數量限制。
  w.connected.push('gjw');
  await w.api('POST', `/api/sync/${id}`, {settings: {}});
  await w.tick();
  source = await read();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.gjw.map(({title}) => title), source.count.done], [1, ['《影片5》'], 1]);
  assert.deepEqual([w.uploads.gjw[0].cover.mimeType, w.uploads.gjw[0].cover.image.byteLength], ['image/jpeg', 3]);
  // 隔天接著傳下一支，兩個平台都從雲端硬碟讀。
  await tomorrow();
  await w.tick();
  source = await read();
  assert.deepEqual([w.uploads.youtube.map(({title, fileSize}) => [title, fileSize]), w.uploads.gjw.length, source.count.done], [[['《影片5》', 40], ['《影片4》', 40]], 2, 2]);
  assert.match(w.uploads.youtube[1].description, /原發布時間：/);
  assert.deepEqual([w.filed.at(-1).slice(1), w.jobs.length, w.calls.length, w.drive.videos().length], [['微信安利君-健康說', 'unlisted'], jobs, calls, 5]);
  // YouTube 額度用完時，補傳照樣進行。
  await w.api('POST', `/api/sync/${id}`, {settings: {perDay: 0}});
  w.refuse = {youtube: {status: 403, error: 'quotaExceeded'}, gjw: {error: '乾淨世界暫時無法使用'}};
  await w.tick();
  w.refuse = {};
  await w.rows("UPDATE downloadstarry_sync_videos SET status = 'waiting', done = json_remove(done, '$.gjw'), uploadedAt = 1 WHERE json_extract(done, '$.gjw.id') IS NOT NULL RETURNING 1");
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.gjw.length, w.jobs.length], [2, 4, jobs]);

  // 兩個開關互不影響，關掉再打開，進度都記得。
  await w.api('POST', `/api/sync/${id}`, {action: 'pause'});
  await tomorrow();
  await w.tick();
  source = await read();
  assert.deepEqual([w.uploads.youtube.length, source.settings.backup, source.settings.publish, source.platforms.youtube.done, source.platforms.gjw.done], [2, true, false, 2, 2]);
  await start(id);
  await w.api('POST', `/api/sync/${id}`, {action: 'resume'});
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  assert.equal((await read()).platforms.youtube.done, 5);
});

test('a video that is not in Google Drive yet is saved there on its way to the platforms', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.add(1); w.add(2);
  const id = await add({perDay: 1});
  await start(id);
  await w.tick();
  const {backup, count} = await read();
  assert.deepEqual([backup.done, count.done, w.jobs.filter(kind => kind === 'video').length, w.drive.videos().length], [2, 1, 2, 2]); // 每支只下載一次
  // 關掉第一階段：不再存，影片直接從微信的網址傳。
  w.add(3);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.api('POST', `/api/sync/${id}`, {settings: {backup: false}});
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.drive.videos().length], [2, 2]);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true})).code, 400); // 檢查新影片屬於第一階段
});

test('filters decide what goes to the platforms, in batches, and never repeat a video', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('紐崔萊');
  w.add(1, [], {seconds: 200}); w.add(2, ['紐崔萊'], {seconds: 50}); w.add(3, [], {seconds: 90, title: "农场's 第一天"}); w.add(4, [], {seconds: 45}); w.add(5, ['紐崔萊'], {seconds: 300}); w.add(6, [], {seconds: 30});
  const id = await add({perDay: 1});
  const nutrilite = (await read()).lists[0].id;
  const set = async settings => w.api('POST', `/api/sync/${id}`, {settings});
  const batch = fields => ({list: '', seconds: 0, most: 0, from: '', to: '', words: '', tags: '', ...fields});
  let source = await set({batches: [{list: "x' OR 1=1 --", seconds: 'abc', most: -1, from: '2026-99-99', to: "2026-08-01'", words: ' <b>  農場 '}]});
  assert.deepEqual(source.settings.batches, [batch({words: 'b 農場'})]);
  // 每一種條件單獨看，符合的有幾支；短影片一律不算。
  const count = async fields => (await set({batches: [fields]})).count.total;
  assert.deepEqual([await count({seconds: 180}), await count({most: 60}), await count({seconds: 60, most: 180}), await count({list: nutrilite}), await count({})], [2, 2, 1, 2, 5]);
  assert.deepEqual([await count({from: '2026-08-04'}), await count({to: '2026-08-04'}), await count({from: '2026-08-04', to: '2026-08-04'})], [3, 3, 1]);
  assert.deepEqual([await count({words: '農場'}), await count({words: "农场's"}), await count({words: '農場 沒有'}), await count({words: "' OR 1=1 --"})], [1, 1, 0, 0]);
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/videos`)).counts.excluded, 6);

  const batches = [{seconds: 180}, {list: nutrilite}, {seconds: 60}];
  await set({batches});
  await start(id);
  const calls = w.calls.length;
  await w.tick();
  source = await read();
  const tally = (total, done) => ({total, done, platforms: {youtube: done}});
  assert.deepEqual(source.batches, [tally(2, 1), tally(1, 0), tally(1, 0), tally(1, 0)]);
  // 第一階段不受條件影響，全部都存。
  assert.deepEqual([w.uploads.youtube[0].title, w.drive.videos().length, source.platforms.youtube.total, source.count.short], ['《影片5》', 6, 4, 1]);
  for (const title of ['《影片1》', '《影片2》', "《农场's 第一天》"]) {
    await tomorrow();
    await w.tick();
    assert.equal(w.uploads.youtube.at(-1).title, title);
  }
  // 都不符合的不傳，除非擁有者說剩下的也要。
  await tomorrow();
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, (await read()).count.waiting], [4, 0]);
  const jobs = w.jobs.length;
  source = await set({batches: [{list: nutrilite}], rest: true});
  assert.deepEqual([source.count.total, source.count.done], [5, 4]); // 換了條件，已經傳過的還是記得
  await w.tick();
  assert.deepEqual([w.uploads.youtube.map(({title}) => title), w.jobs.length, w.calls.length], [['《影片5》', '《影片1》', '《影片2》', "《农场's 第一天》", '《影片4》'], jobs, calls]);
});

test('the Google Drive folder can be named and renamed', async () => {
  w.connected = ['gdrive'];
  w.add(1); w.add(2);
  const id = await add({sorted: false, driveFolder: '  安利君 <影片> '});
  await w.tick();
  const files = () => w.drive.tree().filter(path => /\.(mp4|jpg)$/.test(path)).map(path => path.replace(/\d{4}-\d\d-\d\d 07.00 /, '')).sort();
  assert.deepEqual(files(), ['《影片1》-cover.jpg', '《影片1》.mp4', '《影片2》-cover.jpg', '《影片2》.mp4'].map(name => `安利君 影片/未分類/2026-08/${name}`));

  // 改名：同一個資料夾，已經存好的影片都還在，之後的影片也存進去。
  const folders = w.drive.files.filter(({mimeType}) => mimeType.endsWith('folder')).length;
  const {url} = (await read()).folder;
  await w.api('POST', `/api/sync/${id}`, {settings: {driveFolder: '我的影片'}});
  assert.deepEqual((await read()).folder, {name: '我的影片', url});
  w.add(3);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.deepEqual(files().map(path => path.replace(/《.*/, '')), Array(6).fill('我的影片/未分類/2026-08/'));
  assert.equal(w.drive.files.filter(({mimeType}) => mimeType.endsWith('folder')).length, folders);
});

test('changing names never opens a second folder, even while a round is running', async () => {
  w.connected = ['gdrive'];
  w.collection('健康说');
  for (let number = 1; number <= 6; number++) w.add(number, number % 2 ? ['健康说'] : []);
  const id = await add({sorted: false});
  const rename = settings => w.api('POST', `/api/sync/${id}`, {settings});
  const {handle} = w.drive;
  let step = 0;
  w.drive.handle = async (url, init) => {
    if (url.pathname.startsWith('/upload/') && !init.method?.startsWith('PUT') && [3, 5].includes(++step)) await rename({driveFolder: step === 3 ? '改到一半' : '改好了'});
    return handle(url, init);
  };
  await w.tick();
  await w.tick();
  assert.deepEqual(w.drive.files.filter(({mimeType}) => mimeType.endsWith('folder')).map(({name}) => name).sort(), ['健康說', '未分類', '2026-08', '改好了'].sort());
  assert.ok(w.drive.videos().length === 6 && w.drive.videos().every(file => w.drive.path(file).startsWith('改好了/')));

  // 沒有取名的資料夾和帳號同名；資料夾建立以後，只改帳號名稱不會動到它，播放清單的開頭會跟著變。
  await rename({driveFolder: ''});
  assert.equal((await read()).folder.name, '微信安利君');
  const {settings, lists} = await w.api('POST', `/api/sync/${id}`, {name: ' 微信安利- '});
  assert.deepEqual([(await read()).name, settings.prefix, settings.driveFolder, (await read()).folder.name, lists.map(({title}) => title)], ['微信安利', '微信安利-', '微信安利君', '微信安利君', ['微信安利-健康說']]);
});

test('covers saved in one big folder are moved next to their videos and named after them, without downloading again', async () => {
  w.connected = ['gdrive'];
  w.collection('健康说');
  // 三支同名的影片，其中兩支同一天。
  for (const [number, more] of [[1, {}], [2, {}], [3, {time: at(2) + 60}]]) w.add(number, number === 3 ? [] : ['健康说'], more);
  w.add(4); w.add(5);
  await add({sorted: false});
  await w.tick(); await w.tick();
  const {files} = w.drive, home = files.find(({name}) => name === '微信安利君'), FOLDER = home.mimeType;
  const of = (kind, number) => files.find(({appProperties}) => appProperties?.[kind] === idOf(number)), where = file => w.drive.path(file);
  // 還原成舊版的樣子：封面全部在同一個資料夾，名稱沒有日期；影片的檔名沒有時間；沒有合集的在最外層。
  const covers = w.drive.add({name: '封面', mimeType: FOLDER, parents: [home.id], appProperties: {folder: (await sha256(`source/x/封面`)).slice(0, 40)}});
  for (const number of [1, 2, 3, 4, 5]) {
    const date = stamp(w.videos[number - 1].time).slice(0, 10);
    Object.assign(of('video', number), {name: `${date} 明見.mp4`}, number > 2 && {parents: [home.id]});
    Object.assign(of('cover', number), {name: '明見.jpg', parents: [covers.id]});
  }
  of('video', 4).name = '我改的名字.mp4'; // 擁有者自己改過
  of('cover', 5).deleted = true;
  await w.rows("UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.gdrive.lists', json(CASE WHEN json_extract(done, '$.gdrive.lists[0]') = '-' THEN '[]' ELSE json_extract(done, '$.gdrive.lists') END)) RETURNING 1");
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.paired', '$.arranged') RETURNING 1");
  const {puts} = w.drive, spent = [w.calls.length, w.jobs.length];
  await w.tick(); await w.tick();
  assert.deepEqual([1, 2, 3, 4].map(number => [where(of('video', number)), where(of('cover', number))]), [
    ['微信安利君/健康說/2026-08-02 07.00 明見.mp4', '微信安利君/健康說/2026-08-02 07.00 明見-cover.jpg'],
    ['微信安利君/健康說/2026-08-03 07.00 明見.mp4', '微信安利君/健康說/2026-08-03 07.00 明見-cover.jpg'],
    ['微信安利君/未分類/2026-08/2026-08-03 07.01 明見.mp4', '微信安利君/未分類/2026-08/2026-08-03 07.01 明見-cover.jpg'],
    ['微信安利君/未分類/2026-08/我改的名字.mp4', '微信安利君/未分類/2026-08/我改的名字-cover.jpg'],
  ]);
  assert.equal(where(of('video', 5)), '微信安利君/未分類/2026-08/2026-08-06 07.00 明見.mp4'); // 封面被刪掉的，影片照樣放好
  assert.deepEqual([w.drive.puts, files.some(({shortcutDetails}) => shortcutDetails), [w.calls.length, w.jobs.length]], [puts, false, spent]);
  assert.ok(!covers.trashed && !files.some(({parents, deleted}) => parents.includes(covers.id) && !deleted), '空了的資料夾留給擁有者自己刪');
  const before = w.drive.calls.length;
  await w.tick();
  assert.equal(w.drive.calls.length, before); // 整理好以後不再每一輪都查
});

test('videos go straight from WeChat to Google Drive, and through the container only when that fails', async () => {
  w.connected = ['youtube', 'gdrive'];
  const total = 600007, whole = Buffer.alloc(total, 'starry'), head = 256 * 1024, asked = [], cut = [1000], plain = w.fetch, errors = [], {error} = console;
  w.direct = url => {
    assert.match(url, /#.*key=/);
    return Response.json({url: `https://finder.video.qq.com/best?token=SECRET&n=${url.match(/251\/(\d+)/)[1]}`, headers: {Referer: 'https://channels.weixin.qq.com/'}, size: total, head: whole.subarray(0, head).toString('base64')});
  };
  let answer = (from, to) => {
    const body = whole.subarray(from, to + 1), kept = to > from ? cut.shift() : 0;
    return new Response(kept ? new ReadableStream({start(stream) { stream.enqueue(body.subarray(0, kept)); stream.error(new TypeError('reset')); }}) : body, {status: 206, headers: {'Content-Range': `bytes ${from}-${to}/${total}`}});
  };
  w.fetch = globalThis.fetch = async (url, init = {}) => {
    if (new URL(url).hostname !== 'finder.video.qq.com') return plain(url, init);
    assert.equal(init.headers.Referer, 'https://channels.weixin.qq.com/');
    const [, from, to] = init.headers.Range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
    asked.push(from);
    return answer(from, to);
  };
  console.error = (...words) => errors.push(words.join(' '));
  try {
    w.add(1);
    const id = await add({perDay: 1});
    await w.tick();
    // 中途斷線一次，接著傳；內容和原檔一模一樣，影片沒有經過容器。
    assert.ok(w.drive.videos()[0].bytes.equals(whole));
    assert.deepEqual([w.jobs, asked.every(from => from >= head)], [['youtube-cover'], true]);
    assert.equal((await w.rows('SELECT size FROM downloadstarry_sync_files'))[0].size, total);

    // 分好幾段讀也一樣；開頭不可以和後面一起讀。
    const video = await openDirect(w.env, 'https://finder.video.qq.com/251/1/a?b=1#key=1'), parts = [[0, 10], [10, head], [head, head + 20], [500000, total]];
    for (const [from, to] of parts) assert.ok(Buffer.from(await new Response(await video.read(from, to)).arrayBuffer()).equals(whole.subarray(from, to)), `${from}-${to}`);
    await assert.rejects(video.read(head - 5, head + 9), /on its own/);

    // 微信不肯直接給、大小對不上，或容器還沒準備好：照舊由容器下載。
    const refused = [() => { answer = () => new Response('no', {status: 403}); }, () => { answer = (from, to) => new Response('x', {status: 206, headers: {'Content-Range': `bytes ${from}-${to}/9`}}); }, () => { w.direct = null; }];
    for (const [index, change] of refused.entries()) {
      change();
      w.add(index + 2);
      await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
      await w.tick();
      assert.deepEqual([w.jobs.filter(kind => kind === 'video').length, w.drive.videos().length, w.drive.videos().at(-1).bytes.length], [index + 1, index + 2, 40]);
    }
    assert.ok(errors.length && !errors.some(line => line.includes('SECRET')), '授權網址不可以寫進紀錄');
  } finally { console.error = error; }
});

test('a direct transfer that keeps breaking is handed to the container at once', async () => {
  w.connected = ['youtube', 'gdrive'];
  const plain = w.fetch, {error} = console;
  let reads = 0;
  w.direct = () => Response.json({url: 'https://finder.video.qq.com/best', headers: {}, size: 40, head: Buffer.alloc(8).toString('base64')});
  globalThis.fetch = async (url, init = {}) => {
    if (new URL(url).hostname !== 'finder.video.qq.com') return plain(url, init);
    return reads++ ? new Response('busy', {status: 503}) : new Response('x', {status: 206, headers: {'Content-Range': 'bytes 8-8/40'}});
  };
  console.error = () => {};
  try {
    w.add(1);
    await add({perDay: 1});
    await w.tick();
    assert.deepEqual([w.drive.videos().length, w.jobs.filter(kind => kind === 'video').length, reads > 1], [1, 1, true]);
    assert.deepEqual(await w.rows('SELECT size, tries FROM downloadstarry_sync_files'), [{size: 40, tries: 0}]);
  } finally { console.error = error; }
});

test('a video saved without its cover is not saved twice, and a deleted one is left alone', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.add(1); w.add(2);
  const id = await add({perDay: 1});
  // 影片存好了，記錄之前被中斷。
  const file = w.drive.add({name: '影片1.mp4', mimeType: 'video/mp4', appProperties: {video: idOf(1)}, bytes: Buffer.alloc(40)});
  await w.env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_videos SET done = ? WHERE videoId = ?").bind(JSON.stringify({gdrive: {id: file.id}}), idOf(1)).run();
  await w.tick();
  assert.deepEqual([w.jobs.sort(), w.drive.videos().length], [['video', 'youtube-cover', 'youtube-cover'], 2]);
  assert.deepEqual((await w.rows('SELECT fileId, coverId FROM downloadstarry_sync_files ORDER BY videoId')).map(row => Boolean(row.fileId && row.coverId)), [true, true]);

  // 擁有者從硬碟刪掉的：網址還能用就用網址，但不會再存一次。
  for (const video of w.drive.videos()) video.deleted = true;
  await start(id);
  await w.tick();
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.drive.videos().length], [1, 2]);
});

test('files saved before are moved into the folders of their collections, without uploading again', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('健康说'); w.collection('纽崔莱');
  for (let number = 1; number <= 4; number++) w.add(number, number === 1 ? [] : number === 2 ? ['纽崔莱'] : ['健康说']);
  const id = await add({sorted: false});
  const where = () => w.drive.videos().map(file => w.drive.path(file).replace(/[^/]+$/, '')).sort();
  await w.tick();
  const sorted = ['微信安利君/未分類/2026-08/', '微信安利君/健康說/', '微信安利君/健康說/', '微信安利君/紐崔萊/'].sort();
  assert.deepEqual([where(), (await read()).backup.done], [sorted, 4]);

  // 以前的版本全部放在最外層；其中一支被擁有者刪掉，一個資料夾被改了名字。
  const home = w.drive.files.find(({name}) => name === '微信安利君'), {puts} = w.drive;
  for (const file of w.drive.videos()) file.parents = [home.id];
  w.drive.files.find(({name}) => name === '健康說').name = '健康';
  w.drive.videos().find(({appProperties}) => appProperties.video === idOf(4)).deleted = true;
  await w.rows("UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.gdrive.lists', json('[]')) RETURNING 1");
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.arranged') RETURNING 1");
  const {handle} = w.drive;
  let busy = true;
  w.drive.handle = async (url, init) => init?.method === 'PATCH' && busy ? Response.json({error: {errors: [{reason: 'userRateLimitExceeded'}]}}, {status: 403}) : handle(url, init);
  await w.tick();
  assert.deepEqual(where(), Array(4).fill('微信安利君/')); // Google 忙不過來：下一輪再搬
  busy = false;
  await w.tick();
  assert.deepEqual([where(), w.drive.puts], [['微信安利君/', '微信安利君/未分類/2026-08/', '微信安利君/健康/', '微信安利君/紐崔萊/'].sort(), puts]);
  assert.deepEqual((await w.rows("SELECT videoId FROM downloadstarry_sync_files WHERE fileId = ''")).map(({videoId}) => videoId), [idOf(4)]);

  // 全部放好以後，不再每一輪都查。
  await w.tick();
  const before = w.drive.calls.length;
  await w.tick();
  assert.deepEqual([w.drive.calls.length, (await w.rows("SELECT json_extract(state, '$.arranged') AS a FROM downloadstarry_sync_sources"))[0].a], [before, 1]);

  // 對方後來才把影片放進合集：下次讀完合集就從「未分類」搬過去，封面也跟著。
  w.collections[0].videos.push(w.videos.find(video => video.id === idOf(1)));
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.listedAt', 1) RETURNING 1");
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick(); await w.tick();
  assert.deepEqual(['video', 'cover'].map(kind => w.drive.path(w.drive.files.find(({appProperties}) => appProperties?.[kind] === idOf(1))).split('/')[1]), ['健康', '健康']);
  assert.ok(!w.drive.files.some(({shortcutDetails}) => shortcutDetails));
});

test('videos without a collection get three suggestions: hashtags first, then the title', async () => {
  for (const name of ['纽崔莱', '体重管理', '节气养生', '小故事']) w.collection(name);
  let number = 0;
  const some = (count, lists, title, tags) => Array.from({length: count}, () => w.add(++number, lists, {title: `${title}${number}`, tags})).at(-1).id;
  some(4, ['纽崔莱'], '蛋白粉怎麼吃', '#安利#蛋白粉'); some(4, ['体重管理'], '運動之後要吃什麼', '#安利#控糖'); some(4, ['节气养生'], '立春喝什麼茶', '#安利#節氣');
  const byTag = some(1, [], '立春喝什麼茶', '#安利#控糖'), byTitle = some(1, [], '蛋白粉怎麼吃', '#安利'), byName = some(1, [], '今天的小故事', '#別的'), nothing = some(1, [], '？', '#安利');
  w.page = 50;
  const id = await add({sorted: false});
  const {code, lists, videos, sorted} = await w.api('GET', `/api/sync/${id}/sort`), name = new Map(lists.map(list => [list.id, list.name])), found = new Map(videos.map(video => [video.id, video]));
  const picks = video => found.get(video).picks.map(({list, by}) => [name.get(list), by]);
  assert.deepEqual([code, lists.map(({name: list, total, own, enabled}) => [list, total, own, enabled]), sorted], [200, [['紐崔萊', 4, false, true], ['体重管理', 4, false, true], ['节气养生', 4, false, true], ['小故事', 0, false, true]], []]);
  assert.deepEqual([...found.keys()].sort(), [byTag, byTitle, byName, nothing].sort(), '只列沒有分類的');
  assert.deepEqual(picks(byTag).slice(0, 2), [['体重管理', 'tags'], ['节气养生', 'title']], '標籤優先於標題');
  assert.deepEqual([found.get(byTag).tags, found.get(byTag).picks[0].tags], [['控糖', '安利'], [0]], '標出對得上的標籤；每支都有的 #安利 不算');
  assert.deepEqual(picks(byTitle)[0], ['紐崔萊', 'title']);
  assert.deepEqual(picks(byName)[0], ['小故事', 'title'], '還沒有影片的分類，標題寫到名稱也會建議');
  assert.deepEqual([found.get(nothing).level, picks(nothing)], ['', []], '看不出來就不亂猜');
  const {video} = await w.api('GET', `/api/sync/${id}/sort?video=${byTag}&lists=${found.get(byTag).picks.map(({list}) => list)},x`);
  assert.deepEqual([video.title, video.tags, video.reasons.length === found.get(byTag).picks.length, video.reasons[0].words], [found.get(byTag).title, ['安利', '控糖'], true, ['控糖']], '每一列的判斷依據');
  assert.match(video.reasons[0].like[0], /運動之後要吃什麼|运动之后要吃什么/);
  assert.equal((await w.api('GET', `/api/sync/${id}/sort?video=999`)).code, 404);
  assert.equal(w.calls.filter(call => call === 'fetch_collection_videos').length, 3 + 0, '建議不查 TikHub');
});

test('suggestions come from the lists this channel already had on WeChat; the owner\'s own lists only fill in', () => {
  const lists = ['一', '二', '三'].map(id => ({id, name: `清單${id}`})), mine = {id: 'own-1', name: '海外研討會', own: true};
  const video = (tags, ...inside) => ({tags: tags.split(' '), title: '', caption: '', lists: inside});
  const known = [...lists.flatMap(({id}) => [video(`標籤${id}`, id), video(`標籤${id}`, id)]), video('海外 研討', 'own-1'), video('海外 研討', 'own-1')];
  const ask = (tags, all = [mine, ...lists]) => { const asked = video(tags); return suggest(all, [...known, asked]).get(asked).picks.map(({list}) => list); };
  assert.deepEqual(ask('標籤二'), ['二'], '沒有線索的不湊數');
  assert.deepEqual(ask('海外 研討 標籤一 標籤二 標籤三').at(-1), 'own-1', '自己建立的最像，也排在微信的後面');
  assert.deepEqual([ask('海外 研討 標籤一 標籤二 標籤三').length, ask('海外 標籤一 標籤二 標籤三').includes('own-1')], [3, false], '沒有比微信的像，就不佔前三名');
  assert.deepEqual(ask('海外 研討'), ['own-1'], '只有自己的有線索');
  const asked = {...video('標籤二'), title: '清單三的故事'};
  assert.deepEqual(explain(lists, [...known, asked], asked, ['二', '三', '一']).map(({list, named, words}) => [list, named, words]), [['二', false, ['標籤二']], ['三', true, []], ['一', false, []]], '對到哪些字、有沒有寫到名稱');
});

test('the owner files videos into old and new categories, and Google Drive, the data file and the playlists follow', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('健康说');
  for (let number = 1; number <= 5; number++) w.add(number, number === 1 ? ['健康说'] : []);
  const id = await add({sorted: false, publish: true}), sort = body => w.api('POST', `/api/sync/${id}/sort`, body), look = () => w.api('GET', `/api/sync/${id}/sort`);
  const where = number => ['video', 'cover', 'data'].flatMap(kind => w.drive.files.filter(({appProperties, trashed}) => appProperties?.[kind] === idOf(number) && !trashed)).map(file => w.drive.path(file).split('/').slice(1, -1).join('/'));
  const inside = number => JSON.parse(w.drive.files.find(({appProperties}) => appProperties?.data === idOf(number)).bytes.toString())['分類'] ?? JSON.parse(w.drive.files.find(({appProperties}) => appProperties?.data === idOf(number)).bytes.toString());
  await w.tick(); await w.tick();
  assert.deepEqual([where(2), w.uploads.youtube.length, w.items.length], [Array(3).fill('未分類/2026-08'), 1, 1]);
  assert.match((await w.api('GET', `/api/sync/${id}/sort?video=${idOf(2)}`)).video.file, /^2026-08-\d\d \d\d\.\d\d .+\.mp4$/, '判斷依據裡的檔名是雲端硬碟裡的');
  const old = (await look()).lists[0].id, calls = w.calls.length;

  for (const [body, code] of [[{}, 400], [{add: [{list: 'x', videos: [idOf(2)]}]}, 404], [{add: [{name: ' ', videos: [idOf(2)]}]}, 400], [{add: [{list: old, videos: []}]}, 400], [{add: [{list: old, videos: ['a']}]}, 400]]) assert.equal((await sort(body)).code, code, JSON.stringify(body));
  const done = await sort({add: [{list: old, videos: [idOf(2), idOf(1), '999']}, {name: '小故说', videos: [idOf(3), idOf(4)], send: true}, {name: '小 故說', videos: [idOf(5)]}]});
  assert.deepEqual([done.code, done.added, done.to[1] === done.to[2]], [200, 4, true], '本來就在裡面的、不存在的不算；同名的是同一個分類');
  let state = await look();
  assert.deepEqual([state.videos, state.lists.map(({name, total, own, enabled}) => [name, total, own, enabled])], [[], [['健康說', 2, false, true], ['小故說', 3, true, true]]]);
  assert.deepEqual(state.sorted.map(({id: video, filed}) => [video, filed]), [5, 4, 3, 2].map(number => [idOf(number), false]));
  await new Promise(resolve => setTimeout(resolve, 5));
  await w.tick(); await w.tick();
  state = await look();
  assert.deepEqual([where(2), where(3), state.sorted.every(({filed}) => filed)], [Array(3).fill('健康說'), Array(3).fill('小故說'), true]);
  assert.match(JSON.stringify(inside(3)), /小故說/);
  assert.ok(!w.drive.files.some(({shortcutDetails}) => shortcutDetails));
  // 分好就自動傳，並放進播放清單；已經上傳的不重傳。
  assert.deepEqual([w.uploads.youtube.length, w.items.length, w.playlists.map(({title}) => title)], [5, 5, ['微信安利君｜紐崔萊', '微信安利君-健康說', '微信安利君-小故說']]);

  // 重讀微信的清單：自己分的還在，也不會拿自己的分類去付費查詢。
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.listedAt', 1) RETURNING 1");
  assert.equal(w.calls.length, calls);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.deepEqual([(await look()).lists.map(({name, total}) => [name, total]), w.calls.slice(calls).filter(call => call === 'fetch_collection_videos').length], [[['健康說', 2], ['小故說', 3]], 0]);

  // 每支影片只能屬於一個分類：已經有分類的不能再放進另一個，要換就同時從原本的移出來；微信分的不能換。
  const mine = state.lists[1].id, home = async number => {
    const [{done: saved}] = await w.rows(`SELECT done FROM downloadstarry_sync_videos WHERE videoId = '${idOf(number)}'`), {youtube} = JSON.parse(saved);
    return w.items.filter(({videoId}) => videoId === youtube.id).map(({playlistId}) => w.playlists.find(({id: list}) => list === playlistId).title);
  };
  for (const [body, code] of [[{add: [{list: old, videos: [idOf(3)]}]}, 409], [{add: [{list: mine, videos: [idOf(1)]}]}, 409], [{add: [{list: mine, videos: [idOf(1)]}], remove: [{list: old, videos: [idOf(1)]}]}, 409], [{add: [{list: old, videos: [idOf(3)]}, {name: '第三個', videos: [idOf(3)]}], remove: [{list: mine, videos: [idOf(3)]}]}, 400]]) {
    const answer = await sort(body);
    assert.deepEqual([answer.code, /只能屬於一個播放清單/.test(answer.error)], [code, true], JSON.stringify(body));
  }
  assert.deepEqual((await look()).lists.map(({name, total}) => [name, total]), [['健康說', 2], ['小故說', 3]], '不接受的完全沒有改');
  assert.deepEqual(await home(3), ['微信安利君-小故說']);
  assert.deepEqual([(await sort({add: [{list: old, videos: [idOf(3)]}], remove: [{list: mine, videos: [idOf(3)]}]})).code], [200]);
  await new Promise(resolve => setTimeout(resolve, 5));
  await w.tick(); await w.tick();
  assert.deepEqual([await home(3), await home(4), w.items.length, w.uploads.youtube.length], [['微信安利君-健康說'], ['微信安利君-小故說'], 5, 5], '從原本的播放清單拿掉，沒有重新上傳');
  assert.equal(w.drive.files.filter(({shortcutDetails, trashed}) => shortcutDetails && !trashed).length, 0, '硬碟也只放在一個資料夾');

  // 移出來：檔案搬回「未分類」。微信分的不能動。
  const back = await sort({remove: [{list: old, videos: [idOf(1), idOf(2)]}]});
  assert.deepEqual([back.code, back.removed], [200, 1]);
  await new Promise(resolve => setTimeout(resolve, 5));
  await w.tick(); await w.tick();
  state = await look();
  assert.deepEqual([where(1), where(2), where(3), where(4)], [Array(3).fill('健康說'), Array(3).fill('未分類/2026-08'), Array(3).fill('健康說'), Array(3).fill('小故說')]);
  assert.equal(w.drive.files.filter(({shortcutDetails, trashed}) => shortcutDetails && !trashed).length, 0);
  assert.deepEqual([state.videos.map(({id: video}) => video), (await w.rows('SELECT COUNT(*) AS n FROM downloadstarry_sync_sorted WHERE gone = 1'))[0].n], [[idOf(2)], 0]);
  assert.ok((await w.rows('SELECT COUNT(*) AS n FROM downloadstarry_sync_members GROUP BY sourceId, videoId')).every(({n}) => n === 1));
  assert.equal(w.drive.videos().length, 5, '沒有重新上傳');
});

test('the owner moves videos that WeChat had filed, and Google Drive, YouTube and the Odysee title follow', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  w.collection('看世界'); w.collection('健康說');
  for (let number = 1; number <= 3; number++) w.add(number, ['看世界'], {seconds: number * 100});
  const id = await add({name: '微信安利', targets: ['youtube', 'odysee'], odyseeChannel: 'main', publish: true}), sort = body => w.api('POST', `/api/sync/${id}/sort`, body);
  await w.tick(); await w.tick();
  const [world, health] = (await read()).lists.map(list => list.id), move = (list, numbers, more = {}) => sort({add: [{...list, videos: numbers.map(idOf), move: true, ...more}]});
  const home = async number => { const {youtube} = JSON.parse((await w.rows(`SELECT done FROM downloadstarry_sync_videos WHERE videoId = '${idOf(number)}'`))[0].done); return w.items.filter(({videoId}) => videoId === youtube.id).map(({playlistId}) => w.playlists.find(({id: list}) => list === playlistId).title).join(); };
  const folder = number => w.drive.files.filter(({appProperties, trashed}) => appProperties?.video === idOf(number) && !trashed).map(file => w.drive.path(file).split('/')[1]).join(), titles = () => w.renewed.filter(([platform]) => platform === 'odysee').map(([, {title}]) => title);
  const settle = async () => { await new Promise(resolve => setTimeout(resolve, 5)); await w.tick(); await w.tick(); };
  assert.deepEqual([await home(1), folder(1), titles()], ['微信安利-看世界', '看世界', []]);

  // 沒有寫 move 的照樣擋；改放到原本的分類什麼都不做。
  assert.equal((await sort({add: [{list: health, videos: [idOf(1)]}]})).code, 409);
  const same = await move({list: world}, [1, 2]);
  await settle();
  assert.deepEqual([same.code, same.moved, same.added, titles()], [200, 0, 0, []]);

  const done = await move({list: health}, [1, 2]);
  assert.deepEqual([done.code, done.moved, done.added, done.lists.map(({name, total}) => [name, total])], [200, 2, 2, [['看世界', 1], ['健康說', 2]]]);
  await settle();
  assert.deepEqual([await home(1), await home(2), await home(3), folder(1), folder(3)], ['微信安利-健康說', '微信安利-健康說', '微信安利-看世界', '健康說', '看世界']);
  assert.deepEqual(titles().sort(), ['微信安利-健康說 | 《影片1》', '微信安利-健康說 | 《影片2》']);
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length, w.drive.videos().length, w.drive.files.filter(({shortcutDetails, trashed}) => shortcutDetails && !trashed).length], [3, 3, 3, 0], '沒有重傳，也沒有捷徑');

  // 重讀微信的清單不會改回去，也不會一直重讀。
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.listedAt', 1) RETURNING 1");
  await w.rows('UPDATE downloadstarry_sync_lists SET seen = 0 RETURNING 1');
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await settle();
  assert.deepEqual((await read()).lists.map(({name, all}) => [name, all]), [['看世界', 1], ['健康說', 2]]);

  // 不符合「要傳哪些影片」的，已經上傳的也會換；放進新分類，再放回來，空的新分類會消失。
  await w.api('POST', `/api/sync/${id}`, {settings: {maxSeconds: 150}});
  const [fresh] = (await move({name: '新的'}, [3])).to;
  await settle();
  assert.deepEqual([await home(3), folder(3), titles().at(-1)], ['微信安利-新的', '新的', '微信安利-新的 | 《影片3》']);
  await w.rows(`UPDATE downloadstarry_sync_lists SET youtubeId = '' WHERE listId = '${fresh}' RETURNING 1`);
  await move({list: world}, [3]);
  await settle();
  assert.deepEqual([(await read()).lists.map(({name}) => name), folder(3), (await w.rows('SELECT COUNT(*) AS n FROM downloadstarry_sync_sorted WHERE filed = 0 OR gone = 1'))[0].n], [['看世界', '健康說'], '看世界', 0]);
  assert.ok((await w.rows('SELECT COUNT(*) AS n FROM downloadstarry_sync_members GROUP BY sourceId, videoId')).every(({n}) => n === 1));
});

test('playlists: an empty one is created, a whole one is merged into another, and every video stays in one playlist', async () => {
  w.connected = ['gdrive'];
  w.collection('看世界'); w.collection('健康说');
  for (let number = 1; number <= 5; number++) w.add(number, number < 4 ? ['看世界'] : number === 4 ? ['健康说'] : []);
  const id = await add({name: '微信安利', sorted: false}), sort = body => w.api('POST', `/api/sync/${id}/sort`, body);
  await w.tick();
  const lists = async () => Object.fromEntries((await read()).lists.map(({name, all, enabled}) => [name, [all, enabled]])), idFor = async name => (await read()).lists.find(list => list.name === name).id;
  for (const [body, code] of [[{create: '海外研討會'}, 200], [{create: '海外 研讨会'}, 409], [{create: '海外研討會'}, 409], [{create: '其他'}, 400], [{create: ' '}, 400]]) assert.equal((await sort(body)).code, code, JSON.stringify(body));
  assert.deepEqual((await lists())['海外研討會'], [0, false]);
  const [world, health, mine] = [await idFor('看世界'), await idFor('健康說'), await idFor('海外研討會')];
  for (const [merge, code] of [[{list: world, to: world}, 400], [{list: world, to: 'x'}, 404], [{list: 'x', to: world}, 404], [{list: world}, 400], [{list: mine, to: world}, 400]]) assert.equal((await sort({merge})).code, code, JSON.stringify(merge));
  assert.equal((await sort({merge: {list: world, to: mine, send: true}})).moved, 3);
  assert.deepEqual([(await lists())['海外研討會'], (await lists())['看世界'][0]], [[3, true], 0]);
  assert.equal((await sort({merge: {list: health, name: '海外研討會'}})).moved, 1); // 同名的用現有的
  assert.equal((await sort({merge: {list: mine, name: '新的一個'}})).moved, 4);
  assert.deepEqual([(await lists())['新的一個'], '海外研討會' in await lists()], [[4, false], false]);
  await w.tick();
  assert.ok((await w.rows('SELECT COUNT(*) AS n FROM downloadstarry_sync_members GROUP BY sourceId, videoId')).every(({n}) => n === 1));
  assert.equal((await w.api('GET', `/api/sync/${id}/sort?list=${world}`)).list.total, 0);
});

test('the owner renames and deletes their own categories, and Google Drive, YouTube and Odysee follow', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  w.collection('看世界');
  for (let number = 1; number <= 3; number++) w.add(number, number === 1 ? ['看世界'] : []);
  const id = await add({name: '微信安利', sorted: false, targets: ['youtube', 'odysee'], odyseeChannel: 'main', publish: true}), sort = body => w.api('POST', `/api/sync/${id}/sort`, body), settle = async () => { await new Promise(resolve => setTimeout(resolve, 5)); await w.tick(); await w.tick(); };
  await w.tick();
  const [mine] = (await sort({add: [{name: '海外研討會', videos: [idOf(2), idOf(3)], send: true}]})).to, [world] = (await read()).lists.map(list => list.id);
  await settle();
  const folder = number => w.drive.files.filter(({appProperties, trashed}) => appProperties?.video === idOf(number) && !trashed).map(file => w.drive.path(file).split('/')[1]).join(), names = () => w.playlists.map(({title}) => title), titles = () => w.renewed.filter(([platform]) => platform === 'odysee').map(([, {title}]) => title).sort();
  assert.deepEqual([folder(2), names().at(-1)], ['海外研討會', '微信安利-海外研討會']);
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/sort?list=${mine}`)).list, {id: mine, name: '海外研討會', total: 2, youtube: 2, loose: 0, odysee: 2, made: true});

  // 微信的不能改；沒有名稱、籠統的、重複的、沒有變的都不接受。
  for (const [body, code] of [[{rename: {list: world, name: '新'}}, 409], [{delete: world}, 409], [{delete: 'own-x'}, 404], [{rename: {list: mine, name: ' '}}, 400], [{rename: {list: mine, name: '其他'}}, 400], [{rename: {list: mine, name: '看世界'}}, 409], [{rename: {list: mine, name: '海外研討會'}}, 400]]) assert.equal((await sort(body)).code, code, JSON.stringify(body));
  const renamed = await sort({rename: {list: mine, name: '海外故说'}});
  assert.deepEqual([renamed.code, renamed.note, renamed.lists.map(({name, total}) => [name, total])], [200, '', [['看世界', 1], ['海外故說', 2]]]);
  await settle();
  assert.deepEqual([folder(2), folder(1), names().at(-1), w.playlists.length, titles()], ['海外故說', '看世界', '微信安利-海外故說', 3, ['微信安利-海外故說 | 《影片2》', '微信安利-海外故說 | 《影片3》']]);
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length], [3, 3], '沒有重傳');

  // 改掉的舊名稱可以再用，是另一個分類；YouTube 改不成會說。
  const [again] = (await sort({add: [{name: '海外研討會', videos: [idOf(3)], move: true}]})).to;
  assert.notEqual(again, mine);
  assert.deepEqual((await read()).lists.map(({name, all}) => [name, all]), [['看世界', 1], ['海外故說', 1], ['海外研討會', 1]]);
  w.refuse.rename = {status: 403, error: '{"reason":"quotaExceeded"}'};
  assert.match((await sort({rename: {list: mine, name: '出國'}})).note, /請到 YouTube 改成「微信安利-出國」/);
  w.refuse = {};

  // 刪除：影片變成沒有分類，檔案搬回「未分類」，平台上的不動。
  const before = [w.playlists.length, w.items.length], gone = await sort({delete: mine});
  assert.deepEqual([gone.code, gone.lists.map(({name}) => name)], [200, ['看世界', '海外研討會']]);
  await settle();
  assert.deepEqual([folder(2).slice(0, 3), (await read()).excluded.unsorted, [w.playlists.length, w.items.length].join()], ['未分類', 1, before.join()]);
});

test('files move to their new folders even while uploads take all the time', async () => {
  Object.assign(w, {connected: ['odysee', 'gdrive']});
  w.collection('看世界'); w.collection('健康說');
  for (let number = 1; number <= 3; number++) w.add(number, ['看世界']);
  const id = await add({targets: ['odysee'], odyseeChannel: 'main'});
  await w.tick();
  const [, health] = (await read()).lists.map(list => list.id), {odyseeTarget} = w.env.PLATFORMS;
  await w.api('POST', `/api/sync/${id}/sort`, {add: [{list: health, videos: [idOf(1)], move: true}]});
  await start(id);
  await new Promise(resolve => setTimeout(resolve, 5));
  w.env.PLATFORMS.odyseeTarget = async () => { await new Promise(resolve => setTimeout(resolve, 700)); return odyseeTarget(); };
  await tick(w.env, w.ctx, {budget: 600});
  w.env.PLATFORMS.odyseeTarget = odyseeTarget;
  assert.ok(w.uploads.odysee.length < 3, '這一輪沒有傳完');
  assert.deepEqual(w.drive.files.filter(({appProperties, trashed}) => appProperties?.video === idOf(1) && !trashed).map(file => w.drive.path(file).split('/')[1]), ['健康說']);
});

test('a video that WeChat puts into a second collection stays in its first category', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('健康说'); w.collection('纽崔莱');
  const [, , loose] = [['健康说', '纽崔莱'], ['纽崔莱'], []].map((names, index) => w.add(index + 1, names));
  const id = await add({sorted: false, publish: true}), places = async () => Object.fromEntries((await w.rows('SELECT m.videoId, group_concat(l.name) AS names FROM downloadstarry_sync_members m JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId GROUP BY m.videoId')).map(({videoId, names}) => [videoId, names]));
  await w.tick(); await w.tick();
  const first = await places();
  assert.deepEqual([Object.keys(first).length, first[idOf(1)], first[idOf(2)], w.items.filter(({videoId}, _index, all) => all.filter(item => item.videoId === videoId).length > 1)], [2, '健康說', '紐崔萊', []]);

  // 擁有者放好的，微信之後放進別的合集也不變。
  await w.api('POST', `/api/sync/${id}/sort`, {add: [{name: '我的', videos: [idOf(3)]}]});
  w.collections[0].videos.push(loose);
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.listedAt', 1) RETURNING 1");
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick(); await w.tick();
  assert.deepEqual(await places(), {...first, [idOf(3)]: '我的'});
});

test('a moved video leaves its old YouTube playlist later when YouTube is not ready, and by itself', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('健康说');
  for (let number = 1; number <= 2; number++) w.add(number, number === 1 ? ['健康说'] : []);
  const id = await add({sorted: false, publish: true}), sort = body => w.api('POST', `/api/sync/${id}/sort`, body), row = async () => { const [found] = await w.rows(`SELECT status, done FROM downloadstarry_sync_videos WHERE videoId = '${idOf(2)}'`); return {...found, ...JSON.parse(found.done).youtube}; };
  await w.tick();
  const [from] = (await sort({add: [{name: '甲類', videos: [idOf(2)], send: true}]})).to;
  await w.tick(); await w.tick();
  const {id: tube} = await row(), inside = () => w.items.filter(({videoId}) => videoId === tube).map(({playlistId}) => w.playlists.find(({id: list}) => list === playlistId).title);
  assert.deepEqual(inside(), ['微信安利君-甲類']);

  w.refuse.leave = {status: 500, error: 'backendError'};
  const [to] = (await sort({add: [{name: '乙類', videos: [idOf(2)], send: true}], remove: [{list: from, videos: [idOf(2)]}]})).to;
  await w.tick(); await w.tick();
  let video = await row();
  assert.deepEqual([inside(), video.status, video.note, video.lists], [['微信安利君-甲類', '微信安利君-乙類'], 'waiting', '還留在原本的播放清單「微信安利君-甲類」', [from, to]]);
  w.refuse = {};
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  video = await row();
  assert.deepEqual([inside(), video.status, video.note, video.lists, w.uploads.youtube.length], [['微信安利君-乙類'], 'done', undefined, [to], 2]);
});

test('a new category that ends up empty disappears', async () => {
  w.collection('健康说');
  for (let number = 1; number <= 3; number++) w.add(number, number === 1 ? ['健康说'] : []);
  const id = await add({sorted: false}), sort = body => w.api('POST', `/api/sync/${id}/sort`, body), lists = async () => (await w.api('GET', `/api/sync/${id}/sort`)).lists.map(({name, total, enabled}) => [name, total, enabled]);
  const [mine] = (await sort({add: [{name: '我的', videos: [idOf(2), idOf(3)]}]})).to;
  assert.deepEqual([await lists(), (await read()).count.total], [[['健康說', 1, true], ['我的', 2, false]], 1]);
  await sort({remove: [{list: mine, videos: [idOf(2)]}]});
  assert.equal((await lists()).length, 2);
  await sort({remove: [{list: mine, videos: [idOf(3)]}]});
  assert.deepEqual(await lists(), [['健康說', 1, true]]);
  assert.equal((await sort({add: [{name: '我的', videos: [idOf(3)]}]})).to[0], mine, '同名的用回同一個編號，硬碟才不會多一個資料夾');
});

test('the same file is saved and uploaded once, and the first copy is shown', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.collection('健康说'); w.collection('纽崔莱');
  const long = '每天早上起床以後先喝一杯溫開水';
  w.add(1, ['健康说'], {md5: 'aa'}); w.add(2, ['纽崔莱'], {md5: 'aa'}); w.add(3, [], {md5: 'bb'}); // 1 和 2 是同一個檔案
  w.add(4, [], {md5: 'cc', seconds: 60, title: long}); w.add(5, [], {md5: 'dd', seconds: 60, title: long}); // 說明和長度一樣，檔案不同
  w.add(6, [], {md5: 'ee', seconds: 61, title: long}); w.add(7); w.add(8); // 長度不同；沒有指紋
  const id = await add({publish: true}), repeats = async source => (await w.api('GET', `/api/sync/${source}/repeats`)).repeats;
  await w.tick(); await w.tick();
  const source = await read(), statuses = async () => (await w.rows("SELECT videoId FROM downloadstarry_sync_videos WHERE status = 'skipped' ORDER BY videoId")).map(row => row.videoId);
  assert.deepEqual([source.repeats, source.backup.done, source.backup.total, source.count.total, w.drive.videos().length, w.uploads.youtube.length], [{same: 1, alike: 1}, 7, 7, 7, 7, 7]);
  const found = await repeats(id), [skipped] = await statuses(), first = [idOf(1), idOf(2)].find(video => video !== skipped);
  assert.deepEqual(found.map(({id: video, same, url}) => [video, same, Boolean(url)]), [[skipped, true, false], [found[1].id, false, true]]);
  const file = w.drive.videos().find(({appProperties}) => appProperties.video === first);
  assert.deepEqual([found[0].first.account, found[0].first.folder, found[0].first.url.includes(file.id)], ['微信安利君', `微信安利君／${w.drive.path(file).split('/')[1]}`, true]);
  // 存好的是實際檔案，沒有存的是微信列出的最高畫質
  await w.rows(`UPDATE downloadstarry_sync_files SET width = 1080, height = 1920 WHERE videoId = '${first}' RETURNING 1`);
  assert.deepEqual((([{size, width, height, first: kept}]) => [size, width, height, kept.size, kept.width, kept.height])(await repeats(id)), [40, 1280, 720, 40, 1080, 1920]);
  // 兩份在不同的合集：每支影片只能屬於一個播放清單，留在第一份原本的分類。
  assert.equal(w.drive.files.filter(({shortcutDetails}) => shortcutDetails).length, 0);
  const both = w.items.filter(({playlistId}) => !w.playlists.some(({id: list, title}) => list === playlistId && title.endsWith('日常')));
  assert.equal(both.length, 1);
  assert.equal((await w.api('GET', `/api/sync/${id}/videos?state=excluded`)).videos[0].id, skipped);
  assert.equal((await w.api('GET', '/api/sync/nope/repeats')).code, 404);

  // 視頻號連結要付費：沒有同意不查，每一支只付一次，不是這個帳號的不查。
  const {tikhub: before} = w, paid = () => w.calls.filter(name => name === 'fetch_video_share_url').length, shares = body => w.api('POST', `/api/sync/${id}/shares`, body);
  w.tikhub = (path, body) => path.endsWith('/fetch_video_share_url') ? (w.calls.push('fetch_video_share_url'), Response.json({code: 200, data: {object_id: body.object_id, share_url: body.object_id === first ? 'https://weixin.qq.com/sph/Abc12' : 'javascript:1'}})) : before(path, body);
  assert.deepEqual([(await shares({ids: [first]})).code, (await shares({ids: [], pay: true})).code, (await shares({ids: Array.from({length: 6}, (_, number) => idOf(number)), pay: true})).code, paid()], ['PAYMENT', 400, 400, 0]);
  assert.deepEqual((await shares({ids: [first, skipped, '123'], pay: true})).links, {[first]: 'https://weixin.qq.com/sph/Abc12', [skipped]: ''});
  await shares({ids: [first, skipped], pay: true});
  assert.equal(paid(), 2);
  assert.deepEqual([(await repeats(id))[0].share, (await repeats(id))[0].first.share, (await repeats(id))[1].share], ['', 'https://weixin.qq.com/sph/Abc12', null]);
  assert.deepEqual((await w.api('GET', '/api/sync/usage')).rows.filter(({kind}) => kind === 'share').map(({count, usd}) => [count, usd]), [[2, 0.02]]);

  // 這個功能之前就存好的：兩份都留著，只列出來。
  const {puts} = w.drive;
  await w.rows('DELETE FROM downloadstarry_sync_marks RETURNING 1'); await w.rows('DELETE FROM downloadstarry_sync_repeats RETURNING 1');
  await w.rows(`UPDATE downloadstarry_sync_videos SET status = 'done', done = '{"gdrive":{"id":"old","url":"https://old","lists":["x"]}}' WHERE videoId = '${skipped}' RETURNING 1`);
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.compared') RETURNING 1");
  await w.tick();
  assert.deepEqual([(await repeats(id)).map(({same, url}) => [same, Boolean(url)]), await statuses(), w.drive.puts], [[[true, true], [false, true]], [], puts]);

  // 另一個帳號也有同樣的檔案，知道是哪個帳號、放在哪裡。
  const {tikhub} = w;
  w.tikhub = (path, body) => body?.share_url?.endsWith('/OTHER1') ? new Response('{"code":200,"params":{},"data":{"id":"1","username":"v2_other@finder","nickname":"纽崔莱","title":"x"}}') : tikhub(path, body);
  const other = (await w.api('POST', '/api/sync', {channelId: 'https://weixin.qq.com/sph/OTHER1', pay: true})).id;
  await w.tick(); await w.tick();
  const copies = (await repeats(other)).filter(({same}) => same);
  assert.deepEqual([copies.length, copies.every(item => !item.url && item.account === '微信紐崔萊' && item.first.account === '微信安利君' && item.first.folder.startsWith('微信安利君／'))], [6, true]);
});

test('failed backups never hold back the uploads, and are given up after three tries', async () => {
  w.connected = ['youtube', 'gdrive'];
  for (let number = 1; number <= 8; number++) w.add(number);
  const id = await add({perDay: 1});
  await start(id);
  const {container} = w;
  w.container = async request => {
    if (new URL(request.url).pathname === '/api/info' && !(await request.clone().text()).includes('/251/8/')) return Response.json({error: '這支影片解不開'}, {status: 422});
    return container(request);
  };
  await w.tick();
  let source = await read();
  // 網址還新的時候不放棄，每小時再試；網址舊了才算次數。
  for (let round = 0; round < 6; round++) {
    await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.stuck') RETURNING 1");
    await w.rows('UPDATE downloadstarry_sync_files SET savedAt = 1 RETURNING 1');
    await w.tick();
  }
  assert.equal((await read()).backup.lost, 0);
  await w.rows('UPDATE downloadstarry_sync_links SET linkAt = linkAt - 86400000 RETURNING 1');
  assert.deepEqual([source.platforms.youtube.done, source.backup.done, source.problems.upload, source.count.failed], [1, 1, null, 0]);
  assert.match(source.problems.backup.reason, /連續 3 支.*解不開/);
  for (let round = 0; round < 12; round++) {
    await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.stuck') RETURNING 1");
    await w.rows('UPDATE downloadstarry_sync_files SET savedAt = 1 RETURNING 1');
    await w.tick();
  }
  source = await read();
  assert.deepEqual([source.backup.lost, source.count.failed, source.count.done], [7, 0, 1]);
  assert.ok((await w.rows('SELECT MAX(tries) AS most FROM downloadstarry_sync_files'))[0].most <= 5);
  // 重試時全部再來一次。
  w.container = container;
  await w.api('POST', `/api/sync/${id}`, {action: 'retry'});
  await w.api('POST', `/api/sync/${id}`, {action: 'resume'});
  await w.tick();
  assert.deepEqual([(await read()).backup.done, (await read()).backup.lost], [8, 0]);
});

test('videos WeChat refuses are not retried or paid for again, and can only be skipped', async () => {
  w.connected = ['gdrive'];
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({sorted: false, perDay: 0}), {container} = w, again = () => w.rows('UPDATE downloadstarry_sync_files SET savedAt = 1 RETURNING 1');
  w.container = async request => new URL(request.url).pathname === '/api/info' && !(await request.clone().text()).includes('/251/3/') ? Response.json({error: '這支影片的下載網址已經過期，或微信不提供這支影片（HTTP 400 X-Errno=-5103189）'}, {status: 422}) : container(request);
  await w.tick();
  assert.deepEqual([(await read()).backup.lost, (await read()).backup.refused], [0, 0], '第一次還不確定');
  await again();
  await w.tick();
  assert.deepEqual([(await read()).backup.lost, (await read()).backup.refused], [2, 2]);
  await again();
  const before = w.calls.length;
  assert.equal((await w.api('POST', `/api/sync/${id}`, {action: 'refetch', count: 2, pay: true})).code, 409);
  assert.equal(w.calls.length, before, '不可以付費');
  await w.api('POST', `/api/sync/${id}`, {action: 'retry'});
  assert.equal((await read()).backup.refused, 2);
  await w.api('POST', `/api/sync/${id}`, {action: 'skip'});
  assert.deepEqual([(await read()).backup.lost, (await read()).backup.total], [0, 1]);
});

test('videos that can no longer be downloaded are given up at once, and the owner can skip them', async () => {
  w.connected = ['gdrive'];
  for (let number = 1; number <= 4; number++) w.add(number);
  const id = await add({sorted: false, perDay: 0}), {container} = w;
  w.container = async request => new URL(request.url).pathname === '/api/info' && !(await request.clone().text()).includes('/251/4/') ? Response.json({error: '這支影片的下載網址已經過期，請重新抓取一次'}, {status: 422}) : container(request);
  await w.tick();
  assert.deepEqual([(await read()).backup.done, (await read()).backup.lost], [1, 0], '網址還新，可能只是連線中斷');
  await w.rows('UPDATE downloadstarry_sync_links SET linkAt = linkAt - 86400000 RETURNING 1');
  await w.rows('UPDATE downloadstarry_sync_files SET savedAt = 1 RETURNING 1');
  await w.tick();
  assert.deepEqual([(await read()).backup.total, (await read()).backup.lost], [4, 3], '網址舊了就不再試');
  // 付費重新取得：沒有同意不查，每支一次，同時按兩次也不會重複付費，查不到的回到存不了。
  const {tikhub} = w, asked = [], buy = body => w.api('POST', `/api/sync/${id}`, {action: 'refetch', count: 3, ...body});
  w.tikhub = (path, body) => {
    if (!body?.object_id) return tikhub(path, body);
    asked.push(body.object_id);
    assert.match(body.object_nonce_id, /^\d+$/, 'TikHub 只收數字');
    w.calls.push('fetch_video_detail');
    const video = body.object_id !== idOf(3) && w.object(w.videos.find(({number}) => idOf(number) === body.object_id));
    return new Response(`{"code":200,"data":{"objectResponses":[${video ? `{"object":${video}}` : ''}]}}`);
  };
  assert.deepEqual([(await buy()).code, (await buy({count: 0, pay: true})).code, (await buy({count: 51, pay: true})).code, asked.length], ['PAYMENT', 400, 400, 0]);
  w.container = container;
  assert.equal((await buy({pay: true})).code, 409, '剛剛才試過');
  const later = () => w.rows('UPDATE downloadstarry_sync_files SET savedAt = 1 WHERE tries >= 3 RETURNING 1');
  await later();
  const answers = await Promise.all([buy({pay: true}), buy({pay: true})]);
  assert.deepEqual([asked.length, new Set(asked).size, answers.reduce((sum, {refetched}) => sum + (refetched?.found || 0), 0)], [3, 3, 2]);
  assert.doesNotMatch(JSON.stringify(answers), /encfilekey|token=/);
  await w.tick();
  assert.deepEqual([(await read()).backup.done, (await read()).backup.lost], [3, 1]);
  assert.equal((await w.rows("SELECT SUM(count) AS n FROM downloadstarry_tikhub_usage WHERE kind = 'refetch'"))[0].n, 3);
  w.tikhub = () => new Response('{}', {status: 402});
  await later();
  assert.match((await buy({pay: true})).error, /餘額不足/);
  assert.equal((await read()).backup.lost, 1);
  w.tikhub = tikhub;
  await w.api('POST', `/api/sync/${id}`, {action: 'skip'});
  const {backup} = await read(), {videos} = await w.api('GET', `/api/sync/${id}/videos?state=excluded`);
  assert.deepEqual([backup.total, backup.done, backup.left, backup.lost], [3, 3, 0, 0]);
  assert.deepEqual([videos.length, videos[0].error], [1, '下載不到，你選擇略過']);
});

test('a restarting download service is not the fault of any video', async () => {
  w.connected = ['youtube', 'gdrive'];
  for (let number = 1; number <= 5; number++) w.add(number);
  const id = await add();
  await start(id);
  const {container} = w, wanted = {starting: request => new URL(request.url).pathname === '/api/info', gone: request => /jobs\/\w+$/.test(request.url)};
  for (const kind of ['starting', 'gone']) {
    w.container = async request => wanted[kind](request) ? Response.json({error: '下載服務正在啟動', code: kind === 'starting' ? 'STARTING' : ''}, {status: kind === 'starting' ? 503 : 404}) : container(request);
    await w.tick({budget: 60000}); // 時間不夠再等一分鐘，留給下一輪
    const {problems, backup, count} = await read();
    assert.ok(problems.backup.until < Date.now() + 61000 && problems.upload.until < Date.now() + 61000);
    assert.deepEqual([backup.done, backup.lost, count.waiting, count.failed], [0, 0, 5, 0]);
    assert.deepEqual(await w.rows('SELECT * FROM downloadstarry_sync_files WHERE tries > 0'), []);
    assert.deepEqual(await w.rows('SELECT * FROM downloadstarry_sync_videos WHERE tries > 0 OR nextAt > 0'), []);
    await w.open();
  }
  w.container = container;
  await w.tick();
  assert.deepEqual([(await read()).backup.done, (await read()).count.done], [5, 5]);
});

test('one check never costs more than the owner agreed to, and the next one goes on from there', async () => {
  const names = ['健康说', '紐崔萊', '早餐', '運動', '食譜', '故事'];
  names.forEach(name => w.collection(name));
  w.add(1, names);
  const id = await add();
  const check = async () => {
    const from = w.calls.length;
    await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
    for (let round = 0; round < 3; round++) await w.tick();
    return w.calls.slice(from);
  };
  w.add(2, names);
  const calls = await check();
  assert.deepEqual([calls.length, calls.slice(0, 3)], [5, ['fetch_user_videos', 'fetch_user_collections', 'fetch_collection_videos']]);
  assert.equal((await read()).lists.filter(({total}) => total === 2).length, 1); // 每支影片只算在第一個分類
  const seen = async () => (await w.rows('SELECT COUNT(*) AS n FROM downloadstarry_sync_lists WHERE seen = 2'))[0].n;
  assert.equal(await seen(), 3);
  const pages = 'fetch_collection_videos';
  assert.deepEqual(await check(), [pages, pages, pages, 'fetch_user_videos', 'fetch_user_collections']); // 補完上次剩下的合集，再看有沒有更新的影片
  assert.equal(await seen(), 6);
  assert.equal((await check()).length, 2);
});

test('nothing that costs money happens before the owner agrees', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.add(1);
  const source = {channelId: 'sph1cdO3ajXT03x', targets: ['youtube']};
  for (const pay of [undefined, false, 'true', 1]) {
    const answer = await w.api('POST', '/api/sync', {...source, pay});
    assert.deepEqual([answer.code, /US\$/.test(answer.error), w.calls.length], ['PAYMENT', true, 0]);
  }
  const id = await add();
  const calls = w.calls.length, change = body => w.api('POST', `/api/sync/${id}`, body);
  assert.equal((await change({action: 'check'})).code, 'PAYMENT');
  // 預設不會自己付費檢查，過了很久也一樣。
  const wait = () => w.rows('UPDATE downloadstarry_sync_sources SET nextAt = 1 RETURNING 1');
  await wait();
  await w.tick();
  assert.deepEqual([w.calls.length, (await read()).nextAt], [calls, 0]);

  // 開啟自動檢查、檢查得更頻繁，都要同意；減少或關掉不用。
  const refused = await change({settings: {checkHours: 24}});
  assert.deepEqual([refused.code, refused.error.match(/US\$[\d.]+～[\d.]+/)[0], (await read()).settings.checkHours], ['PAYMENT', 'US$0.30～1.50', 0]);
  const day = 24 * 3600000, agreed = await change({settings: {checkHours: 24}, pay: true});
  assert.equal(agreed.settings.checkHours, 24);
  assert.ok(Math.abs(agreed.nextAt - agreed.checkedAt - day) < 1000);
  assert.equal((await change({settings: {checkHours: 12}})).code, 'PAYMENT');
  assert.equal((await change({settings: {checkHours: 48}})).code, 200);
  await w.tick();
  assert.equal(w.calls.length, calls); // 時間還沒到
  await wait();
  w.add(2);
  await w.tick();
  assert.deepEqual([w.calls.length > calls, (await read()).backup.done], [true, 2]); // 找到新影片就存起來

  // 第一階段關掉就不檢查；重新打開又會開始花錢，所以要再同意一次。
  const later = w.calls.length;
  await change({settings: {backup: false}});
  await wait();
  await w.tick();
  assert.equal(w.calls.length, later);
  assert.equal((await change({settings: {backup: true}})).code, 'PAYMENT');
  assert.equal((await change({settings: {backup: true, checkHours: 0}})).code, 200);
  // 其他操作都不花錢。
  for (const body of [{action: 'start'}, {action: 'pause'}, {action: 'resume'}, {action: 'retry'}, {settings: {batches: [{seconds: 60}]}}]) assert.equal((await change(body)).code, 200);
  await w.tick();
  assert.equal(w.calls.length, later);
});

test('settings saved by an older version keep working', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.add(1);
  const id = await add();
  const old = {prefix: '微信安利君', privacy: 'unlisted', targets: ['youtube', 'gjw', 'odysee', 'gdrive'], backup: true, driveFolder: '', driveLists: false, perDay: 1, batches: [{list: '', seconds: 60}], order: 'new', hours: 12, lists: true, loose: true, skipSeconds: 0};
  await w.env.STARRY_ID_DB.prepare('UPDATE downloadstarry_sync_sources SET settings = ?, nextAt = 1').bind(JSON.stringify(old)).run();
  const calls = w.calls.length;
  await w.tick();
  const {settings, backup} = await read();
  assert.deepEqual([settings.targets, settings.backup, settings.publish, settings.checkHours, settings.perDay, 'hours' in settings], [['youtube', 'gjw', 'odysee'], true, false, 0, 1, false]);
  // 第二階段沒打開就不上傳，自動檢查也要重新同意。
  assert.deepEqual([backup.done, w.uploads.youtube.length, w.calls.length], [1, 0, calls]);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {settings: {perDay: 5}})).settings.batches[0].seconds, 60);
});

test('the page can show what is happening right now', async () => {
  w.connected = ['youtube', 'gdrive'];
  w.add(1); w.add(2);
  const id = await add({perDay: 1});
  await start(id);
  const seen = [], {container} = w;
  w.container = async request => {
    if (request.url.endsWith('/file')) seen.push((await read()).now);
    return container(request);
  };
  await w.tick();
  assert.ok(seen.some(now => now?.kind === 'upload' && now.title === '《影片2》' && now.platforms.youtube));
  assert.ok(seen.some(now => now?.kind === 'backup' && now.title === '《影片1》'));
  const source = await read();
  assert.deepEqual([source.running, source.now], [false, null]);
});

test('an account without videos is reported, not taken as finished', async () => {
  await add();
  const source = await read();
  assert.deepEqual([source.reading, source.problems.read.reason], [true, 'TikHub 沒有回傳任何影片，稍後會自動再試']);
});

test('TikHub problems are explained and picked up again where they stopped', async () => {
  w.collection('健康说');
  for (let number = 1; number <= 5; number++) w.add(number, ['健康说']);
  let asked = 0;
  w.outage = name => name === 'fetch_collection_videos' && ++asked > 2 ? 402 : 0;
  const id = await add();
  let source = await read();
  assert.match(source.problems.read.reason, /餘額不足/);
  assert.equal(source.reading, true);
  w.outage = null;
  const before = w.calls.length;
  await w.tick();
  assert.equal(w.calls.length, before); // 餘額不足時先等，不一直重試
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  source = await read();
  assert.deepEqual([source.count.total, source.problems.read, w.calls.slice(before).filter(name => name === 'fetch_collection_videos').length], [5, null, 1]);

  // 一個合集一直讀不到，不會卡住其他的；還不知道是哪個分類的先不傳。
  w.outage = name => name === 'fetch_collection_videos' ? 500 : 0;
  w.add(6, ['健康说']);
  await start(id);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  for (let round = 0; round < 4; round++) { await w.open(); await w.tick(); }
  source = await read();
  assert.deepEqual([source.count.total, source.excluded.unsorted], [5, 1]);
});

test('collections can be switched off, renamed and switched on again', async () => {
  for (const name of ['纽崔莱', '健康说']) w.collection(name);
  w.add(1, ['纽崔莱']); w.add(2, ['健康说']); w.add(3);
  const id = await add({sorted: false});
  const [main, health] = (await read()).lists;
  await w.api('POST', `/api/sync/${id}`, {settings: {order: 'old'}});
  const changed = await w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: main.id, enabled: false}, {id: health.id, title: '安利健康'}]});
  assert.deepEqual([changed.count.total, changed.lists[1].title], [1, '安利健康']);
  await start(id);
  await w.tick();
  assert.deepEqual([w.uploads.youtube.map(({title}) => title), w.items.length, w.playlists.at(-1).title], [['《影片2》'], 1, '安利健康']);
  assert.equal((await w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: health.id, title: '再改'}]})).code, 409);

  await w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: main.id, enabled: true}]});
  await w.tick();
  assert.equal(w.uploads.youtube.length, 2);
  assert.deepEqual(w.items.slice(1).map(item => item.playlistId), ['PLold']);
});

test('a video added to a collection after it was uploaded is filed', async () => {
  w.collection('健康说');
  const video = w.add(1); // 原本分在「日常」
  const id = await add();
  await start(id);
  await w.tick();
  // 有分類的不變；分類被移掉以後，才跟著微信的合集走，並離開原本的播放清單。
  w.collections[0].videos.push(video);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.equal(w.playlists.length, 2);
  await w.rows('DELETE FROM downloadstarry_sync_members RETURNING 1');
  await w.rows('UPDATE downloadstarry_sync_lists SET seen = 0 RETURNING 1');
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.listedAt', 1) RETURNING 1");
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.items.map(({videoId}) => videoId)], [1, ['yt1']]);
  assert.deepEqual(w.playlists.slice(1).map(({title}) => title), ['微信安利君-日常', '微信安利君-健康說']);
  assert.equal(w.items[0].playlistId, w.playlists[2].id);
});

test('short videos are left out, and the length can be changed at any time', async () => {
  for (const name of ['纽崔莱', '短片']) w.collection(name);
  w.add(1, ['纽崔莱'], {seconds: 41}); w.add(2, ['纽崔莱', '短片'], {seconds: 40}); w.add(3, ['短片'], {seconds: 12}); w.add(4, [], {measured: 30.4}); w.add(5, [], {measured: 300});
  const id = await add();
  let source = await read();
  assert.equal(source.settings.skipSeconds, 40);
  assert.deepEqual([source.count.total, source.count.short, source.lists.map(({total}) => total)], [3, 2, [1, 0, 2]]); // 清單沒有寫長度的，下載前才知道
  await start(id);
  await w.tick();
  await w.tick();
  source = await read();
  assert.deepEqual(w.uploads.youtube.map(({title}) => title), ['《影片5》', '《影片1》']);
  assert.deepEqual([source.count.total, source.count.done, source.count.waiting, source.count.short, w.jobs.filter(kind => kind === 'video').length], [2, 2, 0, 3, 2]);
  assert.ok(!w.playlists.some(({title}) => title.includes('短片'))); // 只有短影片的合集不建立播放清單

  await w.api('POST', `/api/sync/${id}`, {settings: {skipSeconds: 20}});
  await w.tick();
  assert.deepEqual(w.uploads.youtube.slice(2).map(({title}) => title), ['《影片4》', '《影片2》']);
  source = await w.api('POST', `/api/sync/${id}`, {settings: {skipSeconds: 0}});
  assert.deepEqual([source.count.total, source.count.short, source.count.waiting], [5, 0, 1]);
  for (const [given, kept] of [[-5, 0], [99999, 3600], ['', 3600], ['abc', 3600], [25.4, 25]]) {
    assert.equal((await w.api('POST', `/api/sync/${id}`, {settings: {skipSeconds: given}})).settings.skipSeconds, kept);
  }
});

test('videos left out by a title filter are sent later, once the filter is taken back', async () => {
  w.connected.push('gdrive');
  w.collection('纽崔莱');
  w.add(1, ['纽崔莱']); w.add(2, ['纽崔莱'], {title: '健康中国行动'}); w.add(3, ['纽崔莱']);
  const id = await add({perDay: 0, without: '中國'}), sent = () => w.uploads.youtube.map(({title}) => title);
  await start(id);
  await w.tick();
  let source = await read();
  assert.deepEqual([sent(), source.count.total, source.excluded.words, source.backup.done], [['《影片3》', '《影片1》'], 2, 1, 3]); // 還是會存到雲端硬碟
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/videos?state=excluded`)).videos.map(video => video.id), [idOf(2)]);
  // 撤回條件：只補沒傳的那一支，從雲端硬碟讀，不重新下載也不付費。
  const calls = w.calls.length, downloads = w.jobs.filter(kind => kind === 'video').length;
  await w.api('POST', `/api/sync/${id}`, {settings: {without: ''}});
  await w.tick(); await w.tick();
  source = await read();
  assert.deepEqual([sent(), source.count.done, w.calls.length, w.jobs.filter(kind => kind === 'video').length], [['《影片3》', '《影片1》', '《健康中国行动》'], 3, calls, downloads]);
  assert.deepEqual(w.items.map(({videoId, first}) => [videoId, first]), [['yt1', true], ['yt2', true], ['yt3', true]]); // 補傳的放在播放清單最前面
  // 之後才加上條件：已經傳出去的不會被撤下來。
  await w.api('POST', `/api/sync/${id}`, {settings: {without: '影片'}});
  await w.tick();
  assert.equal(sent().length, 3);
  assert.equal(w.channel.length, 3);
});

test('hashtags decide what goes to the platforms too, in either script, before and after a video is saved', async () => {
  w.connected.push('gdrive');
  w.collection('纽崔莱');
  const tags = {1: '#营养 #营养早餐 ', 2: '#健康中国#安利 ', 3: '＃中国 #安利 ', 4: '说到中国，没有标签', 5: ''}; // 另外每一支都有 #健康
  for (const [number, text] of Object.entries(tags)) w.add(Number(number), ['纽崔莱'], {title: `影片${number} ${text}`});
  const id = await add({perDay: 0});
  const left = async settings => { const {count, excluded} = await w.api('POST', `/api/sync/${id}/preview`, {settings}); return [count.total, excluded.tags]; };
  const all = async saved => {
    for (const [withoutTags, answer] of [['', [5, 0]], ['中國', [3, 2]], ['中国', [3, 2]], ['#中國', [4, 1]], ['＃健康中國', [4, 1]], ['健康', [0, 5]], ['營養', [4, 1]], ['#養', [5, 0]], ['#營養早餐、#安利', [2, 3]], ['# 中國#營養', [3, 2]], ['#', [5, 0]], ['沒有這個', [5, 0]]]) {
      assert.deepEqual(await left({withoutTags}), answer, `${saved}：${withoutTags}`);
    }
    assert.deepEqual(await left({withoutTags: '', batches: [{tags: '#營養 #中國'}]}), [2, 0]);
  };
  await start(id);
  await all('還沒存');
  let used = await w.api('GET', `/api/sync/${id}/tags`);
  assert.deepEqual([used.tags.slice(0, 2), used.tags.length, used.videos], [[{name: '健康', total: 5}, {name: '安利', total: 2}], 6, 5]);
  used = await w.api('GET', `/api/sync/${id}/tags?q=${encodeURIComponent('中国')}`);
  assert.deepEqual([used.tags, used.videos], [[{name: '中國', total: 1}, {name: '健康中國', total: 1}], 2]);
  const saved = await w.api('POST', `/api/sync/${id}`, {settings: {withoutTags: '#中國'}});
  assert.equal(saved.settings.withoutTags, '#中國');
  await w.tick();
  assert.equal(w.uploads.youtube.length, 4);
  assert.equal((await read()).backup.done, 5, '雲端硬碟照樣全部都存');
  await all('存好以後');
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/videos?state=excluded`)).videos.map(video => video.id), [idOf(3)]);
});

test('every saved video has a data file next to it, which is what the platforms get', async () => {
  w.connected = ['gdrive'];
  w.collection('健康说');
  for (let number = 1; number <= 3; number++) w.add(number, number === 1 ? ['健康说'] : []);
  const id = await add({perDay: 0});
  await w.tick(); await w.tick();
  const of = (kind, number) => w.drive.files.find(({appProperties}) => appProperties?.[kind] === idOf(number)), data = number => JSON.parse(of('data', number).bytes);
  for (const number of [1, 2, 3]) assert.equal(w.drive.path(of('data', number)), w.drive.path(of('video', number)).replace(/mp4$/, 'json'), '同一個資料夾、同樣的檔名');
  const {中文欄位: fields, video, wechat} = data(1);
  assert.deepEqual([fields.標題, fields.微信合集, video.id, video.account, video.lists, video.file.isBest, wechat.contact.nickname, wechat.objectDesc.media[0].spec.length], ['《影片1》', '健康說', idOf(1), '微信安利君', ['健康說'], true, '安利', 1]);
  assert.deepEqual([fields.原發布時間, fields.原作者, fields.來源, fields.影片編號], [stamp(at(1)), '安利', '微信視頻號', idOf(1)]);
  assert.match(fields.畫質, /^1280×720（H\.264）$/);
  assert.doesNotMatch(of('data', 1).bytes.toString(), /token=|decodeKey|encfilekey/i, '下載授權不可以寫進檔案');
  // 說明只給人看：看得懂的都有。
  assert.match(of('video', 1).description, /【原始資料】[^]+畫質：[^]+【技術資料】\n微信合集：健康說[^]+微信版本：xWT111[^]+影片編號：1469/);
  // 寫過的不再重寫；取得公開連結以後，兩邊都補上。
  const written = async () => (await w.rows('SELECT COUNT(*) AS n FROM downloadstarry_sync_files WHERE recordedAt > 0'))[0].n;
  assert.equal(await written(), 3);
  assert.deepEqual([(await read()).backup.records, (await read()).backup.done], [3, 3]);
  await w.rows(`INSERT INTO downloadstarry_sync_shares (sourceId, videoId, url) VALUES ('${id}', '${idOf(2)}', 'https://weixin.qq.com/sph/ABC')`);
  await w.rows(`UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE videoId = '${idOf(2)}'`);
  await w.tick();
  assert.equal(data(2).中文欄位.原始連結, 'https://weixin.qq.com/sph/ABC');
  assert.ok(of('video', 2).description.includes('原始連結：https://weixin.qq.com/sph/ABC') && data(2).video.wechatUrl.endsWith('/ABC'));
  // 擁有者改了資料檔：平台用改過的，之後更新資料也不會蓋掉，清掉的不會再長出來。改壞的用資料庫裡的。
  const edit = async change => {
    const edited = data(1);
    change(edited.中文欄位);
    of('data', 1).bytes = Buffer.from(JSON.stringify(edited));
    await w.rows(`UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE videoId = '${idOf(1)}'`);
    await w.tick();
  };
  await edit(fields => { fields.標題 = '我改的標題'; fields.原作者 = '我改的作者'; });
  await edit(fields => { fields.畫質 = ''; delete fields.位元率; });
  await edit(() => {});
  const kept = data(1).中文欄位;
  assert.deepEqual([kept.標題, kept.原作者, kept.畫質, kept.位元率, kept.來源], ['我改的標題', '我改的作者', undefined, undefined, '微信視頻號']);
  of('data', 3).bytes = Buffer.from('{oops');
  w.connected.push('youtube');
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.connectedAt')");
  await w.api('POST', `/api/sync/${id}`, {settings: {fields: {youtube: ['caption', 'author', 'number', 'x']}}, action: 'start'});
  await w.tick();
  const sent = Object.fromEntries(w.uploads.youtube.map(video => [video.title, video]));
  assert.deepEqual(Object.keys(sent).sort(), ['《影片2》', '《影片3》', '我改的標題']);
  assert.ok(sent['我改的標題'].description.endsWith(`【原始資料】\n原作者：我改的作者\n原發布時間：${stamp(at(1))}\n影片編號：${idOf(1)}`));
  assert.ok(sent['《影片2》'].description.endsWith(`【原始資料】\n原作者：安利\n原發布時間：${stamp(at(2))}\n影片編號：${idOf(2)}`), '沒有勾的不帶');
  assert.deepEqual([sent['《影片2》'].tags, sent['《影片2》'].recordingDate], [['日常'], stamp(at(2)).slice(0, 10)]);
});

test('each platform gets the fields that were chosen, in its own fields when it has them', async () => {
  w.connected = ['gdrive', 'youtube', 'gjw', 'odysee'];
  w.add(1);
  const id = await add({perDay: 0, targets: ['youtube', 'gjw', 'odysee'], odyseeChannel: 'main'});
  await w.tick();
  const {factory, fields} = await w.api('GET', '/api/sync/fields'), extras = {ending: '歡迎訂閱 <b>', tags: '#安利 健康'}, chosen = {youtube: ['caption', 'tags', 'cover', 'number'], gjw: ['published'], odysee: ['tags', 'published']};
  assert.deepEqual([factory.fields, fields.length, fields.find(field => field.id === 'published').places], [FACTORY, FIELDS.length, {youtube: '拍攝日期＋說明', gjw: '說明', odysee: '發布日期'}]);
  const {sample, mine, have} = await w.api('GET', `/api/sync/${id}/fields`);
  assert.deepEqual([sample.id, sample.title, sample.fields.原作者, mine, have.來源, have.背景音樂], [idOf(1), '《影片1》', '安利', null, 1, undefined]);
  const {settings} = await w.api('POST', `/api/sync/${id}`, {settings: {fields: chosen, extras}, action: 'start'});
  assert.deepEqual(settings.extras, {ending: '歡迎訂閱 b', tags: ['安利', '健康'], shelf: 'list'}, '所有平台共用一份');
  assert.deepEqual(settings.fields, {youtube: ['title', 'caption', 'tags', 'cover', 'published', 'number'], gjw: ['title', 'cover', 'published'], odysee: ['title', 'tags', 'published']}, '一定要放的會補上');
  await w.tick();
  const [youtube, gjw, odysee] = ['youtube', 'gjw', 'odysee'].map(name => w.uploads[name][0]);
  assert.match(youtube.description, /\n\n#日常[^\n]*\n\n歡迎訂閱 b\n\n【原始資料】\n原發布時間：2026-08-02 07:00:01\n影片編號：1469/);
  assert.deepEqual([youtube.recordingDate, youtube.tags], ['2026-08-02', ['日常', '安利', '健康']], '自動加的標籤放前面，不重複');
  assert.deepEqual([gjw.description, Boolean(gjw.cover)], ['#日常 #安利 #健康\n\n歡迎訂閱 b\n\n【原始資料】\n原發布時間：2026-08-02 07:00:01', true]);
  assert.deepEqual([odysee.description, odysee.release_time, odysee.tags, odysee.thumbnail_url], ['#日常 #安利 #健康\n\n歡迎訂閱 b', at(1), ['日常', '安利', '健康', 'c:disable-comments', 'c:disable-reactions-video', 'c:unlisted'], undefined]);
});

test('YouTube is told when WeChat says a video is made with AI', async () => {
  w.connected = ['gdrive', 'youtube', 'odysee'];
  w.add(1); w.add(2);
  const id = await add({perDay: 0, targets: ['youtube', 'odysee'], odyseeChannel: 'main'});
  await w.tick();
  await w.rows(`UPDATE downloadstarry_sync_raw SET data = json_set(data, '$.objectExtend', json('{"dynamicReason":{"dynamicReason":"Creator''s prompt: Contains AI-generated content"}}')) WHERE videoId = '${idOf(1)}'`);
  await w.rows('UPDATE downloadstarry_sync_files SET recordedAt = 0');
  await w.api('POST', `/api/sync/${id}`, {action: 'start'});
  await w.tick();
  const told = Object.fromEntries(w.uploads.youtube.map(video => [video.title, video.containsSyntheticMedia]));
  assert.deepEqual(told, {'《影片1》': true, '《影片2》': undefined});
  assert.ok([...w.uploads.youtube, ...w.uploads.odysee].every(({description}) => !description.includes('AI 標示')), '其他平台沒有勾就不寫');
});

test('the choice of fields can be kept as the default, which new accounts start with', async () => {
  const mine = {youtube: ['caption'], gjw: ['caption', 'music'], odysee: []};
  const saved = await w.api('POST', '/api/sync/fields', {fields: mine, extras: {ending: '再見'}});
  assert.deepEqual(saved.mine.extras, {ending: '再見', tags: [], shelf: 'list'});
  assert.deepEqual(saved.mine.fields, {youtube: ['title', 'caption', 'published'], gjw: ['title', 'caption', 'cover', 'music'], odysee: ['title']});
  // 只存固定欄位時，其他的照舊。
  const {mine: kept} = await w.api('POST', '/api/sync/fields', {fixed: {audio: 'zh-CN'}});
  assert.deepEqual([kept.fields, kept.extras, kept.fixed.audio], [saved.mine.fields, saved.mine.extras, 'zh-CN']);
  assert.equal((await w.api('POST', '/api/sync/fields', {})).code, 400);
  assert.deepEqual((await w.api('GET', '/api/sync/fields')).mine, kept);
  const id = await add();
  const {settings} = await read();
  assert.deepEqual({fields: settings.fields, extras: settings.extras, fixed: settings.fixed}, kept);
  assert.equal((await w.api('GET', `/api/sync/${id}/fields`)).sample, null, '還沒有存好的影片');
});

test('the text for a platform fits, and never loses the time it was published', () => {
  const draft = {title: '標題', caption: '說明 #健康', tags: ['健康', '安利'], fields: {來源: '微信視頻號', 原作者: '安利', 原發布時間: '2026-08-01 07:00:01', 讚: '1,234'}};
  assert.equal(fill('youtube', FACTORY.youtube, draft).description, '說明 #健康\n\n#安利\n\n【原始資料】\n來源：微信視頻號\n原作者：安利\n原發布時間：2026-08-01 07:00:01');
  // 乾淨世界沒有標籤欄位，只寫在說明；說明文字裡已經有的不重複寫。
  assert.deepEqual([fill('gjw', FACTORY.gjw, draft).tags, fill('gjw', FACTORY.gjw, draft).description.startsWith('說明 #健康\n\n#安利\n\n')], [[], true]);
  const long = fill('youtube', FACTORY.youtube, {...draft, caption: '長'.repeat(3000)});
  assert.ok(long.cut && Buffer.byteLength(long.description) <= 5000 && long.description.endsWith('原發布時間：2026-08-01 07:00:01'));
  assert.equal(fill('youtube', FACTORY.youtube, {...draft, fields: {原發布時間: '昨天'}}).recordingDate, '', '改壞的日期不送');
  const now = {fields: FACTORY, extras: NOTHING}, extras = cleanExtras({ending: '歡迎訂閱', tags: 'a #b'}, NOTHING);
  assert.deepEqual(difference(now, {fields: {...FACTORY, gjw: [...FACTORY.gjw.filter(name => name !== 'bitrate'), 'music']}, extras}), [
    ['乾淨世界 要放的欄位', '10 項', '10 項：加上「背景音樂」；拿掉「位元率」'], ['所有平台的固定結尾', '沒有', '歡迎訂閱'], ['所有平台的固定標籤', '沒有', '#a #b']]);
  assert.deepEqual(difference(now, now), []);
  const tail = fill('youtube', FACTORY.youtube, {...draft, caption: '長'.repeat(3000)}, extras).description;
  assert.ok(Buffer.byteLength(tail) <= 5000 && tail.includes('\n\n歡迎訂閱\n\n【原始資料】\n'), '結尾不會被切掉');
  assert.equal(new Set(FIELDS.map(({name}) => name)).size, FIELDS.length);
});

test('what is added to every video is the same on every platform, new ones included, also when it was saved for each platform', () => {
  const draft = {title: '標題', caption: '說明', tags: [], fields: {}}, extras = cleanExtras({ending: '歡迎訂閱', tags: ['安麗']}, NOTHING);
  for (const target of Object.keys(TARGETS)) {
    const {description, tags} = fill(target, FACTORY[target], draft, extras);
    assert.ok(description.includes('歡迎訂閱') && (tags.includes('安麗') || description.includes('#安麗')), target);
  }
  // 以前每個平台各存一份：取第一個有填的；只送一個平台的，也是全部平台一起改。
  assert.deepEqual(cleanExtras({youtube: {ending: '', tags: []}, gjw: {ending: '甲', tags: []}, odysee: {ending: '乙', tags: ['丙']}}, NOTHING), {ending: '甲', tags: ['丙'], shelf: 'list'});
  assert.deepEqual(cleanExtras({odysee: {tags: ['丁']}}, extras), {ending: '歡迎訂閱', tags: ['丁'], shelf: 'list'});
  assert.deepEqual(cleanExtras({youtube: {ending: ''}}, extras), {ending: '', tags: ['安麗'], shelf: 'list'});
  assert.deepEqual([cleanExtras(undefined, extras), cleanExtras({}, extras), cleanExtras({tags: []}, extras)], [extras, extras, {ending: '歡迎訂閱', tags: [], shelf: 'list'}]);
  assert.deepEqual(difference({fields: FACTORY, extras: {youtube: extras, gjw: extras, odysee: extras}}, {fields: FACTORY, extras}), [], '合併成一份不算改過');
});

test('the fields of a video come from WeChat and from the file that was saved', () => {
  const raw = {favCount: 1234, likeCount: 5, contact: {nickname: '安利', bindInfo: [{}, {bizInfo: {info: [{bizNickname: '安利好口碑'}]}}]}, ipRegionInfo: {regionText: 'Jiangsu'}, objectExtend: {dynamicReason: {dynamicReason: "Creator's prompt: Contains AI-generated content"}},
    objectDesc: {event: {eventName: '一起晒个秋'}, followPostInfo: {musicInfo: {name: '骄傲的少年', artist: '南征北战'}}, media: [{fileSize: 5e6, width: 9, height: 9, md5Sum: 'ab', spec: [
      {fileFormat: 'xWR113', width: 720, height: 1280, codingFormat: 'h264', durationMs: 10000, bypass: '{"size_ps":1000000}'}, {fileFormat: 'xWR111', width: 1080, height: 1920, codingFormat: 'h264', durationMs: 10000, bypass: '{"size_ps":2000000}'}]}]}};
  // 以前存的只有文字，換成更高畫質以後，數字跟著換。
  const old = {title: '標題', caption: '說明', tags: [], notes: '【原始資料】\n來源：微信視頻號\n原始連結：https://x\n原作者：安利\n原發布時間：2026-08-01 07:00:01\n畫質：1×1\n位元率：9 kbps', technical: '【技術資料】\n檔案指紋（MD5）：舊'};
  const {fields, notes, technical, recording_date: day} = enrich(old, {id: '1', raw, size: 2000000});
  assert.deepEqual([fields.畫質, fields.位元率, fields.微信版本, fields.原始連結, fields.檔案指紋, day], ['1080×1920（H.264）', '1,600 kbps', 'xWR111', 'https://x', 'ab', '2026-08-01']);
  assert.equal(enrich(old, {id: '1', raw, say: new Map([['骄傲的少年', '驕傲的少年']])}).fields.背景音樂, '驕傲的少年・南征北战', '轉成繁體');
  assert.deepEqual(foreign(raw), ['一起晒个秋', '骄傲的少年', '南征北战']);
  assert.deepEqual([fields.讚, fields.愛心, fields.公眾號, fields.發布地區, fields.參加的活動, fields.背景音樂, fields['AI 標示'], fields.留言], ['1,234', '5', '安利好口碑', '江蘇', '一起晒个秋', '骄傲的少年・南征北战', '作者標示含有 AI 生成的內容', undefined]);
  assert.equal(notes, '【原始資料】\n來源：微信視頻號\n原始連結：https://x\n原作者：安利\n原發布時間：2026-08-01 07:00:01\n畫質：1080×1920（H.264）\n位元率：1,600 kbps');
  assert.match(technical, /^【技術資料】\n公眾號：[^]+作者原檔：9×9・4\.8 MB（微信不開放下載）/);
  assert.match(enrich(old, {id: '1', raw, size: 5e6}).fields.作者原檔, /存到的就是這個檔案/);
  for (const bitrate of [3072, 3072000]) assert.match(enrich(old, {id: '1', raw: {...raw, objectDesc: {media: [{...raw.objectDesc.media[0], bitrate}]}}}).fields.作者原檔, /・3,072 kbps（/, '微信的兩種單位都要換算對');
  assert.deepEqual(enrich({title: 'a', notes: old.notes}).fields.原發布時間, '2026-08-01 07:00:01', '沒有原始資料時用以前的文字');
  const about = {id: '1', raw, size: 2000000, lists: []}, again = enrich(enrich(old, about), {id: '1', raw: null});
  assert.equal(again.fields.微信版本, 'xWR111', '沒有原始資料也不會忘記');
  // 以前的格式也讀得懂；缺了標題或格式不對的不用。
  const text = recordOf(enrich(old, about), about);
  assert.deepEqual([readRecord(text).title, readRecord(text).fields.原作者, readRecord(text.replace('"標題"', '"題"')), readRecord('{}')], ['標題', '安利', null, null]);
  assert.equal(readRecord(JSON.stringify({format: 'starry-download/video/1', upload: old})).notes, old.notes);
});

test('an account that saved everything gets its data files at once, an account that is still saving waits', async () => {
  w.connected.push('gdrive');
  w.add(1);
  const first = await add({sorted: false, perDay: 0});
  await w.tick();
  const {tikhub: before} = w;
  w.tikhub = (path, body) => body?.share_url?.endsWith('/OTHER1') ? new Response('{"code":200,"params":{},"data":{"id":"1","username":"v2_other@finder","nickname":"纽崔莱","title":"x"}}') : before(path, body);
  await w.rows('UPDATE downloadstarry_sync_files SET recordedAt = 0');
  const second = (await w.api('POST', '/api/sync', {channelId: 'https://weixin.qq.com/sph/OTHER1', pay: true})).id;
  w.add(2); w.add(3);
  const written = async id => (await w.rows(`SELECT COUNT(*) AS n FROM downloadstarry_sync_files WHERE recordedAt > 0 AND sourceId = '${id}'`))[0].n, early = [];
  w.onJob = async () => {
    for (let wait = 0; wait < 100 && !await written(first); wait++) await new Promise(resolve => setTimeout(resolve, 10));
    early.push([await written(first), await written(second)]);
  };
  await w.tick();
  assert.ok(first !== second && early.length >= 2);
  assert.deepEqual([...new Set(early.map(String))], ['1,0'], '存完的帳號不必等，還在存的帳號一個都沒有先寫');
  const [{n: saved}] = await w.rows("SELECT COUNT(*) AS n FROM downloadstarry_sync_files WHERE fileId != ''");
  assert.equal(await written(first) + await written(second), saved, '影片存完，同一輪就把資料檔補齊');
});

test('the download service restarting in the middle of an upload only costs a moment', async () => {
  w.connected.push('gdrive');
  w.env.REST_MS = 40;
  for (let number = 1; number <= 5; number++) w.add(number);
  await add({sorted: false, perDay: 0});
  const {container} = w;
  let gone = 0;
  // 四支都傳到一半時，容器裡的檔案不見了
  w.container = async request => {
    const range = request.headers.get('Range');
    if (/\/file$/.test(request.url) && range && range !== 'bytes=0-0' && gone < 20) { gone += 1; return Response.json({error: '找不到這個下載'}, {status: 404}); }
    return container(request);
  };
  await w.tick();
  const {backup, problems} = await read();
  assert.ok(gone === 20 && !(problems.backup?.until > Date.now() + 60000), '不可以當成連續失敗，停下來半小時');
  assert.ok(backup.done >= 1 && backup.lost === 0, '同一輪就接著存其他的');
});

test('the owner can check every saved file against the best version, for free and in parts', async () => {
  w.connected.push('gdrive');
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({sorted: false, perDay: 0}), check = (after = '') => w.api('POST', `/api/sync/${id}/quality`, {after});
  await w.tick();
  const calls = w.calls.length, size = (await w.rows('SELECT size FROM downloadstarry_sync_files'))[0].size;
  await w.rows(`UPDATE downloadstarry_sync_videos SET best = ${size}`);
  assert.deepEqual({...await check(), code: 0}, {checked: 3, lower: 0, unsure: 0, missing: 0, next: '', code: 0});
  // 微信沒有列出各種畫質：和作者的原檔一樣大就是最高畫質，不一樣或不知道的才算無法核對
  await w.rows('UPDATE downloadstarry_sync_videos SET best = 0');
  const original = bytes => w.rows(`UPDATE downloadstarry_sync_raw SET data = json_set(data, '$.objectDesc.media[0].fileSize', ${bytes}) RETURNING 1`);
  for (const [bytes, unsure] of [[size, 0], [size * 2, 3], [0, 3]]) {
    await original(bytes);
    assert.deepEqual([(await read()).backup.unsure, (await check()).unsure], [unsure, unsure]);
  }
  await w.rows(`UPDATE downloadstarry_sync_videos SET best = ${size}`);
  // 紀錄寫錯了也查得出來：看的是 Google 回報的實際檔案
  const file = number => w.drive.files.find(({appProperties}) => appProperties?.video === idOf(number));
  file(2).bytes = file(2).bytes.subarray(0, Math.floor(size / 2));
  await w.rows('UPDATE downloadstarry_sync_files SET tries = 3');
  assert.equal((await read()).backup.lower, 0);
  const second = await check();
  assert.deepEqual([second.lower, (await read()).backup.lower], [1, 1]);
  assert.deepEqual(await w.rows(`SELECT tries, savedAt FROM downloadstarry_sync_files WHERE videoId = '${idOf(2)}'`), [{tries: 0, savedAt: 0}], '馬上重抓');
  assert.equal((await check(idOf(2))).checked, 1, '從上一批接著查');
  assert.equal(w.calls.length, calls, '不查 TikHub');
  assert.equal((await check('x')).code, 400);
  await w.tick();
  assert.deepEqual([(await check()).lower, file(2).bytes.length, w.calls.length], [0, size, calls], '同一個檔案換成最高畫質');
});

test('a run keeps its account while it works, and one that was killed is taken over soon', async () => {
  w.connected.push('gdrive');
  w.env.LEASE_MS = 60;
  w.add(1);
  const id = await add({sorted: false, perDay: 0}), left = async () => (await w.rows('SELECT leaseUntil FROM downloadstarry_sync_sources'))[0].leaseUntil;
  await w.rows('UPDATE downloadstarry_sync_sources SET leaseUntil = 0');
  let held = 0;
  w.onJob = async () => { if (!held) { await new Promise(resolve => setTimeout(resolve, 200)); held = await left() - Date.now(); } };
  await w.tick();
  assert.ok(held > 0, '處理很久時還是鎖著，不會有另一輪來搶');
  assert.equal(await left(), 0);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(await left(), 0, '做完以後不會又鎖回去');
  // 被中止的那一輪沒有解鎖：過期以後就接手。
  w.add(2);
  await w.rows(`UPDATE downloadstarry_sync_sources SET leaseUntil = ${Date.now() + 40}, nextAt = 0, state = json_set(state, '$.relist', 1)`);
  await w.tick();
  assert.deepEqual([w.drive.videos().length, await left(), Boolean(id)], [2, 0, true]);
});

// 2026-12-24：剛存好的影片又被當成「拿到更高畫質」再傳一次，容器的傳出量變成兩倍，而傳出量超過額度要收費。
test('every new video leaves the container exactly once', async () => {
  w.connected.push('gdrive');
  for (const number of [1, 2, 3]) w.add(number, [], {best: 40});
  w.sizes = [40];
  await add({sorted: false, perDay: 0});
  await w.tick();
  const [videos, covers] = ['video/', 'image/'].map(type => w.drive.files.filter(({mimeType}) => mimeType.startsWith(type)).length);
  assert.deepEqual([videos, covers], [3, 3]);
  assert.equal(w.drive.calls.filter(call => call === 'upload').length, videos + covers, '每支影片、每張封面只能上傳一次');
});

test('a lower copy left in Google Drive by an interrupted round is replaced, an equal one is kept', async () => {
  w.connected.push('gdrive');
  w.add(1, [], {best: 100}); w.add(2, [], {best: 100});
  w.sizes = [100];
  await add({sorted: false, perDay: 0});
  const keys = (await w.rows('SELECT videoId FROM downloadstarry_sync_videos ORDER BY videoId')).map(({videoId}) => videoId);
  for (const [index, length] of [[0, 40], [1, 100]]) w.drive.add({name: `舊的${index}.mp4`, mimeType: 'video/mp4', appProperties: {video: keys[index]}, bytes: Buffer.alloc(length)});
  await w.tick();
  assert.deepEqual(w.drive.videos().map(({name, bytes}) => [name, bytes.length]), [['舊的0.mp4', 100], ['舊的1.mp4', 100]]);
  assert.equal(w.drive.calls.filter(call => call === 'upload').length, 1 + 2, '只有較低的那支要換，另外是兩張封面');
});

test('a saved file that is not the best version of WeChat is fetched again and replaced in place', async () => {
  w.connected.push('gdrive');
  w.add(1);
  w.sizes = [40];
  const id = await add({sorted: false, perDay: 0}), find = async query => (await w.api('GET', `/api/sync/${id}/videos?${query}`)).videos.map(({size, better}) => [size, better]);
  const later = () => w.rows('UPDATE downloadstarry_sync_files SET savedAt = 0');
  await w.tick();
  assert.deepEqual([await find(''), await find('low=1')], [[[40, null]], []]);
  // 以前存到較低的版本：重抓最高的，換掉同一個檔案。
  const [file] = w.drive.videos();
  Object.assign(file, {parents: ['elsewhere'], name: '我改的名字.mp4'});
  await w.rows('UPDATE downloadstarry_sync_videos SET best = 100');
  await later();
  assert.deepEqual([await find('low=1'), (await w.api('GET', `/api/sync/${id}`)).backup.lower], [[[40, 100]], 1]);
  const calls = w.calls.length;
  w.sizes = [100];
  await w.tick();
  assert.deepEqual([w.drive.videos().map(({id: same, name, parents, bytes}) => [same, name, parents[0], bytes.length]), await find('low=1'), w.calls.length], [[[file.id, '我改的名字.mp4', 'elsewhere', 100]], [], calls]);
});

test('a lower version is refused and tried again, and only kept after three tries, clearly marked', async () => {
  w.connected.push('gdrive');
  w.add(1, [], {best: 100});
  w.sizes = [40];
  const id = await add({sorted: false, perDay: 0}), state = async () => { const {backup: {done, lower, left}} = await w.api('GET', `/api/sync/${id}`); return [done, lower, left]; };
  const again = async () => { await w.rows('UPDATE downloadstarry_sync_files SET savedAt = 0'); await w.tick(); };
  await w.tick();
  assert.deepEqual([w.drive.videos().length, await state()], [0, [0, 0, 1]], '微信忙線給了較低的版本：不收');
  await again();
  assert.equal(w.drive.videos().length, 0);
  await again();
  assert.deepEqual([w.drive.videos().length, await state()], [1, [1, 1, 0]], '試到最後還是只有這個：先留著，但標出來');
  const jobs = w.jobs.length;
  await again();
  assert.equal(w.jobs.length, jobs, '不會一直重試');
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/videos?low=1`)).videos.map(({size, better, refetch, kept}) => [size, better, refetch, kept]), [[40, 100, false, false]]);

  // 看過以後略過：不再提醒、不再重抓，檢查畫質也不會叫回來；可以恢復。
  const keep = more => w.api('POST', `/api/sync/${id}`, {action: 'keepLower', videos: [idOf(1)], ...more}), numbers = async () => { const {backup: {done, lower, kept, left}} = await w.api('GET', `/api/sync/${id}`); return [done, lower, kept, left]; };
  assert.equal((await keep()).code, 200);
  assert.deepEqual(await numbers(), [1, 0, 1, 0]);
  await w.api('POST', `/api/sync/${id}/quality`, {after: ''});
  await again();
  assert.deepEqual([await numbers(), w.jobs.length], [[1, 0, 1, 0], jobs]);
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/videos?low=1`)).videos.map(({kept}) => kept), [true]);
  await keep({on: false});
  assert.deepEqual(await numbers(), [1, 1, 0, 0]);
  // 付費重抓：沒有同意不查，每支只付一次；拿到更高的才換掉，沒有就留著。
  const {tikhub} = w, asked = [], buy = body => w.api('POST', `/api/sync/${id}`, {action: 'refetchLower', videos: [idOf(1)], ...body});
  w.tikhub = (path, body) => { if (!body?.object_id) return tikhub(path, body); asked.push(body.object_id); return new Response(`{"code":200,"data":{"objectResponses":[{"object":${w.object(w.videos[0])}}]}}`); };
  assert.deepEqual([(await buy()).code, (await buy({pay: true, videos: []})).code, (await buy({pay: true, videos: [idOf(1), idOf(1)]})).code, asked.length], ['PAYMENT', 400, 400, 0]);
  w.tikhub = () => new Response('{}', {status: 402});
  assert.match((await buy({pay: true})).error, /餘額不足/);
  w.tikhub = (path, body) => { asked.push(body.object_id); return new Response(`{"code":200,"data":{"objectResponses":[{"object":${w.object(w.videos[0])}}]}}`); };
  const answers = await Promise.all([buy({pay: true}), buy({pay: true})]);
  assert.deepEqual([asked.length, answers.map(({code}) => code).sort()], [1, [200, 409]], '餘額不足沒有扣款，之後可以再按；同時按兩次只付一次');
  assert.doesNotMatch(JSON.stringify(answers), /encfilekey|token=/);
  for (let round = 0; round < 4; round++) await again();
  assert.deepEqual([await numbers(), w.drive.videos().map(({bytes}) => bytes.length), (await buy({pay: true})).code, asked.length], [[1, 1, 0, 0], [40], 409, 1], '微信還是只給較低的：留著，不能再付第二次');
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/videos?low=1`)).videos.map(({asked}) => asked), [true]);
  await w.rows("UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.gdrive.asked')");
  assert.equal((await buy({pay: true})).code, 200);
  w.sizes = [100];
  await again();
  assert.deepEqual([await numbers(), w.drive.videos().map(({bytes}) => bytes.length)], [[1, 0, 0, 0], [100]], '拿到更高的：換掉同一個檔案');
  w.tikhub = tikhub;
  // 微信把轉檔的大小寫得比原檔還大，存到的就是原檔：不算較低。
  await w.rows('UPDATE downloadstarry_sync_files SET size = 40, tries = 3');
  assert.equal((await numbers())[1], 1);
  await w.rows("UPDATE downloadstarry_sync_raw SET data = json_set(data, '$.objectDesc.media[0].fileSize', 40)");
  assert.equal((await numbers())[1], 0);
  await w.rows("UPDATE downloadstarry_sync_raw SET data = json_remove(data, '$.objectDesc.media[0].fileSize')");

  await w.rows('UPDATE downloadstarry_sync_files SET tries = 1');
  await keep();
  assert.deepEqual(await numbers(), [1, 1, 0, 1], '還會自動重抓的不能略過');
  for (const bad of [{videos: []}, {videos: ["1' OR 1"]}, {videos: 'x'}, {on: 1}]) assert.equal((await keep(bad)).code, 400);
});

test('the best size is the one of the highest resolution, whatever the codec', () => {
  const spec = (width, height, codingFormat, size) => ({width, height, codingFormat, bypass: `{"size_ps":${size}}`});
  assert.equal(bestSize([spec(720, 1280, 'h264', 900), spec(1080, 1920, 'h264', 500), spec(1080, 1920, 'h264', 700)]), 700);
  assert.equal(bestSize([spec(1080, 1920, 'h264', 700), spec(1080, 1920, 'h265', 500)]), 500);
  assert.equal(bestSize([spec(936, 1088, 'h264', 500), spec(932, 1088, 'h264', 900), spec(640, 746, 'h264', 2000)]), 900, '只差幾個像素算一樣大');
  assert.deepEqual([bestSize([spec(0, 0, 'h264', 5)]), bestSize([{fileFormat: 'xWT111'}]), bestSize(undefined)], [5, 0, 0]);
});

test('the library filters and sorts by the real size of the file in Google Drive', async () => {
  w.connected.push('gdrive');
  for (let number = 1; number <= 4; number++) w.add(number);
  const id = await add({sorted: false, perDay: 0});
  const find = async query => { const {videos, bytes, counts} = await w.api('GET', `/api/sync/${id}/videos?${query}`); return [videos.map(video => [video.title.match(/\d/)[0], video.size]), bytes, counts.all]; };
  await w.tick();
  assert.deepEqual((await find(''))[1], 160, '剛存好就知道大小');
  // 以前存的沒有記大小，下一輪一次向 Google 問完；硬碟裡找不到的不再一直問。
  const sizes = {1: 12e6, 2: 90e6, 3: 200e6};
  for (const [number, size] of Object.entries(sizes)) w.drive.files.find(file => file.appProperties?.video === idOf(Number(number))).bytes = {length: size};
  w.drive.files.find(file => file.appProperties?.video === idOf(4)).trashed = true;
  await w.rows('UPDATE downloadstarry_sync_files SET size = 0');
  await w.tick();
  assert.deepEqual(await find('sort=largest'), [[['3', 200e6], ['2', 90e6], ['1', 12e6], ['4', null]], 302e6, 4]);
  assert.deepEqual(await find('sort=smallest'), [[['1', 12e6], ['2', 90e6], ['3', 200e6], ['4', null]], 302e6, 4]);
  assert.deepEqual(await find('minMB=20&maxMB=100'), [[['2', 90e6]], 90e6, 1]);
  assert.deepEqual(await find('minMB=100'), [[['3', 200e6]], 200e6, 1]);
  assert.deepEqual(await find('maxMB=20'), [[['1', 12e6]], 12e6, 1]);
  assert.deepEqual((await w.rows('SELECT size FROM downloadstarry_sync_files ORDER BY size')).map(({size}) => size), [-1, 12e6, 90e6, 200e6]);
});

test('one press sends what was picked and then stops, with the switch still off', async () => {
  w.collection('甲');
  for (let number = 1; number <= 5; number++) w.add(number, ['甲']);
  w.connected = ['youtube', 'gdrive'];
  const id = await add({targets: ['youtube', 'gjw'], perDay: 2});
  await w.tick(); await w.tick();
  const press = body => w.api('POST', `/api/sync/${id}`, {action: 'once', ...body}), refused = async (body, status, message) => { const {code, error} = await press(body); assert.equal(code, status); assert.match(error, message); };
  const titles = () => w.uploads.youtube.map(({title}) => title), turn = ({once}) => once && [once.done, once.total, once.failed, Boolean(once.over)];
  let source = await read();
  assert.deepEqual([source.once, source.settings.publish, titles()], [null, false, []]);
  for (const count of [0, -1, 1.5, 'x', null]) await refused({count}, 400, /整數/);
  // 只傳一支：最新的那一支，傳完就停。
  source = await press({count: 1});
  assert.deepEqual([turn(source), source.settings.publish], [[0, 1, 0, false], false]);
  await refused({}, 409, /還沒傳完/);
  await w.tick();
  source = await read();
  assert.deepEqual([titles(), turn(source), source.settings.publish, source.count.waiting], [['《影片5》'], [1, 1, 0, true], false, 4]);
  await w.tick(); await tomorrow(); await w.tick();
  assert.equal(titles().length, 1, '沒有再按就不會再傳');
  // 全部：照每天的上限分幾天傳完，之後才存進來的影片不會跟著傳。
  assert.deepEqual(turn(await press({})), [0, 4, 0, false]);
  await w.tick();
  assert.deepEqual([titles().length, turn(await read())], [3, [2, 4, 0, false]]);
  w.add(6, ['甲']);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick(); await tomorrow(); await w.tick();
  source = await read();
  assert.deepEqual([titles(), turn(source), source.count.waiting], [['《影片5》', '《影片4》', '《影片3》', '《影片2》', '《影片1》'], [4, 4, 0, true], 1]);
  // 途中按停止；途中把分類取消，剩下的不傳也會自己停。
  await press({}); source = await w.api('POST', `/api/sync/${id}`, {action: 'pause'});
  assert.equal(source.once, null);
  await w.tick();
  await press({});
  await w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: source.lists[0].id, enabled: false}]});
  await w.tick();
  source = await read();
  assert.deepEqual([titles().length, turn(source)], [5, [0, 1, 0, true]]);
  await refused({}, 400, /沒有要傳的影片/);
  await w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: source.lists[0].id, enabled: true}]});
  // 打開第二階段就不用單次同步了。
  await press({});
  source = await start(id);
  assert.deepEqual([source.once, source.settings.publish], [null, true]);
  await refused({}, 400, /已經打開/);
  await w.tick();
  assert.equal(titles().length, 6);
});

test('repeats are found across accounts even when the second one was cut and named differently', () => {
  const day = 86400, base = 1700000000, video = (source, title, caption, duration, days) => ({source, title, caption, duration, publishedAt: base + days * day});
  const long = '五月二十一日安利專場研討會亮相化妝品創新大會，專家分享皮膚細胞衰老的最新研究成果';
  const videos = [
    video('a', '不老投手', '一位投手的故事', 226, 0), video('b', '不老投手', '七十歲的他還在球場上投球，靠的是什麼', 228, 1), // 標題一樣，差 2 秒
    video('a', '權威聚首', long, 90, 3), video('b', '一場研討會', `${long}，歡迎一起來看`, 93, 5), // 標題改寫，說明一樣
    video('a', '权威聚首 共话', `${long}（二）`, 91, 60), // 隔太久，不算
    video('b', '定製營養餐，健康一早到位！', '紅棗銀耳杏仁奶加上優質蛋白粉，補充一天的活力', 55, 100), video('b', '定製營養餐，健康一早到位！', '芒果雪梨蛋白飲加上綜合維生素，清爽開始新的一天', 56, 101), // 同帳號的系列，不是重複
    video('b', '1招實現營養均衡', '這樣補充礦物質和維生素，經濟、方便又有效，全家人都適合', 156, 200), video('b', '一招實現營養均衡', '這樣補充礦物質和維生素，經濟、方便又有效，全家人都適合', 156, 620), // 同帳號重發
    video('a', '萬事安利', '新年祝福', 464, 300), video('b', '萬事安利', '新年快樂', 265, 301), // 標題一樣，長度差很多
    video('a', '微信視頻號影片', '', 67, 400), video('b', '微信視頻號影片', '', 68, 400), // 沒有標題的不能互相比
  ];
  const found = findRepeats(videos).map(({kind, members, gap}) => [kind, members, gap]).sort((x, y) => x[1][0] - y[1][0]);
  assert.deepEqual(found, [['both', [0, 1], 2], ['both', [2, 3], 3], ['title', [5, 6], 1], ['again', [7, 8], 0], ['title', [9, 10], 199]]);
  // 一支在另一個帳號只對到最像的那一支；三個帳號都有的在同一組。
  const three = [video('a', '你是美好的答案', long, 88, 0), video('b', '你是美好的答案', long, 88, 1), video('b', '關於答案', `${long}完整版`, 90, 2), video('c', '你是美好的答案', long, 89, 3)];
  assert.deepEqual(findRepeats(three).map(({kind, members}) => [kind, members]), [['both', [0, 1, 3]]]);
  assert.deepEqual(findRepeats([]), []);
});

test('the overview compares every account and lists the repeats, without paying or changing anything', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  w.add(1, [], {title: '不老投手', seconds: 60}); w.add(2, [], {seconds: 90});
  const id = await add({targets: ['youtube']});
  await w.tick();
  await start(id); await w.tick();
  // 第二個帳號：一支是同樣的內容，多 2 秒。
  const other = '22222222-3333-4444-5555-666666666666', copy = async (video, more) => {
    const [row] = await w.rows(`SELECT * FROM downloadstarry_sync_videos WHERE videoId = '${video}'`), next = {...row, sourceId: other, done: '{}', ...more}, names = Object.keys(next);
    await w.env.STARRY_ID_DB.prepare(`INSERT INTO downloadstarry_sync_videos (${names.join()}) VALUES (${names.map(() => '?').join()})`).bind(...Object.values(next)).run();
  };
  const [source] = await w.rows('SELECT * FROM downloadstarry_sync_sources'), next = {...source, id: other, channelId: 'sph-other', name: '另一個', createdAt: source.createdAt + 1}, columns = Object.keys(next);
  await w.env.STARRY_ID_DB.prepare(`INSERT INTO downloadstarry_sync_sources (${columns.join()}) VALUES (${columns.map(() => '?').join()})`).bind(...Object.values(next)).run();
  await copy(idOf(1), {videoId: '777', duration: 62});
  const calls = w.calls.length, before = JSON.stringify(await w.rows('SELECT * FROM downloadstarry_sync_videos ORDER BY sourceId, videoId'));
  const {accounts, groups, spare} = await w.api('GET', '/api/sync/overview');
  assert.deepEqual(accounts.map(({name, videos, saved, shared, platforms}) => [name, videos, saved, shared, platforms]), [[source.name, 2, 2, 1, {youtube: 2}], ['另一個', 1, 0, 1, {}]]);
  assert.deepEqual(groups.map(({kind, gap, videos}) => [kind, gap, videos.map(video => [video.account, video.id, Boolean(video.url), video.size > 0])]), [['both', 2, [[source.name, idOf(1), true, true], ['另一個', '777', false, false]]]]);
  assert.equal(spare.videos, 1);
  assert.deepEqual(groups[0].videos.map(({width, height}) => [width, height]), [[1280, 720], [0, 0]], '解析度，沒有存的不知道');
  assert.deepEqual([w.calls.length, JSON.stringify(await w.rows('SELECT * FROM downloadstarry_sync_videos ORDER BY sourceId, videoId'))], [calls, before]);
  assert.deepEqual(groups[0].videos.map(({send, lists}) => [send, lists.length > 0]), [[true, true], [false, false]], '已經傳過的優先');
  // 封面縮圖：有存的才有。
  assert.equal((await w.api('GET', `/api/sync/${other}/cover?id=777`)).code, 404);
  const cover = await handle(new Request(`https://download.starry.phd/api/sync/${id}/cover?id=${idOf(1)}`, {headers: {Cookie: `downloadstarry_session=${SESSION}`}}), w.env, {waitUntil() {}});
  assert.deepEqual([cover.status, cover.headers.get('Content-Type').startsWith('image/'), cover.headers.get('Cache-Control').includes('private')], [200, true, true]);
});

test('of two repeats only the larger file is uploaded, and the owner can choose the other one', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  const long = '五月二十一日安利專場研討會亮相化妝品創新大會，專家分享皮膚細胞衰老的最新研究成果';
  w.add(1, [], {title: '權威聚首', seconds: 60}); w.add(2, [], {seconds: 90}); w.add(3, [], {title: '權威聚首 共話皮膚', seconds: 62});
  const id = await add({targets: ['youtube']}), key = videoId => ({source: id, id: videoId}), sent = () => w.uploads.youtube.map(({title}) => title);
  await w.tick();
  // 兩支內容一樣，第 3 支的檔案比較大。放在另一個帳號比較像實際情況，但規則相同，這裡用同帳號重發。
  await w.rows(`UPDATE downloadstarry_sync_videos SET title = '權威聚首' WHERE videoId IN ('${idOf(1)}', '${idOf(3)}') RETURNING 1`);
  await w.rows(`UPDATE downloadstarry_sync_files SET draft = json_set(draft, '$.title', '權威聚首', '$.caption', '${long}'), size = CASE WHEN videoId = '${idOf(3)}' THEN 900 ELSE 500 END WHERE videoId IN ('${idOf(1)}', '${idOf(3)}') RETURNING 1`);
  const look = async () => { const {groups} = await w.api('GET', '/api/sync/overview'); return groups.map(({kind, choice, videos}) => [kind, choice, videos.filter(({send}) => send).map(video => video.id)]); };
  assert.deepEqual(await look(), [['again', 'auto', [idOf(3)]]]);
  let source = await read();
  assert.deepEqual([source.count.waiting, source.excluded.twins], [2, 1]);
  // 網頁自己算的數量要和伺服器相同。
  const figures = await w.api('POST', `/api/sync/${id}/figures`, {settings: {}}), mine = tally(figures, source.settings, new Set(source.lists.filter(({enabled}) => enabled).map(({id: list}) => list)));
  assert.deepEqual([mine.count.waiting, mine.excluded.twins], [2, 1]);
  assert.equal((await videosOf(id)).counts.excluded, 1);

  // 改傳另一支、都傳、恢復自動。
  const change = (video, keep) => w.api('POST', '/api/sync/overview', {...key(video), keep});
  await change(idOf(1), 'only');
  assert.deepEqual(await look(), [['again', 'mine', [idOf(1)]]]);
  await change(idOf(1), 'all');
  assert.deepEqual([await look(), (await read()).count.waiting], [[['again', 'mine', [idOf(1), idOf(3)]]], 3]);
  await change(idOf(3), 'auto');
  assert.deepEqual(await look(), [['again', 'auto', [idOf(3)]]]);
  assert.deepEqual([(await change(idOf(2), 'only')).code, (await change(idOf(1), 'x')).code, (await w.api('POST', '/api/sync/overview', {keep: 'only'})).code], [404, 400, 400]);

  await start(id); await w.tick();
  assert.equal(sent().length, 2);
  assert.equal((await w.rows(`SELECT json_extract(done, '$.youtube.id') AS yt FROM downloadstarry_sync_videos WHERE videoId = '${idOf(1)}'`))[0].yt, null);
  // 傳過以後，就算另一支比較大也不換。
  await w.rows(`UPDATE downloadstarry_sync_files SET size = 2000 WHERE videoId = '${idOf(1)}' RETURNING 1`);
  assert.deepEqual(await look(), [['again', 'auto', [idOf(3)]]]);
  await w.tick();
  assert.equal(sent().length, 2);
});

test('which repeat to upload: what is on a platform first, then the larger file, and nothing is decided when unsure', () => {
  const video = (id, size, more = {}) => ({source: 's', id, size, fileId: size ? 'f' : '', lists: [], publishedAt: 1, status: 'waiting', done: '{"gdrive":{"id":"g"}}', ...more}), ids = (group, picks) => { const {choice, keep} = chooseOne({kind: 'both', match: 0.9, ...group}, picks); return [choice, keep.map(({id}) => id)]; };
  const [small, large] = [video('a', 5), video('b', 9)], sent = video('a', 5, {done: '{"youtube":{"id":"y"}}'});
  assert.deepEqual(ids({videos: [small, large]}), ['auto', ['b']]);
  assert.deepEqual(ids({videos: [sent, large]}), ['auto', ['a']]);
  assert.deepEqual(ids({videos: [video('a', 5, {status: 'working'}), large]}), ['auto', ['a']]);
  assert.deepEqual(ids({videos: [video('a', 9, {lists: ['健康']}), large]}), ['auto', ['a']], '一樣大時，有分類的優先');
  assert.deepEqual(ids({videos: [video('a', 0), large]}), ['auto', ['b']]);
  for (const group of [{videos: [small, large], match: 0.7}, {videos: [small, large], kind: 'title'}, {videos: [video('a', 0), video('b', 0)]}]) assert.deepEqual(ids(group), ['all', ['a', 'b']]);
  assert.deepEqual(ids({videos: [small, large], match: 0.7}, new Map([['s/a', {mode: 'only', at: 1}]])), ['mine', ['a']]);
});

test('a hidden Odysee video starts with the name of its playlist, YouTube and public videos do not', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  w.collection('企業實力'); w.collection('節日節氣');
  w.add(1, ['企業實力']); w.add(2, ['企業實力']); w.collections[1].videos.push(w.collections[0].videos[1]);
  const id = await add({name: '微信安利', targets: ['youtube', 'odysee'], odyseeChannel: 'main'}), titles = name => w.uploads[name].map(({title}) => title).sort();
  await start(id); await w.tick(); await w.tick();
  assert.deepEqual(titles('youtube'), ['《影片1》', '《影片2》']);
  assert.deepEqual(titles('odysee'), ['微信安利-企業實力 | 《影片1》', '微信安利-企業實力 | 《影片2》']);
  assert.ok(w.uploads.odysee.every(({name}) => !name.includes('微信')), '網址只用原本的標題');
  // 預覽用的播放清單名稱，和實際上傳的相同。
  const {sample} = await w.api('GET', `/api/sync/${id}/fields?id=${idOf(1)}`);
  assert.equal(shelved(sample.title, sample.shelves), '微信安利-企業實力 | 《影片1》');

  // 以前上傳、沒有加名稱的，算是舊的設定；更新以後就加上。
  await w.rows(`UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.odysee.form', 'old') WHERE videoId = '${idOf(1)}' RETURNING 1`);
  assert.equal((await w.api('GET', `/api/sync/${id}/rewrite`)).videos.find(video => video.id === idOf(1)).platforms.odysee.state, 'old');
  await renew(id, {videos: [idOf(1)], platforms: ['odysee']}); await w.tick();
  assert.equal(w.renewed.filter(([platform]) => platform === 'odysee').at(-1)[1].title, '微信安利-企業實力 | 《影片1》');

  // 改了分類，標題上的名稱就是舊的。
  const state = async () => (await w.api('GET', `/api/sync/${id}/rewrite`)).videos.find(video => video.id === idOf(1)).platforms.odysee.state;
  assert.equal(await state(), 'fresh');
  await w.rows(`UPDATE downloadstarry_sync_members SET listId = (SELECT listId FROM downloadstarry_sync_lists WHERE name = '節日節氣') WHERE videoId = '${idOf(1)}' RETURNING 1`);
  assert.equal(await state(), 'old');
  await renew(id, {videos: [idOf(1)], platforms: ['odysee']}); await w.tick();
  assert.deepEqual([w.renewed.filter(([platform]) => platform === 'odysee').at(-1)[1].title, await state()], ['微信安利-節日節氣 | 《影片1》', 'fresh']);

  // 公開的影片可以放進播放清單，標題不加。
  await w.api('POST', `/api/sync/${id}`, {settings: {privacy: 'public'}});
  w.add(3, ['企業實力']);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick(); await w.tick();
  assert.ok(titles('odysee').includes('《影片3》'));
});

test('YouTube saying that covers change too often only delays the covers, never the uploads', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  w.add(1); w.add(2);
  const id = await add({targets: ['youtube']});
  await w.tick();
  w.refuse.covers = {status: 429, error: '{"reason":"uploadRateLimitExceeded","message":"The user has uploaded too many thumbnails recently."}'};
  await start(id); await w.tick();
  const source = await read(), rows = await w.rows('SELECT status, nextAt, done FROM downloadstarry_sync_videos');
  assert.deepEqual([w.uploads.youtube.length, source.pauses], [2, []]);
  assert.ok(rows.every(({status, nextAt, done}) => status === 'waiting' && nextAt > Date.now() + 50 * 60000 && JSON.parse(done).youtube.bare));
  w.refuse = {};
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.coversAt') RETURNING 1");
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.dressed.length, (await w.rows("SELECT COUNT(*) AS n FROM downloadstarry_sync_videos WHERE status = 'done'"))[0].n], [2, 2, 2]);
});

test('while the YouTube quota is used up its playlists cannot be read either, and videos still go to the other platforms', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  w.add(1); w.add(2);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'main'}), later = async () => { // 一小時後重新確認平台
    await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.connectedAt', '$.stuck') RETURNING 1");
    await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
    await w.tick();
    return read();
  };
  await start(id); await w.tick(); await w.tick();
  assert.equal(w.uploads.youtube.length, 2);
  w.add(3); w.refuse.youtube = {status: 403, error: '{"reason":"quotaExceeded"}'};
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  assert.equal((await later()).pauses[0].platform, 'youtube');
  // YouTube 連清單都讀不到：不說成發生問題，三支都照樣傳到剛連接的 Odysee，不管 YouTube 上有沒有。
  Object.assign(w, {playlistsDown: true, connected: ['youtube', 'odysee', 'gdrive']});
  assert.equal((await later()).problems.upload, null);
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length], [2, 3]);
  // 額度恢復但清單還讀不到：先不傳，不可以重複建立清單。
  const made = w.playlists.length;
  w.refuse = {};
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.pauses') RETURNING 1");
  assert.ok((await later()).problems.upload);
  assert.deepEqual([w.uploads.youtube.length, w.playlists.length], [2, made]);
  w.playlistsDown = false;
  await later();
  assert.equal(w.uploads.youtube.length, 3);
});

test('a cover that YouTube refused when the quota ran out is put on later, without uploading the video again', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  w.add(1);
  const id = await add({targets: ['youtube']}), video = async () => { const [{status, done}] = await w.rows('SELECT status, done FROM downloadstarry_sync_videos'); return [status, JSON.parse(done).youtube]; };
  await w.tick();
  w.refuse.covers = {status: 403, error: '{"reason":"quotaExceeded"}'};
  await start(id);
  await w.tick();
  let [status, youtube] = await video();
  assert.deepEqual([w.uploads.youtube.length, status, youtube.bare, youtube.lists.length, w.dressed.length], [1, 'waiting', true, 1, 0]);
  assert.match((await read()).pauses[0].reason, /額度已用完/);
  // 額度恢復後只補封面。
  delete w.refuse.covers;
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.pauses') RETURNING 1");
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  [status, youtube] = await video();
  assert.deepEqual([w.uploads.youtube.length, status, youtube.bare, w.dressed.map(({videoId, image}) => [videoId, image.byteLength > 0])], [1, 'done', undefined, [[youtube.id, true]]]);
});

test('a video waiting for YouTube until tomorrow still goes to the other platforms now, and gets its cover later', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  w.add(1);
  const id = await add({targets: ['youtube'], odyseeChannel: 'wechat'}), video = async () => { const [{status, nextAt, done}] = await w.rows('SELECT status, nextAt, done FROM downloadstarry_sync_videos'); return {status, late: nextAt > Date.now() + 20 * 60000, ...JSON.parse(done)}; };
  await w.tick();
  w.refuse.covers = {status: 403, error: '{"reason":"quotaExceeded"}'};
  await start(id); await w.tick();
  let now = await video();
  assert.deepEqual([now.status, now.late, now.youtube.bare], ['waiting', true, true]);

  // 擁有者改傳 Odysee：不必等 YouTube 的額度恢復。
  await w.api('POST', `/api/sync/${id}`, {settings: {targets: ['odysee']}});
  await w.tick();
  now = await video();
  assert.deepEqual([w.uploads.odysee.length, now.status, now.youtube.bare, (await read()).platforms.odysee.done], [1, 'done', true, 1]);

  // 之後再勾回 YouTube：不重傳，只補封面。
  w.refuse = {};
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.pauses') RETURNING 1");
  await w.api('POST', `/api/sync/${id}`, {settings: {targets: ['youtube', 'odysee']}});
  await w.tick();
  now = await video();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length, now.status, now.youtube.bare, w.dressed.length], [1, 1, 'done', undefined, 1]);
});

test('trying YouTube again works while another platform is still being sent to', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat'});
  await w.tick();
  w.refuse.youtube = {status: 403, error: '{"reason":"quotaExceeded"}'};
  await start(id);
  // 第二支傳到一半時，擁有者按了「馬上再試」。
  const {odyseeTarget} = w.env.PLATFORMS;
  let pressed = false;
  w.env.PLATFORMS.odyseeTarget = async () => {
    if (!pressed && w.uploads.odysee.length === 1) { pressed = true; w.refuse = {}; await w.api('POST', `/api/sync/${id}`, {action: 'resume'}); }
    return odyseeTarget();
  };
  await w.tick();
  w.env.PLATFORMS.odyseeTarget = odyseeTarget;
  assert.ok(pressed);
  assert.deepEqual((await read()).pauses, [], '沒有被正在跑的那一輪蓋回去');
  await w.tick(); await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length], [3, 3]);
});

test('a platform that failed is tried again soon even while YouTube rests until tomorrow', async () => {
  Object.assign(w, {connected: ['youtube', 'gjw', 'gdrive']});
  w.add(1);
  const id = await add({targets: ['youtube', 'gjw']});
  await w.tick();
  w.refuse = {youtube: {status: 403, error: '{"reason":"quotaExceeded"}'}, gjw: {error: '不接受這支影片'}};
  await start(id); await w.tick();
  const [{status, nextAt, done}] = await w.rows('SELECT status, nextAt, done FROM downloadstarry_sync_videos');
  assert.deepEqual([status, JSON.parse(done).gjw.error, Boolean(JSON.parse(done).gjw.final), JSON.parse(done).youtube], ['waiting', '不接受這支影片', false, undefined]);
  assert.ok(nextAt < Date.now() + 40 * 60000, '不必等到明天');
});

test('after sending one range, widening it sends only the rest, and a platform added later gets what the others already have', async () => {
  for (const [number, seconds] of [[1, 60], [2, 65], [3, 200], [4, 20], [5, 300]]) w.add(number, [], {seconds});
  w.connected = ['youtube', 'gdrive'];
  const id = await add({targets: ['youtube'], perDay: 0, skipSeconds: 54, maxSeconds: 70, odyseeChannel: 'wechat'}), change = settings => w.api('POST', `/api/sync/${id}`, {settings}), press = () => w.api('POST', `/api/sync/${id}`, {action: 'once'});
  await w.tick(); await w.tick();
  const sent = name => w.uploads[name].map(({title}) => title.match(/\d/)[0]).sort().join('');
  await press(); await w.tick();
  assert.deepEqual([sent('youtube'), (await read()).count.waiting], ['12', 0]);
  // 改成全部：沒有再按就不會傳；按了只傳剩下的，傳過的不重複。
  assert.equal((await change({skipSeconds: 0, maxSeconds: 0})).count.waiting, 3);
  await w.tick();
  assert.equal(sent('youtube'), '12');
  assert.equal((await press()).once.total, 3);
  await w.tick();
  assert.deepEqual([sent('youtube'), (await read()).count.waiting], ['12345', 0]);
  assert.equal((await press()).code, 400);
  // 之後才選 Odysee：數量馬上正確，再按一次只補傳 Odysee。
  w.connected = ['youtube', 'odysee', 'gdrive'];
  assert.equal((await change({targets: ['youtube', 'odysee']})).count.waiting, 5);
  await press(); await w.tick();
  assert.deepEqual([sent('youtube'), sent('odysee'), (await read()).count.waiting], ['12345', '12345', 0]);
  // 早就選了、後來才連接的平台（乾淨世界通過審核）：按的時候才認得，也只補那一個。
  await change({targets: ['youtube', 'odysee', 'gjw']});
  assert.equal((await press()).code, 400);
  w.connected = ['youtube', 'odysee', 'gjw', 'gdrive'];
  const {platforms} = await read();
  assert.deepEqual([platforms.gjw.total, platforms.gjw.done], [5, 0]);
  assert.equal((await press()).once.total, 5);
  await w.tick();
  assert.deepEqual([sent('youtube'), sent('odysee'), sent('gjw'), (await read()).platforms.gjw.done], ['12345', '12345', '12345', 5]);
});

test('a single sync whose video failed can be retried, and it does not wait for ever', async () => {
  w.collection('甲');
  w.add(1, ['甲']); w.add(2, ['甲']);
  w.connected = ['youtube', 'gdrive'];
  const id = await add({targets: ['youtube'], perDay: 0});
  await w.tick(); await w.tick();
  await w.api('POST', `/api/sync/${id}`, {action: 'once', count: 1});
  w.refuse.youtube = {status: 400, error: '{"reason":"invalidTitle"}'};
  for (let round = 0; round < 5; round++) { await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1'); await w.tick(); }
  let {once, count} = await read();
  assert.deepEqual([once.done, once.failed, Boolean(once.over), count.waiting], [0, 1, true, 1]);
  w.refuse = {};
  await w.api('POST', `/api/sync/${id}`, {action: 'retry'});
  await w.tick();
  ({once, count} = await read());
  assert.deepEqual([once.done, once.failed, Boolean(once.over), count.waiting, w.uploads.youtube.length], [1, 0, true, 1, 1]);
});

test('a video that was sent stays sent when its category is unticked and ticked again', async () => {
  w.collection('甲'); w.collection('乙');
  w.add(1, ['甲'], {seconds: 100}); w.add(2, ['甲'], {seconds: 200});
  const id = await add({perDay: 1, targets: ['youtube', 'gjw']}); // 乾淨世界還沒連接
  const [first, second] = (await read()).lists.map(list => list.id), tick = (list, enabled) => w.api('POST', `/api/sync/${id}/lists`, {changes: [{id: list, enabled}]});
  const numbers = ({count, lists}) => [count.waiting, count.done, count.filing, count.seconds, ...lists.map(({done, total}) => `${done}/${total}`)];
  await tick(second, false);
  await start(id);
  assert.deepEqual(numbers(await read()), [2, 0, 0, 300, '0/2', '0/0']);
  await w.tick();
  const uploaded = w.uploads.youtube[0].title.includes('1') ? 1 : 2;
  assert.deepEqual(numbers(await read()), [1, 1, 0, uploaded === 1 ? 200 : 100, '1/2', '0/0'], '會傳的不含已經傳過的');
  await tick(first, false); await tick(first, true);
  assert.deepEqual(numbers(await read()), [1, 1, 0, uploaded === 1 ? 200 : 100, '1/2', '0/0'], '不必重新排一次');
  await tomorrow();
  await w.tick();
  assert.deepEqual(numbers(await read()), [0, 2, 0, 0, '2/2', '0/0']);
  // 改放到另一個分類：影片不再傳，只換播放清單。
  const filed = w.items.length;
  await w.rows(`UPDATE downloadstarry_sync_members SET listId = '${second}' WHERE videoId = '${idOf(1)}' RETURNING 1`);
  await tick(second, true);
  assert.deepEqual(numbers(await read()), [0, 2, 1, 0, '1/1', '1/1']);
  await w.tick();
  assert.deepEqual([numbers(await read()), w.uploads.youtube.length, w.items.length], [[0, 2, 0, 0, '1/1', '1/1'], 2, filed]);
  // 乾淨世界連接以後，兩支都要補傳，才又算還沒傳。
  w.connected = [...w.connected, 'gjw'];
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.connectedAt') RETURNING 1");
  await w.tick();
  assert.deepEqual([numbers(await read()), w.uploads.youtube.length, w.uploads.gjw.length], [[0, 2, 0, 0, '1/1', '1/1'], 2, 2]);
});

test('the numbers worked out in the browser while dragging are the same as the database', async () => {
  const names = ['甲', '乙', '丙'];
  for (const name of names) w.collection(name);
  for (let index = 1; index <= 60; index++) w.add(index, names.filter((_, place) => (index * 7 + place * 5) % 4 === 0), {seconds: [0, 12, 40, 41, 59, 60, 61, 179, 180, 181, 599, 600, 601, 4000][index % 14], title: index % 9 ? `影片 ${index}` : `抽獎 ${index}`});
  const id = await add({sorted: false, skipSeconds: 0});
  const db = w.env.STARRY_ID_DB, {results} = await db.prepare('SELECT videoId FROM downloadstarry_sync_videos WHERE sourceId = ? ORDER BY videoId').bind(id).all();
  for (const [index, {videoId}] of results.entries()) await db.prepare('UPDATE downloadstarry_sync_videos SET status = ?, tags = ? WHERE sourceId = ? AND videoId = ?').bind(['waiting', 'done', 'failed', 'working', 'skipped'][index % 5], JSON.stringify(index % 7 ? [] : ['中國']), id, videoId).run();
  // 傳過了、還在等著放進清單的，兩邊都要算已傳。
  await w.rows(`UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.connected', json('["youtube"]')) RETURNING 1`);
  assert.ok((await w.rows(`UPDATE downloadstarry_sync_videos SET done = '{"youtube":{"id":"yt"}}' WHERE status = 'waiting' AND CAST(substr(videoId, -1) AS INTEGER) % 2 RETURNING 1`)).length > 3);
  await db.prepare("INSERT INTO downloadstarry_sync_members (sourceId, listId, videoId) VALUES (?, 'gone', ?)").bind(id, results[0].videoId).run(); // 已經不在的合集
  const {lists} = await read(), batches = [{list: lists[1].id}, {seconds: 60, most: 600}, {words: '1'}];
  const ranges = [[0, 0], [40, 0], [0, 180], [59, 600], [179, 600], [599, 0], [3600, 0]];
  let checked = 0;
  for (const more of [{}, {without: '抽獎'}, {withoutTags: '中國'}, {batches}, {batches, rest: true}]) {
    const figures = await w.api('POST', `/api/sync/${id}/figures`, {settings: more});
    for (const [skipSeconds, maxSeconds] of ranges) for (const picked of [[0, 1, 2], [0], [1, 2], []]) {
      const settings = {...more, skipSeconds, maxSeconds}, on = new Set(picked.map(place => lists[place].id));
      const server = await w.api('POST', `/api/sync/${id}/preview`, {settings, changes: lists.map(list => ({id: list.id, enabled: on.has(list.id)}))}), mine = tally(figures, server.settings, on);
      const {today, short, filing, ...count} = server.count;
      assert.deepEqual([mine.count, mine.excluded, mine.lists, mine.sent, mine.batches.slice(0, server.batches.length)], [count, server.excluded, server.lists.map(({total}) => total), server.lists.map(({done}) => done), server.batches.map(({total}) => total)], JSON.stringify(settings));
      checked++;
    }
  }
  assert.equal(checked, 140);
  // 預覽的標題：和第二階段真的會傳的影片相同，順序也相同；清單以外的影片不在裡面。
  const settings = {batches, rest: true, skipSeconds: 40, maxSeconds: 0, without: '抽獎', order: 'old'}, on = new Set([lists[0].id, lists[2].id]);
  const figures = await w.api('POST', `/api/sync/${id}/figures`, {settings}), titles = new Map((await w.api('GET', `/api/sync/${id}/titles`)).videos.map(([key, ...about]) => [key, about]));
  assert.deepEqual([...titles.keys()].sort((one, other) => one - other), [...figures.keys].sort((one, other) => one - other));
  const {picked} = tally(figures, settings, on), named = lineUp(figures, titles, 'old').filter(index => picked.includes(index)).map(index => titles.get(figures.keys[index])[0]);
  const wanted = {...settings, batches: cleanSettings({batches}).batches, on: [...on]};
  assert.deepEqual(named, (await w.rows(`SELECT v.title FROM downloadstarry_sync_videos v WHERE v.status IN ('waiting', 'working') AND json_extract(v.done, '$.youtube.id') IS NULL AND ${chosen(wanted)} ORDER BY ${batchOf(wanted)}, v.publishedAt, v.rowid`)).map(({title}) => title));
  assert.ok(named.length > 5);
  const keys = [...figures.keys].sort((one, other) => one - other);
  assert.deepEqual((await w.api('GET', `/api/sync/${id}/titles?after=${keys.at(-3)}`)).videos.map(([key]) => key).sort((one, other) => one - other), keys.slice(-2));
  // 點標題會到雲端硬碟；還沒存的、別人的都打不開。
  const watch = async (key, source = id) => { const response = await handle(new Request(`https://download.starry.phd/api/sync/${source}/watch?video=${key}`, {headers: {Cookie: `downloadstarry_session=${SESSION}`}}), w.env, {waitUntil() {}}); return [response.status, response.headers.get('Location')]; };
  await w.rows(`UPDATE downloadstarry_sync_videos SET done = CASE rowid WHEN ${keys[0]} THEN '{"gdrive":{"id":"D1","url":"https://drive.google.com/file/d/D1/view"}}' WHEN ${keys[1]} THEN '{"gdrive":{"url":"https://other.test/"}}' ELSE '{}' END RETURNING 1`);
  assert.deepEqual(await watch(keys[0]), [302, 'https://drive.google.com/file/d/D1/view']);
  for (const key of [keys[1], keys[2], 999999, 'x', '']) assert.deepEqual(await watch(key), [404, null]);
  assert.equal((await watch(keys[0], '99999999-2222-3333-4444-555555555555'))[0], 404);
  assert.equal((await w.api('POST', `/api/sync/${id}/figures`, {settings: {}})).videos.length, 48); // 圖文與略過的不算
});

test('long videos and unwanted titles are left out, counts follow, and trying settings changes nothing', async () => {
  for (const name of ['纽崔莱', '短片']) w.collection(name);
  w.add(1, ['纽崔莱'], {seconds: 30}); w.add(2, ['纽崔莱'], {seconds: 60, title: '抽奖活动'}); w.add(3, ['短片'], {seconds: 180}); w.add(4, [], {seconds: 700});
  const id = await add({skipSeconds: 0});
  const settings = {skipSeconds: 40, maxSeconds: 180, without: '直播、抽獎'}, before = await read();
  assert.deepEqual([before.count.total, before.count.seconds, before.lengths, before.lists.map(({total, all}) => [total, all])], [4, 970, [1, 1, 1, 1], [[2, 2], [1, 1], [1, 1]]]);
  let tried = await w.api('POST', `/api/sync/${id}/preview`, {settings});
  assert.deepEqual([tried.settings.without, tried.count.total, tried.excluded, tried.lists.map(({total, all}) => [total, all])], ['直播 抽獎', 0, {twins: 0, unsorted: 0, short: 1, long: 2, words: 1, tags: 0, lists: 0, batches: 0}, [[0, 2], [0, 1], [0, 1]]]);
  tried = await w.api('POST', `/api/sync/${id}/preview`, {settings: {batches: [{seconds: 100, most: 600}]}});
  assert.deepEqual([tried.count.total, tried.excluded.batches, tried.lists.map(({total}) => total)], [1, 3, [0, 1, 0]]);
  const without = await w.api('POST', `/api/sync/${id}/preview`, {changes: before.lists.map(list => ({id: list.id, enabled: false}))});
  assert.deepEqual([without.count.total, without.excluded.lists, without.lists.map(({enabled}) => enabled)], [0, 4, [false, false, false]]);
  assert.deepEqual([(await read()).settings, (await read()).lists], [before.settings, before.lists]);
  assert.match((await w.api('POST', `/api/sync/${id}`, {settings: {skipSeconds: 60, maxSeconds: 60}})).error, /最長要大於最短/);
  assert.equal((await w.api('POST', `/api/sync/${id}/preview`, {settings: {skipSeconds: 60, maxSeconds: 50}})).code, 400);
  await w.api('POST', `/api/sync/${id}`, {settings: {maxSeconds: 700, without: '抽獎'}});
  await start(id);
  await w.tick();
  assert.equal(w.uploads.youtube.length, 2); // 影片 1 與 3
  const find = async query => (await w.api('GET', `/api/sync/${id}/videos?${query}`));
  let found = await find('min=60&max=700&sort=longest');
  assert.deepEqual([found.videos.map(({duration}) => duration), found.counts.all, found.seconds], [[180, 60], 2, 240]);
  found = await find('sort=shortest&state=excluded');
  assert.deepEqual([found.videos.map(({duration}) => duration), found.seconds], [[60, 700], 760]);
  assert.equal((await find('sort=x')).code, 400);
});

test('another app can read every video and where it was uploaded, with an API key', async () => {
  w.collection('纽崔莱');
  w.add(1, ['纽崔莱'], {seconds: 90}); w.add(2, [], {seconds: 5}); w.add(3, ['纽崔莱'], {seconds: 200});
  const id = await add();
  await start(id);
  await w.tick();
  const {key} = await w.api('POST', '/api/keys', {name: '行動大學'});
  const call = async (path, headers = {Authorization: `Bearer ${key}`, Origin: 'https://other.example'}) => {
    const response = await handle(new Request(`https://download.starry.phd${path}`, {headers}), w.env, {waitUntil: () => {}});
    return {code: response.status, origin: response.headers.get('Access-Control-Allow-Origin'), ...await response.json()};
  };
  const all = await call(`/api/sync/${id}/videos`);
  assert.deepEqual([all.code, all.origin, all.page, all.more], [200, '*', 1, false]);
  assert.deepEqual(all.videos.map(({id: video, status, duration}) => [video, status, duration]), [[idOf(3), 'done', 200], [idOf(2), 'skipped', 5], [idOf(1), 'done', 90]]);
  assert.deepEqual(all.videos[0], {id: idOf(3), title: '《影片3》', publishedAt: '2026-08-04T07:00:01+08:00', duration: 200, size: null, better: null, state: 'synced', status: 'done', error: '',
    platforms: {gdrive: {state: 'waiting'}, youtube: {state: 'done', url: 'https://youtu.be/yt1', privacy: 'unlisted'}}, lists: [w.collections[0].id], links: [{platform: 'youtube', url: 'https://youtu.be/yt1'}], share: null});
  assert.deepEqual((await call(`/api/sync/${id}/videos?status=skipped`)).videos.map(({id: video}) => video), [idOf(2)]);
  assert.equal((await call(`/api/sync/${id}/videos?list=${w.collections[0].id}`)).videos.length, 2);
  assert.equal((await call(`/api/sync/${id}/videos?page=2`)).videos.length, 0);
  // 完整資料可以免費重讀，但絕不包含下載授權。
  const calls = w.calls.length, raw = await call(`/api/sync/${id}/videos?raw=1`);
  assert.deepEqual([raw.videos[0].raw.contact.nickname, raw.videos[0].raw.objectDesc.description, w.calls.length], ['安利', '《影片3》#健康', calls]);
  assert.doesNotMatch(JSON.stringify(raw), /token|decodeKey|nonce/i);
  assert.equal(all.videos[0].raw, undefined);
  assert.equal((await call(`/api/sync/${id}/videos?status=x`)).code, 400);
  assert.equal((await call(`/api/sync/${id}`)).name, '微信安利君');
  // 全部改成私人只有本人登入能做，金鑰不行。
  const hide = await handle(new Request(`https://download.starry.phd/api/sync/${id}/privacy`, {method: 'POST', headers: {Authorization: `Bearer ${key}`}, body: JSON.stringify({action: 'hide', confirm: '全部改成私人'})}), w.env, {waitUntil: () => {}});
  assert.deepEqual([hide.status, w.changes], [403, []]);
  assert.equal((await call(`/api/sync/${id}/videos`, {})).code, 401);
  assert.equal((await call('/api/sync/00000000-0000-0000-0000-000000000000/videos')).code, 404);
});

test('an account cannot be removed, only hidden: everything waits, nothing is lost, and it carries on later', async () => {
  w.connected.push('gdrive');
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add();
  await start(id);
  const tables = async () => Promise.all(['videos', 'links', 'raw', 'files'].map(async name => (await w.rows(`SELECT 1 FROM downloadstarry_sync_${name}`)).length));
  const before = await tables(), calls = w.calls.length;
  assert.equal((await w.api('DEL' + 'ETE', `/api/sync/${id}`)).code, 404);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {action: 'hide'})).settings.hidden, true);
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.drive.videos().length, w.calls.length, await tables()], [0, 0, calls, before]);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {settings: {perDay: 5}})).settings.hidden, true, '改別的設定時還是隱藏');
  assert.match((await w.api('POST', '/api/sync', {channelId: 'https://weixin.qq.com/sph/ADmz0tSGbz', pay: true})).error, /隱藏/);
  const paid = w.calls.length;
  assert.equal((await w.api('POST', `/api/sync/${id}`, {action: 'show'})).settings.hidden, false);
  await w.tick(); await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.drive.videos().length, w.calls.length], [3, 3, paid], '從停下來的地方接著做，不再付費');
});

test('nothing is uploaded while the playlists cannot be read', async () => {
  w.collection('健康说');
  w.add(1, ['健康说']);
  await start(await add());
  w.playlistsDown = true;
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.playlists.length], [0, 1]); // 否則會重複建立清單
  assert.match((await read()).problems.upload.reason, /稍後/);
});

test('input is checked', async () => {
  assert.equal((await w.api('POST', '/api/sync', {channelId: '安利', pay: true})).code, 400);
  assert.equal((await w.api('POST', '/api/sync', {channelId: 'sphNotThere123', pay: true})).code, 404);
  const id = await add();
  assert.equal((await w.api('POST', '/api/sync', {channelId: 'sph1cdO3ajXT03x', pay: true})).code, 409);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {settings: {targets: ['x']}})).code, 400);
  const {settings} = await w.api('POST', `/api/sync/${id}`, {settings: {perDay: 500, checkHours: 9999, prefix: '自訂的開頭', privacy: 'all', hours: 3}, pay: true});
  assert.deepEqual([settings.perDay, settings.checkHours, settings.hours, settings.prefix, settings.privacy], [80, 720, undefined, '微信安利君-', 'unlisted']); // 前綴詞不能自訂，一定是「帳號名稱-」
  const renamed = await w.api('POST', `/api/sync/${id}`, {name: '  微信<b> 安利君 '});
  assert.deepEqual([renamed.name, renamed.settings.prefix], ['微信 b 安利君', '微信 b 安利君-']);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {action: 'toString'})).code, 400);
  assert.equal((await w.api('POST', '/api/sync/00000000-0000-0000-0000-000000000000', {action: 'start'})).code, 404);
  assert.deepEqual(await w.api('GET', '/api/sync/key'), {code: 200, connected: true, balance: 4.5});
  w.key = '';
  assert.match((await w.api('POST', '/api/sync', {channelId: 'sphAnother12345', pay: true})).error, /先貼上/);
});

test('several accounts share the time, and never share a name', async () => {
  const {tikhub} = w;
  w.tikhub = (path, body) => {
    const name = path.split('/').at(-1), other = /\/OTHER(\d)$/.exec(body.share_url || '');
    if (other) return new Response(`{"code":200,"params":{},"data":{"id":"1","username":"v2_other${other[1]}@finder","nickname":"纽崔莱","title":"x"}}`);
    return tikhub(path, body);
  };
  for (let number = 1; number <= 3; number++) w.add(number);
  await add();
  const join = more => w.api('POST', '/api/sync', {pay: true, ...more});
  const calls = w.calls.length;
  assert.match((await join({channelId: 'https://weixin.qq.com/sph/OTHER1', name: '微信安利君'})).error, /已經有帳號叫「微信安利君」/);
  assert.equal(w.calls.length, calls, '付費之前就擋下');
  const names = [];
  for (const [number, more] of [[1, {}], [2, {name: '', prefix: '自訂的開頭'}]]) names.push(await join({channelId: `https://weixin.qq.com/sph/OTHER${number}`, ...more}));
  assert.deepEqual(names.map(({name, settings}) => [name, settings.prefix]), [['微信紐崔萊', '微信紐崔萊-'], ['微信紐崔萊 2', '微信紐崔萊 2-']]);
  const [first, second] = (await w.api('GET', '/api/sync')).sources;
  for (const body of [{name: second.name}, {settings: {driveFolder: second.name}}]) assert.match((await w.api('POST', `/api/sync/${first.id}`, body)).error, /已經有別的帳號在用/);
  assert.equal((await w.api('POST', `/api/sync/${first.id}`, {name: ' '})).code, 400);
  await w.tick();
  const {sources} = await w.api('GET', '/api/sync');
  assert.deepEqual(sources.map(({indexed, count}) => [indexed, count.total]), [[true, 3], [true, 3], [true, 3]]);
});

test('the full cover is used, and every other one is kept when there is none', () => {
  const covers = media => new URLSearchParams(page(media).link.split('#')[1]).getAll('cover');
  const page = media => toVideo({id: '1', objectDesc: {description: 'x', media: [{url: 'http://finder.video.qq.com/a?b=1', urlToken: '&token=T', ...media}]}});
  const all = {coverUrl: 'http://wxapp.tc.qq.com/c?i=1', coverUrlToken: '&token=C', fullThumbUrl: 'http://wxapp.tc.qq.com/f?i=1', fullThumbUrlToken: '&token=F', thumbUrl: 'http://wxapp.tc.qq.com/t?i=1', thumbUrlToken: '&token=S'};
  assert.deepEqual(covers({...all, fullCoverUrl: 'http://wxapp.tc.qq.com/u?i=1', fullCoverUrlToken: '&token=U'}), ['https://wxapp.tc.qq.com/u?i=1&token=U']);
  assert.deepEqual(covers({...all, coverUrl: ''}), ['https://wxapp.tc.qq.com/f?i=1&token=F', 'https://wxapp.tc.qq.com/t?i=1&token=S']);
  assert.equal(covers(all).length, 3);
  assert.deepEqual(covers({}), []);
});

test('helpers', () => {
  for (const name of [prefix => listTitle({prefix}, {name: '紐崔萊'}), prefix => autoTitle(prefix, '紐崔萊')]) assert.deepEqual(['微信安利君', '微信安利君-', ''].map(name), ['微信安利君 紐崔萊', '微信安利君-紐崔萊', '紐崔萊']); // 網頁預覽的名稱要和伺服器取的一樣
  assert.equal(parse('{"id":14690000000000000001,"small":5,"s":"1"}').id, '14690000000000000001');
  assert.equal(parse('{"small":5}').small, 5);
  assert.equal(plain('微信安利君｜紐崔萊 #1'), plain('微信安利君 紐崔萊1'));
  assert.equal(publishedIn('a\n原發布時間：2026-08-13 07:00:01\n'), Date.parse('2026-08-12T23:00:01Z') / 1000);
  assert.equal(new Date(nextQuotaReset(Date.parse('2026-12-23T06:00:00Z'))).toISOString(), '2026-12-23T08:05:00.000Z');
  assert.equal(new Date(nextQuotaReset(Date.parse('2026-07-01T08:00:00Z'))).toISOString(), '2026-07-02T07:05:00.000Z');
});

const videosOf = async (id, query = '') => w.api('GET', `/api/sync/${id}/videos${query}`);

test('every video shows at a glance whether it is synced, and can be searched in either script', async () => {
  w.collection('健康说');
  w.add(1, ['健康说'], {title: '纽崔莱 农场'}); w.add(2, ['健康说'], {title: '雅芝 护肤'}); w.add(3, [], {title: '农场第三天'}); w.add(4, [], {title: '短的', seconds: 9}); w.add(5, [], {title: '还没传'});
  w.channel = [{id: 'mine3', title: 'x', description: `原發布時間：${stamp(at(3))}`}];
  w.connected = ['youtube', 'gjw'];
  const id = await add({targets: ['youtube', 'gjw'], order: 'old', perDay: 2});
  let all = await videosOf(id);
  assert.deepEqual(all.counts, {all: 5, synced: 0, partial: 0, waiting: 4, working: 0, failed: 0, unsorted: 0, excluded: 1});
  const states = data => Object.fromEntries(data.videos.map(video => [video.title.replace(/[《》]|#健康/g, ''), video.state]));
  assert.deepEqual(states(all), {还没传: 'waiting', 短的: 'excluded', 农场第三天: 'waiting', '雅芝 护肤': 'waiting', '纽崔莱 农场': 'waiting'});
  assert.deepEqual(all.videos[2].platforms, {gdrive: {state: 'waiting'}, youtube: {state: 'waiting'}, gjw: {state: 'waiting'}});
  assert.deepEqual(all.videos[1].platforms, {gdrive: {state: 'waiting'}}); // 不上傳的影片只存到雲端硬碟

  w.refuse.gjw = {error: '不接受這支影片'};
  await start(id);
  await w.tick();
  all = await videosOf(id);
  const first = all.videos.find(video => /纽崔莱/.test(video.title));
  assert.deepEqual([first.state, first.platforms.youtube.state, first.platforms.youtube.privacy, first.platforms.gjw.state], ['partial', 'done', 'unlisted', 'failed']);
  assert.match(first.platforms.gjw.error, /不接受/);
  assert.deepEqual([all.videos[2].platforms.youtube, all.videos[2].state], [{state: 'done', url: 'https://youtu.be/mine3'}, 'partial']); // 自己傳過的認得出來

  // 繁體、簡體、多個字詞、大小寫都找得到；數字跟著搜尋結果。
  for (const words of ['紐崔萊', '纽崔莱', '農場 紐崔萊', '  農場，纽崔莱！ ']) assert.deepEqual((await videosOf(id, `?q=${encodeURIComponent(words)}`)).videos.map(video => video.id), [idOf(1)], words);
  const farm = await videosOf(id, `?q=${encodeURIComponent('農場')}&state=partial`);
  assert.deepEqual([farm.counts.all, farm.counts.partial, farm.videos.length], [2, 2, 2]);
  assert.equal((await videosOf(id, `?q=${encodeURIComponent('沒有這個')}`)).counts.all, 0);
  assert.equal((await videosOf(id, `?q=${encodeURIComponent("' OR 1=1 --")}`)).counts.all, 0);
  assert.equal((await videosOf(id, `?q=${encodeURIComponent('農場')}&list=${w.collections[0].id}`)).counts.all, 1);
  assert.equal((await videosOf(id, '?state=excluded')).videos[0].status, 'skipped');
  assert.equal((await videosOf(id, '?state=x')).code, 400);
});

const CONFIRM = '全部改成私人';
const privacy = (id, body) => w.api('POST', `/api/sync/${id}/privacy`, body);

test('everything can be made private and restored, only after a confirmation', async () => {
  w.connected = ['youtube', 'gjw', 'odysee', 'gdrive'];
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({targets: ['youtube', 'gjw', 'odysee', 'gdrive'], odyseeChannel: 'wechat'});
  assert.equal((await privacy(id, {action: 'hide', confirm: CONFIRM})).code, 400); // 還沒有上傳過
  await start(id);
  await w.tick();
  w.privacy.yt1 = 'public'; // 使用者自己在 YouTube 改過
  for (const body of [{action: 'hide'}, {action: 'hide', confirm: 'yes'}, {action: 'x', confirm: CONFIRM}, {action: 'restore'}]) assert.equal((await privacy(id, body)).code, 400);
  assert.equal(w.changes.length, 0);

  let source = await privacy(id, {action: 'hide', confirm: CONFIRM});
  assert.deepEqual([source.settings.publish, source.settings.privacy], [false, 'private']);
  source = await read();
  assert.deepEqual([source.privacy.kind, source.privacy.active, source.privacy.refused, source.privacy.restorable, source.privacy.videos], ['hide', false, 0, 9, 3]);
  assert.deepEqual(w.privacy, {yt1: 'private', yt2: 'private', yt3: 'private'});
  assert.deepEqual(w.changes.filter(([name]) => name === 'gjw').map(([, , to, title]) => [to, title]).sort(), [1, 2, 3].map(number => ['private', `《影片${number}》`]));
  assert.ok(w.uploads.odysee.every(({tags}) => tags.includes('c:private') && !tags.includes('c:unlisted')));
  assert.ok((await videosOf(id)).videos.every(({platforms}) => Object.values(platforms).every(item => item.privacy === 'private')));

  source = await privacy(id, {action: 'restore'});
  assert.deepEqual([source.settings.privacy, (await read()).privacy.restorable], ['unlisted', 0]);
  assert.deepEqual(w.privacy, {yt1: 'unlisted', yt2: 'unlisted', yt3: 'unlisted', ...{yt1: 'public'}}); // 原本公開的回到公開
  assert.ok(w.uploads.odysee.every(({tags}) => !tags.includes('c:private') && tags.includes('c:unlisted')));
  // 改瀏覽權限以後，留言和按讚還是關著，標籤也沒有重複。
  assert.ok(w.uploads.odysee.every(({tags}) => ['c:disable-comments', 'c:disable-reactions-video'].every(tag => tags.filter(item => item === tag).length === 1)));
  assert.equal((await start(id)).settings.publish, true);
});

test('making everything private goes on by itself after the daily quota, and blocks the sync meanwhile', async () => {
  for (let number = 1; number <= 5; number++) w.add(number);
  const id = await add();
  await start(id);
  await w.tick();
  Object.assign(w, {quota: 2, gone: ['yt1']});
  w.refuse.privacy = {status: 403, error: '{"reason":"quotaExceeded"}'};
  let {privacy: state} = await privacy(id, {action: 'hide', confirm: CONFIRM}).then(read);
  assert.deepEqual([state.active, state.left.youtube, state.pauses[0].platform], [true, 3, 'youtube']);
  assert.ok(state.pauses[0].until <= nextQuotaReset() + 1000);
  assert.equal((await w.api('POST', `/api/sync/${id}`, {action: 'start'})).code, 409);
  const count = w.changes.length;
  await w.tick();
  assert.equal(w.changes.length, count); // 額度還沒恢復，不一直試

  delete w.refuse.privacy;
  await w.rows("UPDATE downloadstarry_sync_changes SET state = json_remove(state, '$.pauses') RETURNING 1");
  await w.tick();
  ({privacy: state} = await read());
  assert.deepEqual([state.active, state.refused, state.restorable], [false, 1, 4]); // 找不到的那支只提醒
  assert.equal(new Set(w.changes.map(([, video]) => video)).size, 4);

  // 改到一半停止：已經改好的留著，之後還能恢復。
  Object.assign(w, {quota: 1}); w.refuse.privacy = {status: 500, error: 'x'};
  await privacy(id, {action: 'restore'});
  assert.equal((await privacy(id, {action: 'stop'})).privacy.active, false);
  delete w.refuse.privacy;
  await privacy(id, {action: 'restore'});
  assert.equal((await read()).privacy.restorable, 0);
});

test('videos stay reachable on the channel they were sent to', async () => {
  w.channels.push({id: 'UC0123456789abcdefghijkl', name: '微信專用'});
  w.add(1);
  const id = await add({youtubeChannel: 'UC0123456789abcdefghijkl'});
  await start(id);
  await w.tick();
  await w.api('POST', `/api/sync/${id}`, {settings: {youtubeChannel: ''}});
  await privacy(id, {action: 'hide', confirm: CONFIRM});
  assert.deepEqual(w.changes, [['UC0123456789abcdefghijkl', 'yt1', 'private']]);
});

test('disconnecting the main channel moves the sync to the remaining one', async () => {
  const other = 'UC0123456789abcdefghijkl';
  const [first] = [w.add(1), w.add(2)];
  w.channel = [{id: 'old1', title: 'x', description: `原發布時間：${stamp(first.time)}`}];
  const id = await add();
  await start(id);
  await w.tick(); // 主要頻道已經有第 1 支，只傳第 2 支
  assert.deepEqual(w.uploads.youtube.map(({title}) => title), ['《影片2》']);
  const remove = channel => w.api('DELETE', '/api/youtube/channels', {id: channel});
  assert.equal((await remove('')).code, 400); // 只有一個頻道
  w.channels.push({id: other, name: '微信專用'});
  const left = await remove('');
  assert.deepEqual([left.channels.map(channel => channel.id), left.default, (await read()).settings.youtubeChannel], [[other], other, other]);
  const channels = await w.rows("SELECT json_extract(done, '$.youtube.channel') AS channel FROM downloadstarry_sync_videos ORDER BY videoId");
  assert.deepEqual(channels.map(({channel}) => channel), ['UCmain', 'UCmain']);
  await w.tick(); await w.tick();
  // 使用者自己傳過的，新頻道沒有，所以補傳；同步傳過的不重傳。
  assert.deepEqual(w.uploads.youtube.map(({title, channel}) => [title, channel]), [['《影片2》', ''], ['《影片1》', other]]);
});

test('a video is only marked as synced when every chosen platform has it', async () => {
  w.add(1);
  const id = await add({targets: ['youtube', 'gjw']}); // 乾淨世界還沒連接
  await start(id);
  await w.tick();
  const look = async () => { const {counts, videos: [video]} = await videosOf(id); return [video.state, video.status, video.platforms.youtube.state, video.platforms.gjw.state, counts.partial, counts.synced]; };
  assert.deepEqual(await look(), ['partial', 'done', 'done', 'waiting', 1, 0]);
  // 連接以後自動補傳，YouTube 不重傳。
  w.connected.push('gjw');
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.connectedAt') RETURNING 1");
  await w.tick();
  assert.deepEqual([await look(), w.uploads.youtube.length, w.uploads.gjw.length], [['synced', 'done', 'done', 'done', 0, 1], 1, 1]);
});

test('one video a day is enough for a trial, and the limit can be lifted', async () => {
  for (let number = 1; number <= 5; number++) w.add(number);
  const id = await add({perDay: 1});
  await start(id);
  await w.tick(); await w.tick();
  assert.equal(w.uploads.youtube.length, 1);
  const change = async perDay => (await w.api('POST', `/api/sync/${id}`, {settings: {perDay}})).settings.perDay;
  assert.deepEqual([await change(-3), await change(''), await change('x'), await change(0), await change(undefined)], [1, 1, 1, 0, 0]);
  await w.tick();
  assert.equal(w.uploads.youtube.length, 5);
});

/** 回應不等背景做完，所以再讀一次。 */
const renew = async (id, body) => {
  const answer = await w.api('POST', `/api/sync/${id}/rewrite`, body);
  return answer.code === 200 ? w.api('GET', `/api/sync/${id}/rewrite`) : answer;
};
const renewed = name => w.renewed.filter(([platform]) => platform === name).map(([, video]) => video);

test('uploaded videos get the newest field settings without being uploaded or paid for again', async () => {
  Object.assign(w, {connected: ['youtube', 'gjw', 'odysee', 'gdrive']});
  for (let number = 1; number <= 3; number++) w.add(number, [], {tags: ['健康']});
  const id = await add({targets: ['youtube', 'gjw', 'odysee'], odyseeChannel: 'wechat'});
  assert.equal((await renew(id, {videos: [idOf(1)]})).code, 400); // 還沒有上傳過
  await w.api('POST', `/api/sync/${id}`, {settings: {extras: {ending: '歡迎訂閱', tags: ['安利']}}});
  await start(id);
  await w.tick();
  await w.api('POST', `/api/sync/${id}`, {action: 'pause'}); // 第二階段關著也能更新
  const states = async () => (await w.api('GET', `/api/sync/${id}/rewrite`)).videos.map(({platforms}) => Object.values(platforms).map(({state}) => state).join());
  assert.deepEqual(await states(), Array(3).fill('fresh,fresh,fresh'));
  assert.equal((await read()).rewrite, null);

  const {fields} = (await read()).settings, calls = w.calls.length, sent = ['youtube', 'gjw', 'odysee'].map(name => w.uploads[name].length);
  await w.api('POST', `/api/sync/${id}`, {settings: {fields: {...fields, youtube: ['title', 'caption', 'cover', 'published']}}});
  assert.deepEqual(await states(), Array(3).fill('old,fresh,fresh'));
  for (const body of [{}, {videos: []}, {videos: ['x']}, {videos: [idOf(1)], platforms: ['facebook']}, {videos: [idOf(1)], platforms: []}, {action: 'x'}]) assert.equal((await renew(id, body)).code, 400);
  assert.equal(w.renewed.length, 0);

  await w.busy(); // 別的執行正在處理：先看得到排隊中
  let page = await renew(id, {videos: [idOf(1), idOf(3)]});
  assert.deepEqual([page.progress.total, page.progress.left, page.videos.map(({platforms}) => platforms.youtube.state)], [6, 6, ['waiting', 'old', 'waiting']]);
  await w.open();
  await w.tick();
  page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.deepEqual([page.progress.done, page.progress.left, page.progress.failed], [6, 0, 0]);
  assert.deepEqual(await states(), ['fresh,fresh,fresh', 'old,fresh,fresh', 'fresh,fresh,fresh']);
  const [first] = renewed('youtube');
  assert.deepEqual([first.id, first.title, first.tags, first.channel, first.cover.mimeType], ['yt1', '《影片3》', ['日常', '安利'], '', 'image/jpeg']);
  assert.match(first.description, /歡迎訂閱/);
  assert.equal(publishedIn(first.description), at(3)); // 還認得出是哪一支，之後不會重複上傳
  assert.doesNotMatch(first.description, /畫質：/);
  assert.deepEqual(renewed('gjw').map(({id: video, privacy: who, record}) => [video, who, Boolean(record.poster_url)]), [['gj1', 'unlisted', true], ['gj3', 'unlisted', true]]);
  const odysee = renewed('odysee')[0];
  assert.deepEqual([odysee.claim_id, odysee.release_time, odysee.thumbnail_url, odysee.clear_tags], ['od1', at(3), 'https://thumbs.odycdn.com/x.jpg', true]);
  assert.deepEqual(odysee.tags.filter(tag => tag.startsWith('c:')).sort(), ['c:disable-comments', 'c:disable-reactions-video', 'c:unlisted']);
  // 沒有重新上傳、沒有付費查詢，連結與狀態都沒變。
  assert.deepEqual([w.calls.length, ['youtube', 'gjw', 'odysee'].map(name => w.uploads[name].length)], [calls, sent]);
  assert.deepEqual((await videosOf(id)).counts.synced, 3);
  assert.equal((await read()).rewrite.done, 6);

  // 只改一個平台、不換封面；新的一次從頭算。
  w.renewed = [];
  page = await renew(id, {videos: [idOf(2)], platforms: ['youtube'], cover: false});
  assert.deepEqual([page.progress.total, w.renewed.map(([name, {id: video, cover}]) => [name, video, cover])], [1, [['youtube', 'yt2', null]]]);
  assert.deepEqual(await states(), Array(3).fill('fresh,fresh,fresh'));
});

test('the owner fixes the YouTube fields WeChat has no data for once, and every uploaded video gets them in one go', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat', perDay: 2});
  await start(id);
  await w.tick();
  await w.api('POST', `/api/sync/${id}`, {action: 'pause'});
  const all = {videos: 'all', platforms: ['youtube'], info: false, fixed: true};
  const states = async () => (await w.api('GET', `/api/sync/${id}/rewrite`)).videos.map(({platforms: {youtube, odysee}}) => [youtube.state, Boolean(youtube.unfixed), odysee.state].join());
  assert.deepEqual(w.uploads.youtube.map(({fixed}) => fixed), [undefined, undefined]);
  assert.equal((await renew(id, all)).code, 400); // 還沒有指定

  let {settings} = await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {audio: 'zh-CN', category: 27, paid: 'maybe', other: 'x'}}});
  assert.deepEqual(settings.fixed, {audio: 'zh-CN', language: '', category: '27', paid: '', license: '', embed: '', odyseeLanguage: '', odyseeLicense: '', odyseeDownload: '', odyseeTips: ''}); // 不認得的不收
  ({settings} = await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {paid: 'no'}}}));
  assert.deepEqual([settings.fixed.audio, settings.fixed.paid], ['zh-CN', 'no']); // 只送要改的
  assert.deepEqual(await states(), Array(2).fill('old,true,fresh'));

  // 只填固定欄位：不讀雲端硬碟，標題、說明、封面都不送，Odysee 沒有指定就不排。
  const {handle: open} = w.drive;
  w.drive.handle = (url, init) => /alt=media/.test(url) ? new Response('busy', {status: 503}) : open(url, init);
  assert.equal((await renew(id, {...all, platforms: ['odysee']})).code, 400);
  let page = await renew(id, {...all, platforms: ['youtube', 'odysee']});
  w.drive.handle = open;
  assert.deepEqual([page.progress.total, page.progress.done], [2, 2]);
  assert.deepEqual(w.renewed.map(([name, {id: video, title, cover, fixed}]) => [name, video, title, cover, fixed]).sort(), ['yt1', 'yt2'].map(video => ['youtube', video, undefined, null, settings.fixed]));
  assert.deepEqual(await states(), Array(2).fill('fresh,false,fresh'));
  assert.equal(page.videos[0].platforms.youtube.note, '固定欄位填好了');

  // 之後上傳的自動填，不會再顯示可更新；取消指定也不必再更新。
  await start(id);
  await w.rows("UPDATE downloadstarry_sync_sources SET settings = json_set(settings, '$.perDay', 0) RETURNING 1");
  await w.tick();
  assert.deepEqual(w.uploads.youtube.at(-1).fixed, settings.fixed);
  assert.deepEqual(await states(), Array(3).fill('fresh,false,fresh'));
  await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {audio: '', category: '', paid: ''}}});
  assert.deepEqual(await states(), Array(3).fill('fresh,false,fresh'));

  // 授權會連 AI 聲明一起送，所以要先知道影片有沒有；更新標題等資訊時，固定欄位也一起填，除非說不要。
  await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {license: 'creativeCommon'}}});
  w.renewed = [];
  await renew(id, {...all, videos: [idOf(1)]});
  await renew(id, {videos: [idOf(1)], platforms: ['youtube'], fixed: false});
  assert.deepEqual((await states()).at(-1), 'fresh,false,fresh');
  await renew(id, {videos: [idOf(2)], platforms: ['youtube']});
  assert.deepEqual(renewed('youtube').map(({title, containsSyntheticMedia, fixed}) => [Boolean(title), Boolean(containsSyntheticMedia), fixed?.license]), [[false, false, 'creativeCommon'], [true, false, undefined], [true, false, 'creativeCommon']]);

  // 還在排隊時又選了別的：兩次選的都做。
  await w.busy();
  w.renewed = [];
  await renew(id, {...all, videos: [idOf(3)]});
  await renew(id, {videos: [idOf(3)], platforms: ['youtube'], info: false, lists: true});
  await renew(id, {...all, videos: [idOf(2)]});
  await renew(id, {videos: [idOf(2)], platforms: ['youtube'], cover: false, fixed: false});
  await w.open();
  await w.tick();
  assert.deepEqual(renewed('youtube').map(({title, fixed}) => [Boolean(title), fixed?.license]).sort(), [[false, 'creativeCommon'], [true, 'creativeCommon']]);
  page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.match(page.videos[0].platforms.youtube.note, /播放清單|放進/);
});

test('Odysee has its own fixed fields: language, license, and the download and tip switches, without touching anything else', async () => {
  Object.assign(w, {connected: ['youtube', 'gjw', 'odysee', 'gdrive']});
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat', perDay: 2});
  await start(id);
  await w.tick();
  await w.api('POST', `/api/sync/${id}`, {action: 'pause'});
  const all = {videos: 'all', platforms: ['youtube', 'odysee'], info: false, fixed: true}, one = () => w.uploads.odysee[1], before = structuredClone(one());
  const states = async () => (await w.api('GET', `/api/sync/${id}/rewrite`)).videos.map(({platforms: {youtube, odysee}}) => [youtube.state, odysee.state, Boolean(odysee.unfixed)].join());
  assert.deepEqual([before.languages, before.license], [['zh-Hant'], undefined]);
  const {fixed: known} = await w.api('GET', '/api/sync/fields');
  assert.deepEqual(known.filter(({platform}) => platform === 'odysee').map(({name}) => name), ['語言', '授權', '下載按鈕', '小費和助推']);

  // 指定了 Odysee 的，只有 Odysee 要改；讀不到雲端硬碟也沒關係，標題、說明、發布日期、封面都不送。
  await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {odyseeLanguage: 'zh-Hans', odyseeLicense: 'by-nc', odyseeDownload: 'hide', odyseeTips: 'off'}}});
  assert.deepEqual(await states(), Array(2).fill('fresh,old,true'));
  const {handle: open} = w.drive;
  w.drive.handle = (url, init) => /alt=media/.test(url) ? new Response('busy', {status: 503}) : open(url, init);
  let page = await renew(id, all);
  w.drive.handle = open;
  assert.deepEqual([page.progress.total, page.progress.done], [2, 2]);
  const [params] = renewed('odysee'), deed = {license: 'Creative Commons Attribution-NonCommercial 4.0 International', license_url: 'https://creativecommons.org/licenses/by-nc/4.0/legalcode'};
  assert.deepEqual(Object.keys(params).sort(), ['blocking', 'claim_id', 'clear_languages', 'clear_tags', 'languages', 'license', 'license_url', 'tags']);
  assert.deepEqual([params.languages, params.clear_languages, params.license, params.license_url], [['zh-Hans'], true, deed.license, deed.license_url]);
  assert.deepEqual(one().tags, [...before.tags, 'c:disable-download', 'disable-support']); // 原本的標籤、不公開、關閉留言與按讚都還在
  assert.deepEqual(await states(), Array(2).fill('fresh,fresh,false'));

  // 之後更新標題等資訊，開關留著；之後上傳的一開始就填好。
  await w.api('POST', `/api/sync/${id}`, {settings: {extras: {tags: ['新標籤']}}});
  await renew(id, {videos: [idOf(2)], platforms: ['odysee'], fixed: false});
  assert.ok(['新標籤', 'c:unlisted', 'c:disable-comments', 'c:disable-reactions-video', 'c:disable-download', 'disable-support'].every(tag => one().tags.includes(tag)));
  await start(id);
  await w.rows("UPDATE downloadstarry_sync_sources SET settings = json_set(settings, '$.perDay', 0) RETURNING 1");
  await w.tick();
  const {tags, languages, license, license_url} = w.uploads.odysee.at(-1);
  assert.deepEqual([languages, license, license_url, tags.slice(-3)], [['zh-Hans'], deed.license, deed.license_url, ['c:unlisted', 'c:disable-download', 'disable-support']]);
  assert.equal((await states()).at(-1), 'fresh,fresh,false');

  // 改回來：開關的標籤拿掉，授權的網址清掉。內容已經一樣的不再送，不浪費手續費。
  await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {odyseeLanguage: '', odyseeLicense: 'none', odyseeDownload: 'show', odyseeTips: 'on'}}});
  w.renewed = [];
  await renew(id, all);
  assert.deepEqual([renewed('odysee').length, one().license, one().license_url, one().languages, one().tags.some(tag => /download|support/.test(tag))], [3, 'None', '', ['zh-Hans'], false]);
  w.renewed = [];
  page = await renew(id, all);
  assert.deepEqual([page.progress.done, renewed('odysee').length], [3, 0]);

  // 和播放清單一起選時，沒有指定的平台只放清單。LBC 不夠就先停，不算失敗。
  await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {odyseeLicense: 'copyright'}}});
  w.refuse.odysee = 'Not enough funds to cover this transaction.';
  page = await renew(id, {...all, lists: true});
  assert.deepEqual([page.progress.platforms.youtube.done, page.progress.platforms.odysee.failed, page.progress.left > 0], [3, 0, true]);
  assert.match(page.progress.pauses[0].reason, /LBC 餘額不足/);
});

test('the owner does not wait for the next cron run: rewriting starts at once and goes on until it is done', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add();
  await start(id);
  await w.tick();
  const all = [1, 2, 3].map(idOf), paid = w.calls.length, go = () => w.api('POST', `/api/sync/${id}/rewrite`, {action: 'go'});
  assert.equal((await go()).progress, null); // 沒有要改的
  // 排程正在處理這個帳號：等它放手就接著做，一次做完。
  await w.busy(3000);
  const waiting = w.api('POST', `/api/sync/${id}/rewrite`, {videos: all});
  setTimeout(() => w.open(), 60);
  await waiting;
  const {progress, videos} = await go();
  assert.deepEqual([progress.done, progress.left, videos, renewed('youtube').length], [3, 0, undefined, 3]); // 只回傳進度，每一支只改一次
  // 不讀清單，所以不付費；停止以後再叫它做也不會做。
  await w.rows("UPDATE downloadstarry_sync_sources SET nextAt = 0 RETURNING 1");
  await w.busy();
  await w.api('POST', `/api/sync/${id}/rewrite`, {videos: all});
  await w.api('POST', `/api/sync/${id}/rewrite`, {action: 'stop'});
  await w.open();
  await go();
  assert.deepEqual([renewed('youtube').length, w.calls.length], [3, paid]);
  // 欄位對應改過才算 dated；只差固定欄位時不算，網頁就只先勾那一項。
  const state = async () => (await w.api('GET', `/api/sync/${id}/rewrite`)).videos[0].platforms.youtube;
  await w.api('POST', `/api/sync/${id}`, {settings: {fixed: {audio: 'zh-CN'}}});
  assert.deepEqual([(await state()).dated, (await state()).unfixed], [undefined, true]);
  await w.api('POST', `/api/sync/${id}`, {settings: {extras: {ending: '再見'}}});
  assert.equal((await state()).dated, true);
});

test('rewriting waits for the YouTube quota, goes on with the other platforms, and can be stopped or retried', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  for (let number = 1; number <= 4; number++) w.add(number);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat'}), all = [1, 2, 3, 4].map(idOf);
  await start(id);
  await w.tick();
  Object.assign(w, {quota: 1, gone: ['yt4']});
  w.refuse.rewrite = {status: 403, error: '{"reason":"quotaExceeded"}'};
  let {progress} = await renew(id, {videos: all});
  assert.deepEqual([progress.platforms.youtube.done, progress.platforms.odysee.done, progress.left, progress.pauses[0].platform], [1, 4, 3, 'youtube']);
  assert.ok(progress.pauses[0].until <= nextQuotaReset() + 1000);
  const tries = w.quota;
  await w.tick();
  assert.equal(w.quota, tries); // 額度還沒恢復，不一直試

  delete w.refuse.rewrite;
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.pauses') RETURNING 1");
  await w.tick();
  let page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.deepEqual([page.progress.left, page.progress.failed, page.videos.find(({id: video}) => video === idOf(1)).platforms.youtube.error], [0, 1, '找不到']);
  assert.equal(renewed('youtube').length, 3);
  w.gone = [];
  ({progress} = await renew(id, {action: 'retry'}));
  assert.deepEqual([progress.failed, progress.done], [0, 8]);

  // 一時連不上：隔一陣子再試，最多三次就放棄，不會一直重試。
  w.refuse.odysee = 'timeout';
  await renew(id, {videos: [idOf(2)]});
  const again = () => w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.rests') RETURNING 1");
  assert.equal((await read()).rewrite.pauses[0].platform, 'odysee');
  for (let round = 0; round < 4; round++) { await again(); await w.tick(); }
  page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.match(page.videos.find(({id: video}) => video === idOf(2)).platforms.odysee.error, /試了 3 次/);
  assert.equal(page.progress.left, 0);

  // 停止：還沒改的不改了，改好的留著。
  await renew(id, {videos: all, platforms: ['odysee']});
  assert.equal((await renew(id, {action: 'stop'})).progress?.left ?? 0, 0);
});

test('what is on the platforms is never replaced with incomplete data', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  w.add(1);
  const id = await add();
  await start(id);
  await w.tick();
  const {handle: open} = w.drive;
  w.drive.handle = (url, init) => /alt=media/.test(url) ? new Response('busy', {status: 503}) : open(url, init);
  let page = await renew(id, {videos: [idOf(1)]});
  assert.deepEqual([w.renewed.length, page.progress.left, page.progress.pauses[0].reason], [0, 1, '暫時讀不到雲端硬碟裡的資料，會自動再試']);
  w.drive.handle = open;
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.rests') RETURNING 1");
  await w.tick();
  page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.deepEqual([w.renewed.length, page.progress.done], [1, 1]);
});

test('videos go back into the right playlists after the owner deletes the wrong ones on YouTube', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive'], strict: true, playlists: []});
  w.collection('健康说'); w.collection('日常');
  w.add(1, ['健康说']); w.add(2, ['日常']); w.add(3, ['健康说']);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat'});
  await start(id);
  await w.tick();
  const inside = title => w.items.filter(({playlistId}) => playlistId === w.playlists.find(item => item.title === title)?.id).map(({videoId}) => videoId).sort(), names = () => w.playlists.map(({title}) => title).sort();
  const daily = inside('微信安利君-日常'), before = w.items.length;
  assert.deepEqual([names(), inside('微信安利君-健康說')], [['微信安利君-健康說', '微信安利君-日常'], ['yt1', 'yt3']]);

  // 刪掉一個以後，自己不會重建；選了「播放清單」才放回去，而且名稱用現在的帳號名稱。
  w.playlists = w.playlists.filter(({title}) => title !== '微信安利君-健康說');
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.made') RETURNING 1");
  await w.api('POST', `/api/sync/${id}`, {name: '安利新名'});
  await w.api('POST', `/api/sync/${id}`, {action: 'pause'});
  await w.tick();
  assert.equal(w.items.length, before);
  assert.equal((await renew(id, {videos: [idOf(1)], info: false})).code, 400);
  let page = await renew(id, {videos: [idOf(1), idOf(2), idOf(3)], platforms: ['youtube'], info: false, lists: true});
  assert.deepEqual([page.progress.done, page.progress.failed, w.renewed.length], [3, 0, 0]); // 標題與封面都不動
  assert.deepEqual([names(), inside('安利新名-健康說'), inside('微信安利君-日常')], [['安利新名-健康說', '微信安利君-日常'], ['yt1', 'yt3'], daily]);
  assert.deepEqual(page.videos.map(({platforms}) => platforms.youtube.note), ['已放進「安利新名-健康說」', '已放進「微信安利君-日常」', '已放進「安利新名-健康說」']);
  const {lists} = await read();
  assert.deepEqual(lists.map(({title, playlistId}) => [title, w.playlists.find(item => item.id === playlistId)?.title]), [['安利新名-健康說', '安利新名-健康說'], ['微信安利君-日常', '微信安利君-日常']]);

  // 再做一次不會重複放，也不會再建一份；YouTube 還沒列出剛建立的清單時也一樣。
  const total = w.items.length, all = w.playlists;
  const {status} = w.env.YOUTUBE;
  w.env.YOUTUBE.status = async options => ({...await status(options), playlists: all.filter(({title}) => title !== '安利新名-健康說')});
  page = await renew(id, {videos: [idOf(1), idOf(2)], platforms: ['youtube'], lists: true, cover: false});
  w.env.YOUTUBE.status = status;
  assert.deepEqual([w.items.length, w.playlists.length, renewed('youtube').map(({cover}) => cover)], [total, 2, [null, null]]);
  // 不公開的影片進不了 Odysee 的清單，不算失敗。
  page = await renew(id, {videos: [idOf(1)], platforms: ['odysee'], info: false, lists: true});
  assert.deepEqual([page.progress.failed, page.videos.at(-1).platforms.odysee.note], [0, 'Odysee 只有公開的影片能放進播放清單']);
  // 後來被移出分類的也不算失敗，但會寫出來。
  await w.rows(`DELETE FROM downloadstarry_sync_members WHERE videoId = '${idOf(1)}' RETURNING 1`);
  page = await renew(id, {videos: [idOf(1)], platforms: ['youtube'], info: false, lists: true});
  assert.deepEqual([page.progress.failed, page.videos.at(-1).platforms.youtube.note, w.items.length], [0, '還沒有分類，沒有放進播放清單', total]);
});

test('putting videos back into playlists waits for the quota and for a readable list of playlists', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive'], strict: true, playlists: []});
  w.collection('健康说');
  w.add(1, ['健康说']);
  const id = await add();
  await start(id);
  await w.tick();
  w.playlists = [];
  const clear = () => w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.made', '$.rests', '$.pauses') RETURNING 1"), body = {videos: [idOf(1)], info: false, lists: true};
  await clear();
  w.playlistsDown = true; // 讀不到時不能當成沒有，否則會重複建立
  let page = await renew(id, body);
  assert.deepEqual([w.playlists.length, page.progress.left, page.progress.pauses[0].reason], [0, 1, '暫時讀不到 YouTube 的播放清單，會自動再試']);
  w.playlistsDown = false;
  w.refuse.items = {status: 403, error: '{"reason":"quotaExceeded"}'};
  await clear(); await w.tick();
  page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.deepEqual([w.playlists.length, page.progress.left, page.progress.pauses[0].platform], [1, 1, 'youtube']);
  delete w.refuse.items;
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.rests', '$.pauses') RETURNING 1"); await w.tick();
  page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.deepEqual([w.playlists.length, page.progress.left, page.progress.failed], [1, 0, 0]);

  // 排隊時又選了別的內容：兩次選的都做。
  await w.busy();
  await renew(id, body);
  await renew(id, {videos: [idOf(1)], cover: false});
  assert.deepEqual((await w.rows('SELECT cover FROM downloadstarry_sync_rewrites')).map(({cover}) => cover), [2]);
  await renew(id, body);
  assert.deepEqual((await w.rows('SELECT cover FROM downloadstarry_sync_rewrites')).map(({cover}) => cover), [2]);
  await w.open(); await w.tick();
  assert.deepEqual(renewed('youtube').map(({cover}) => cover), [null]);
});

test('no query may read a whole account again for every video, because D1 bills every row it reads', async () => {
  // 這條就是一天讀了 85 億列的寫法。測試用的資料庫會檢查每一條查詢，再寫成這樣所有測試都會失敗。
  const bad = `SELECT COUNT(*) FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND EXISTS (
    SELECT 1 FROM downloadstarry_sync_members m JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId
    WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId AND l.enabled = 1)`;
  await add();
  await assert.rejects(async () => w.env.STARRY_ID_DB.prepare(bad).bind('s').all(), /會重複讀整個帳號的資料/);
  const good = bad.replace('downloadstarry_sync_members m JOIN', 'downloadstarry_sync_members m INDEXED BY downloadstarry_sync_members_video CROSS JOIN');
  assert.deepEqual((await w.env.STARRY_ID_DB.prepare(good).bind('s').all()).results, [{'COUNT(*)': 0}]);
  const {DatabaseSync} = await import('node:sqlite'), db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE downloadstarry_sync_videos (sourceId, videoId); CREATE TABLE downloadstarry_sync_files (sourceId, videoId)');
  assert.match(wasteful(db, 'SELECT 1 FROM downloadstarry_sync_videos v, downloadstarry_sync_files f'), /SCAN/); // JOIN 的內層整個讀
  assert.equal(wasteful(db, 'SELECT * FROM downloadstarry_sync_videos'), ''); // 只讀一遍的沒關係
});

// ---------- 永久刪除 ----------

/** 所有記著這支影片的表。 */
const traces = async number => {
  const tables = (await w.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'downloadstarry_sync_%'")).map(({name}) => name), found = [];
  for (const name of tables) if ((await w.rows(`SELECT name FROM pragma_table_info('${name}') WHERE name = 'videoId'`)).length && (await w.rows(`SELECT 1 FROM ${name} WHERE videoId = '${idOf(number)}'`)).length) found.push(name.replace('downloadstarry_sync_', ''));
  return found;
};
const marksOf = number => w.drive.files.filter(({appProperties}) => Object.values(appProperties || {}).includes(idOf(number))).length;
const wipe = (id, numbers, more = {confirm: '永久刪除'}) => w.api('POST', '/api/sync/erase', {videos: numbers.map(number => ({source: id, id: idOf(number)})), ...more});

test('a video can be erased for good: Drive, records and platforms, and it never comes back or costs again', async () => {
  w.connected.push('gdrive', 'odysee');
  w.collection('健康说');
  for (let number = 1; number <= 3; number++) w.add(number, ['健康说']);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat', publish: true});
  await w.tick(); await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length, w.drive.videos().length], [3, 3, 3]);
  const [{done}] = await w.rows(`SELECT done FROM downloadstarry_sync_videos WHERE videoId = '${idOf(2)}'`), {youtube, odysee} = JSON.parse(done), files = marksOf(2);
  assert.ok(files >= 2, '影片和資料檔');
  // 只有 videos：列出會刪掉什麼，什麼都不動。
  const {code, total, titles, saved, auto, hand} = await wipe(id, [2], {});
  assert.deepEqual([code, total, titles, saved, auto, hand], [200, 1, ['《影片2》'], 1, {youtube: 1, odysee: 1}, {youtube: 0, odysee: 0, gjw: 0}]);
  assert.equal((await wipe(id, [2], {confirm: true})).code, 400);
  assert.deepEqual([w.erased, marksOf(2)], [[], files]);

  assert.equal((await wipe(id, [2])).code, 200);
  assert.deepEqual(w.erased.sort(), [['odysee', odysee.id], ['youtube', youtube.id, youtube.channel || '']]);
  assert.deepEqual([marksOf(2), await traces(2), (await w.api('GET', '/api/sync/erase')).videos], [0, ['erased'], []]);
  assert.deepEqual(await w.rows('SELECT title, work, open FROM downloadstarry_sync_erased'), [{title: '', work: '{}', open: 0}], '只留編號');
  assert.equal((await wipe(id, [2])).videos.length, 0, '再按一次不會出錯');

  // 微信還是會列出它：不可以再存一次、傳一次。
  const before = w.jobs.length;
  w.add(4, ['健康说']);
  await w.rows('UPDATE downloadstarry_sync_sources SET nextAt = 0 RETURNING 1');
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick(); await tomorrow(); await w.tick();
  assert.deepEqual([await traces(2), marksOf(2), w.uploads.youtube.length, w.jobs.slice(before).filter(kind => kind === 'video').length], [['erased'], 0, 4, 1]);
});

test('erasing waits for the YouTube quota, and hands over what no program can delete', async () => {
  w.connected.push('gdrive');
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({publish: true});
  await w.tick(); await w.tick();
  const put = (number, sql) => w.rows(`UPDATE downloadstarry_sync_videos SET done = ${sql} WHERE videoId = '${idOf(number)}' RETURNING 1`);
  await put(2, `json_set(done, '$.gjw', json('{"id":"gj9","url":"https://www.ganjingworld.com/video/gj9"}'))`);
  await put(3, `json_set(done, '$.youtube', json('{"id":"mine","url":"https://youtu.be/mine","before":true}'))`);
  w.refuse.erase = {status: 403, error: 'quotaExceeded'};
  w.quota = 1;
  const {videos} = await wipe(id, [1, 2, 3]);
  assert.equal(videos.length, 3);
  const left = async () => (await w.api('GET', '/api/sync/erase')).videos.map(({id: video, title, working, hand}) => [video, title, working, hand.map(({platform, url}) => [platform, url])]).sort();
  const now = await left();
  assert.equal(now.filter(([,, working]) => working).length, 1, '額度只夠一支');
  assert.deepEqual([marksOf(1), marksOf(2), marksOf(3), (await read()).pauses.map(({platform}) => platform)], [0, 0, 0, ['youtube']], '雲端硬碟不必等');
  await w.tick();
  assert.equal(w.erased.length, 1, '額度恢復以前不再試');
  delete w.refuse.erase;
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.pauses') RETURNING 1");
  await w.tick();
  assert.equal(w.erased.length, 2);
  assert.ok(!w.erased.some(([, video]) => video === 'mine'), '不是這裡傳的，不自動刪');
  assert.deepEqual(await left(), [[idOf(2), '《影片2》', false, [['gjw', 'https://www.ganjingworld.com/video/gj9']]], [idOf(3), '《影片3》', false, [['youtube', 'https://studio.youtube.com/video/mine/edit']]]]);
  // 擁有者自己刪好了。
  assert.equal((await wipe(id, [], {finished: [{source: id, id: idOf(2)}, {source: id, id: idOf(3)}]})).videos.length, 0);
  assert.deepEqual((await w.rows("SELECT 1 FROM downloadstarry_sync_erased WHERE title != '' OR open > 0")).length, 0);
});

test('erasing goes on by itself when the account is busy or Google is, and gives up after three tries', async () => {
  w.connected.push('gdrive');
  for (let number = 1; number <= 2; number++) w.add(number);
  const id = await add();
  await w.tick();
  await w.busy();
  await wipe(id, [1]);
  assert.ok(marksOf(1) > 0, '別的執行正在處理');
  assert.equal((await w.api('GET', `/api/sync/${id}/videos`)).videos.some(video => video.id === idOf(1)), false, '清單上馬上不見');
  await w.open();
  w.drive.stuck = true;
  for (let round = 0; round < 5; round++) { await w.tick(); await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.rests', '$.pauses') RETURNING 1"); }
  const [{working, hand}] = (await w.api('GET', '/api/sync/erase')).videos;
  assert.deepEqual([working, hand[0].platform, /^https:\/\/drive\.google\.com/.test(hand[0].url)], [false, 'gdrive', true]);
  assert.deepEqual([marksOf(2) > 0, await traces(1)], [true, ['erased']], '別支不受影響');
});

test('only the owner in person can erase, with the exact words', async () => {
  w.add(1);
  const id = await add(), body = JSON.stringify({videos: [{source: id, id: idOf(1)}], confirm: '永久刪除'}), {key} = await w.api('POST', '/api/keys', {name: '行動大學'});
  const withKey = await handle(new Request('https://download.starry.phd/api/sync/erase', {method: 'POST', headers: {Authorization: `Bearer ${key}`}, body}), w.env, {waitUntil: () => {}});
  assert.equal(withKey.status, 403);
  assert.equal((await wipe('someone-else', [1])).code, 404);
  assert.equal((await wipe(id, [])).code, 400);
  assert.ok((await traces(1)).includes('videos'));
});

// ---------- 改名 ----------

test('renaming a video changes its Drive files and data for good, and the platforms when asked', async () => {
  w.connected.push('gdrive', 'odysee');
  w.collection('健康说');
  w.add(1, ['健康说'], {name: '微信標題'}); w.add(2, ['健康说']);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat', publish: true});
  await w.tick(); await w.tick();
  const look = () => w.api('GET', `/api/sync/${id}/rename?video=${idOf(1)}`), names = number => w.drive.files.filter(({appProperties}) => Object.values(appProperties || {}).includes(idOf(number))).map(({name}) => name).sort();
  const {title, file, stamp, platforms} = await look(), other = names(2);
  assert.equal(title, '微信標題');
  assert.deepEqual([file, platforms], [`${stamp}微信標題.mp4`, ['youtube', 'odysee']]);
  const change = body => w.api('POST', `/api/sync/${id}/rename`, {video: idOf(1), ...body});
  for (const bad of [{title: ' '}, {title: '？'.repeat(101)}, {title: '好', platforms: ['gjw']}, {title: '/:'}]) assert.equal((await change(bad)).code, 400);
  assert.equal((await change({video: '99', title: '好'})).code, 404);

  // 只改雲端硬碟。
  w.renewed = [];
  assert.equal((await change({title: ' 早安：喝水/健康 '})).title, '早安：喝水/健康');
  assert.deepEqual(names(1), [`${stamp}早安：喝水 健康-cover.jpg`, `${stamp}早安：喝水 健康.json`, `${stamp}早安：喝水 健康.mp4`].sort());
  const data = () => JSON.parse(w.drive.files.find(({appProperties}) => appProperties?.data === idOf(1)).bytes.toString()).中文欄位.標題;
  assert.deepEqual([data(), w.renewed, names(2)], ['早安：喝水/健康', [], other]);
  assert.deepEqual([(await look()).title, await w.rows('SELECT filed FROM downloadstarry_sync_names')], ['早安：喝水/健康', [{filed: 1}]]);

  // 平台一起改。
  await change({title: '新的名稱', platforms: ['youtube', 'odysee']});
  assert.deepEqual(w.renewed.map(([name, {title: sent}]) => [name, sent]).sort(), [['odysee', '微信安利君-健康說 | 新的名稱'], ['youtube', '新的名稱']]);
  assert.ok(w.renewed.every(([, {cover}]) => !cover), '封面不必重傳');

  // 重讀微信清單，不可以改回去。
  await w.rows("UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 9e15 RETURNING 1");
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.deepEqual([(await look()).title, data()], ['新的名稱', '新的名稱']);
});

test('a name given before the video is saved is used for the file and the upload', async () => {
  w.collection('健康说');
  w.add(1, ['健康说']);
  const id = await add();
  await w.busy();
  await w.api('POST', `/api/sync/${id}/rename`, {video: idOf(1), title: '先改好的名稱'});
  await w.open();
  w.connected.push('gdrive');
  await start(id);
  for (let round = 0; round < 3; round++) await w.tick();
  assert.match(w.drive.videos()[0].name, /先改好的名稱\.mp4$/);
  assert.deepEqual(w.uploads.youtube.map(({title}) => title), ['先改好的名稱']);
});

test('renaming waits while Google Drive is not reachable, and stops trying after a while', async () => {
  w.connected.push('gdrive');
  w.add(1);
  const id = await add();
  await w.tick();
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.pauses.gdrive', json('{\"until\":9e15,\"reason\":\"x\"}')) RETURNING 1");
  await w.api('POST', `/api/sync/${id}/rename`, {video: idOf(1), title: '等一下'});
  assert.doesNotMatch(w.drive.videos()[0].name, /等一下/);
  await w.rows("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.pauses') RETURNING 1");
  await w.tick();
  assert.match(w.drive.videos()[0].name, /等一下\.mp4$/);
  w.drive.frozen = true;
  await w.api('POST', `/api/sync/${id}/rename`, {video: idOf(1), title: '改不了'});
  for (let round = 0; round < 25; round++) await w.tick();
  assert.equal((await w.rows('SELECT tries FROM downloadstarry_sync_names'))[0].tries, 20);
});

// ---------- # 標籤 ----------

test('hashtags go in the description with their #, and in the tag field of the platforms that have one', () => {
  const draft = {title: '標題', caption: '說明 #Health', tags: ['Health', '水'], fields: {}, topic: {account: '微信安利', list: 'AI 小板凳・微課!'}}, extras = cleanExtras({tags: '安麗 health'}, NOTHING);
  const lines = target => fill(target, FACTORY[target], draft, extras).description.split('\n\n');
  for (const target of Object.keys(TARGETS)) assert.deepEqual(lines(target).slice(0, 2), ['說明 #Health', '#AI小板凳微課 #安麗 #水'], target);
  assert.deepEqual(['youtube', 'odysee', 'gjw'].map(target => fill(target, FACTORY[target], draft, extras).tags), [['AI小板凳微課', '安麗', 'health', '水'], ['AI小板凳微課', '安麗', 'health', '水'], []]);
  const tags = shelf => fill('youtube', FACTORY.youtube, draft, cleanExtras({shelf, tags: []}, NOTHING)).tags;
  assert.deepEqual([tags('both'), tags('none'), tags('x')], [['微信安利', 'AI小板凳微課', 'Health', '水'], ['Health', '水'], ['AI小板凳微課', 'Health', '水']]);
  // 提到同樣的字、但不是 # 標籤，也要寫；說明太長被切掉的標籤會補回來；超過 60 個 YouTube 會全部不算。
  assert.match(fill('youtube', FACTORY.youtube, {...draft, caption: '喝水'}).description, /#水/);
  const long = fill('youtube', FACTORY.youtube, {...draft, caption: `${'長'.repeat(3000)} #水`}).description;
  assert.ok(Buffer.byteLength(long) <= 5000 && long.includes('#水'));
  assert.equal(hashtags(fill('youtube', FACTORY.youtube, {...draft, tags: Array.from({length: 90}, (_, index) => `t${index}`)}).description).length, 60);
});

test('the playlist becomes a hashtag in Google Drive, the data file and on the platforms, also for videos saved before', async () => {
  Object.assign(w, {connected: ['youtube', 'gjw', 'odysee', 'gdrive']});
  w.collection('健康说'); w.collection('企業');
  w.add(1, ['健康说'], {tags: '#水'}); w.add(2, ['健康说']); w.add(3, ['企業']);
  const id = await add({targets: ['youtube', 'gjw', 'odysee'], odyseeChannel: 'wechat'});
  await start(id);
  await w.tick(); await w.tick();
  const of = (kind, number) => w.drive.files.find(({appProperties}) => appProperties?.[kind] === idOf(number)), data = number => JSON.parse(of('data', number).bytes).中文欄位;
  assert.deepEqual([data(1).標籤, data(1).自動加上的標籤], [['#健康說', '#水'], ['#健康說']]);
  assert.match(of('video', 1).description, /#健康說/);
  const upload = (name, title) => w.uploads[name].find(video => video.title.endsWith(title));
  assert.deepEqual([upload('youtube', '《影片1》').tags, upload('odysee', '《影片1》').tags.slice(0, 2)], [['健康說', '水'], ['健康說', '水']]);
  for (const name of ['youtube', 'gjw', 'odysee']) assert.match(upload(name, '《影片1》').description, /#健康說/);
  const states = async number => Object.fromEntries(Object.entries((await w.api('GET', `/api/sync/${id}/rewrite`)).videos.find(video => video.id === idOf(number)).platforms).map(([name, {state, covered}]) => [name, `${state} ${covered}`]));
  assert.deepEqual(await states(1), {youtube: 'fresh true', gjw: 'fresh true', odysee: 'fresh true'});

  // 改了分類：標籤跟著換，舊的不會留著；擁有者以前自己上傳的，標題和說明不動。
  await w.rows(`UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.youtube.form') WHERE videoId = '${idOf(2)}' RETURNING 1`);
  w.renewed = [];
  const firm = (await read()).lists.find(({name}) => name === '企業').id;
  await w.api('POST', `/api/sync/${id}/sort`, {add: [{list: firm, videos: [idOf(1), idOf(2)], move: true}]});
  await w.tick();
  assert.deepEqual([data(1).標籤, data(1).自動加上的標籤], [['#企業', '#水'], ['#企業']]);
  const renewedTags = w.renewed.filter(([name]) => name === 'youtube').map(([, {tags, cover}]) => [tags, cover]);
  assert.deepEqual(renewedTags, [[['企業', '水'], null]]);
  assert.deepEqual(await states(1), {youtube: 'fresh true', gjw: 'fresh true', odysee: 'fresh true'});

  // 微信自己改了合集的名稱：雲端硬碟重寫，平台上的標成可以更新。
  await w.rows(`UPDATE downloadstarry_sync_lists SET name = '舊名' WHERE listId = '${firm}' RETURNING 1`);
  await w.api('POST', `/api/sync/${id}`, {action: 'check', pay: true});
  await w.tick();
  assert.deepEqual(data(3).標籤, ['#企業', '#健康']);
  await w.rows(`UPDATE downloadstarry_sync_lists SET name = '新名' WHERE listId = '${firm}' RETURNING 1`);
  assert.match((await states(1)).youtube, /^old/);
});

test('the hashtag setting is changed for every account at once, and files are written again only once', async () => {
  Object.assign(w, {connected: ['youtube', 'gdrive']});
  w.collection('健康说');
  w.add(1, ['健康说'], {tags: ''});
  const id = await add({targets: ['youtube']});
  await start(id);
  await w.tick(); await w.tick();
  let page = await w.api('GET', '/api/sync/tags');
  assert.deepEqual(page.sources.map(({name, shelf, tags, old}) => [name, shelf, tags, old]), [['微信安利君', 'list', [], {youtube: 0, gjw: 0, odysee: 0}]]);
  for (const body of [{}, {shelf: 'x'}]) assert.equal((await w.api('POST', '/api/sync/tags', body)).code, 400);
  await w.api('POST', `/api/sync/${id}`, {settings: {extras: {ending: '再見'}}});
  page = await w.api('POST', '/api/sync/tags', {shelf: 'both', tags: '#安麗'});
  assert.deepEqual([page.sources[0].old.youtube, page.mine], [1, {shelf: 'both', tags: ['安麗']}]);
  assert.deepEqual([(await read()).settings.extras, (await w.api('GET', '/api/sync/fields')).mine.extras], [{ending: '再見', tags: ['安麗'], shelf: 'both'}, {ending: '', tags: ['安麗'], shelf: 'both'}]);
  const data = () => JSON.parse(w.drive.files.find(({appProperties}) => appProperties?.data === idOf(1)).bytes).中文欄位, times = async () => (await w.rows('SELECT recordedAt FROM downloadstarry_sync_files'))[0].recordedAt;
  await w.tick();
  assert.deepEqual(data().標籤, ['#微信安利君', '#健康說', '#安麗']);
  const at = await times();
  await w.tick();
  assert.equal(await times(), at, '沒有再改就不重寫');
  assert.equal(w.uploads.youtube.length, 1);
});

// ---------- YouTube 額度留一半給擁有者 ----------

const spend = (name, used) => w.rows(`INSERT INTO downloadstarry_quota (day, name, used) VALUES ('${quotaDay()}', '${name}', ${used}) ON CONFLICT DO UPDATE SET used = excluded.used RETURNING 1`);

test('slow updates stop at half of the YouTube quota, and what the owner asks for now still goes on', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  for (let number = 1; number <= 3; number++) w.add(number);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat'});
  await start(id);
  await w.tick();
  await w.api('POST', `/api/sync/${id}`, {action: 'pause'});
  await spend('units', 5000);
  w.renewed = [];
  let page = await renew(id, {videos: 'all', cover: false, slow: true});
  await w.tick();
  assert.deepEqual([renewed('youtube').length, renewed('odysee').length], [0, 3], 'Odysee 不受影響');
  page = await w.api('GET', `/api/sync/${id}/rewrite`);
  assert.deepEqual([page.progress.left, page.progress.pauses.map(({platform, reason}) => [platform, /50%/.test(reason)])], [3, [['youtube', true]]]);
  // 擁有者自己按的不受限，而且原本慢慢更新的那一支也變成馬上做。
  await renew(id, {videos: [idOf(2)], platforms: ['youtube'], cover: false});
  await w.tick();
  assert.deepEqual(renewed('youtube').map(({id: video}) => video), ['yt2']);
  // 調高比例就接著做；做到一半用到上限也會停。
  for (const body of [{}, {channel: 'all'}, {channel: 'all', units: 101, uploads: 50}, {channel: 'all', units: '5', uploads: 50}, {channel: 'UCnobody', units: 5, uploads: 5}, {channel: 'all', follow: true}]) assert.equal((await w.api('POST', '/api/quota', body)).code, 400);
  const change = async body => (await w.api('POST', '/api/quota', body)).youtube.rules;
  assert.deepEqual(await change({channel: 'all', units: 75, uploads: 50}), {all: {units: 75, uploads: 50}, channels: {}});
  // 單一頻道另外設上限：合計還有，這個頻道自己的到了也要停；別的頻道不受影響。
  await spend('units/', 1000);
  await change({channel: '', units: 10, uploads: 50});
  await w.tick();
  assert.equal(renewed('youtube').length, 1);
  assert.match((await w.api('GET', `/api/sync/${id}/rewrite`)).progress.pauses[0].reason, /這個頻道.*10%/);
  assert.deepEqual(await change({channel: '', follow: true}), {all: {units: 75, uploads: 50}, channels: {}});
  await w.tick();
  assert.equal(renewed('youtube').length, 3);
  assert.equal((await w.api('GET', `/api/sync/${id}/rewrite`)).progress.left, 0);
});

test('automatic uploads leave half of the YouTube quota to the owner, other platforms go on', async () => {
  Object.assign(w, {connected: ['youtube', 'odysee', 'gdrive']});
  for (let number = 1; number <= 2; number++) w.add(number);
  const id = await add({targets: ['youtube', 'odysee'], odyseeChannel: 'wechat'});
  await w.tick();
  await spend('uploads', 50);
  await start(id);
  await w.tick();
  assert.deepEqual([w.uploads.youtube.length, w.uploads.odysee.length], [0, 2]);
  assert.match((await read()).pauses.find(({platform}) => platform === 'youtube').reason, /留給你/);
  await spend('uploads', 49);
  await w.rows('UPDATE downloadstarry_sync_videos SET nextAt = 0 RETURNING 1');
  await w.tick();
  assert.equal(w.uploads.youtube.length, 2);
  assert.deepEqual((await read()).pauses, []);
});
