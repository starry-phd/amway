import assert from 'node:assert/strict';
import test from 'node:test';
import {explain, odyseeName, publish} from '../worker/platforms.js';
import {RemoteError, tusUpload} from '../worker/tus.js';
import {hashtag} from '../worker/hashtag.js';

const JOB = 'a'.repeat(32);
const COVER = 'b'.repeat(32);
const FILE = Uint8Array.from({length: 25 * 1024 * 1024}, (_, index) => (index * 7 + (index >> 11)) % 251);
const same = (left, right) => Buffer.compare(Buffer.from(left), Buffer.from(right)) === 0;

function container(request) {
  if (request.url.includes(COVER)) return new Response(new Uint8Array([1, 2, 3]), {headers: {'Content-Type': 'image/jpeg', 'Content-Length': '3'}});
  const [, from, to] = request.headers.get('Range').match(/^bytes=(\d+)-(\d+)$/).map(Number);
  return new Response(FILE.slice(from, to + 1), {status: 206, headers: {
    'Content-Range': `bytes ${from}-${to}/${FILE.length}`, 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="a.mp4"',
  }});
}

/** 會真的記住收到內容的 TUS 伺服器；fail 指定第幾次 PATCH 要出錯。 */
function tusServer(base, fail = {}) {
  const state = {bytes: [], patches: 0, metadata: {}, auth: new Set()};
  state.handle = async (url, init) => {
    state.auth.add(new Headers(init.headers).get('Authorization'));
    const headers = new Headers(init.headers);
    if (init.method === 'POST') {
      state.size = Number(headers.get('Upload-Length'));
      state.metadata = Object.fromEntries(headers.get('Upload-Metadata').split(',').map(pair => pair.split(' ')).map(([key, value]) => [key, Buffer.from(value, 'base64').toString()]));
      return new Response(null, {status: 201, headers: {Location: `${base}/file1/`}});
    }
    if (init.method === 'HEAD') return new Response(null, {headers: {'Upload-Offset': String(state.bytes.length)}});
    assert.equal(Number(headers.get('Upload-Offset')), state.bytes.length);
    const body = Buffer.from(await new Response(init.body).arrayBuffer());
    state.patches += 1;
    const broken = fail[state.patches];
    if (broken) {
      state.bytes = Buffer.concat([Buffer.from(state.bytes), body.subarray(0, broken.kept)]);
      if (broken.status) return new Response('no', {status: broken.status});
      throw new TypeError('connection reset');
    }
    state.bytes = Buffer.concat([Buffer.from(state.bytes), body]);
    return new Response(null, {status: 204, headers: {'Upload-Offset': String(state.bytes.length)}});
  };
  return state;
}

async function run(t, platform, {input = {}, platforms, fetcher}) {
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => fetcher(new URL(url), init));
  const env = {AUTH_PASSWORD: 'p'.repeat(30), PLATFORMS: platforms, POLL_MS: 1, DOWNLOADER: {getByName: () => ({fetch: async request => container(request)})}};
  const request = new Request(`https://download.starry.phd/api/publish/${platform}`, {method: 'POST', body: JSON.stringify({
    jobId: JOB, coverJobId: COVER, title: '《安利》 農場', description: '說明', tags: '營養, Farm', privacy: 'unlisted', ...input,
  })});
  const response = await publish(request, env, {waitUntil: () => {}}, platform);
  return (await response.text()).trim().split('\n').map(line => JSON.parse(line));
}

test('Gan Jing World gets every byte, resuming after a dropped connection', async t => {
  const tus = tusServer('https://vodapi.cloudokyo.cloud/api/v1/tus/upload', {2: {kept: 1000}});
  const calls = [];
  const events = await run(t, 'gjw', {fetcher: tus.handle, platforms: {
    createGjw: async video => { calls.push(video); return {ok: true, contentId: 'c1', channelId: 'ch', uploadId: 'u'}; },
    gjwToken: async () => 'upload-token',
    finishGjw: async input => { calls.push(input); return calls.length < 3 ? {ok: false, error: 'wait'} : {ok: true, videoId: 'v'}; },
  }});
  assert.ok(same(tus.bytes, FILE));
  assert.deepEqual([...tus.auth], ['Bearer upload-token']);
  assert.equal(tus.metadata.content_id, 'c1');
  assert.equal(calls[0].privacy, 'unlisted');
  assert.equal(calls[0].cover.image.byteLength, 3);
  const done = events.at(-1);
  assert.deepEqual([done.type, done.url], ['done', 'https://www.ganjingworld.com/video/c1']);
  assert.match(done.note, /拿到連結的人看得到/);
  const sent = events.filter(event => event.type === 'progress');
  assert.equal(sent.at(-1).sent, FILE.length);
});

test('Gan Jing World is not started without the required cover', async t => {
  const events = await run(t, 'gjw', {input: {coverJobId: ''}, fetcher: () => assert.fail('no request expected'), platforms: {createGjw: () => assert.fail('must not create')}});
  assert.equal(events.at(-1).type, 'error');
  assert.match(events.at(-1).error, /一定要有封面/);
});

for (const [privacy, published] of [['public', true], ['unlisted', false], ['private', false]]) {
  test(`a ${privacy} video is ${published ? 'published' : 'a draft'} on the Facebook page`, async t => {
    let received = Buffer.alloc(0);
    let finish;
    let attempts = 0;
    const step = 9 * 1024 * 1024;
    const events = await run(t, 'facebook', {input: {privacy}, platforms: {facebookTarget: async () => ({pageId: '77', token: 'PAGE', version: 'v26.0'})}, fetcher: async (url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer PAGE');
      if (url.hostname === 'graph.facebook.com') return Response.json({permalink_url: '/77/videos/9/'});
      assert.equal(url.href, 'https://graph-video.facebook.com/v26.0/77/videos');
      const form = await new Response(init.body, {headers: init.headers['Content-Type'] ? {'Content-Type': init.headers['Content-Type']} : {}}).formData();
      const phase = form.get('upload_phase');
      if (phase === 'start') return Response.json({video_id: '9', upload_session_id: 's', start_offset: '0', end_offset: String(step), size: assert.equal(form.get('file_size'), String(FILE.length))});
      if (phase === 'transfer') {
        if (++attempts === 2) return new Response('busy', {status: 503});
        assert.equal(Number(form.get('start_offset')), received.length);
        received = Buffer.concat([received, Buffer.from(await form.get('video_file_chunk').arrayBuffer())]);
        return Response.json({start_offset: String(received.length), end_offset: String(Math.min(received.length + step, FILE.length))});
      }
      finish = form;
      return Response.json({success: true});
    }});
    assert.ok(same(received, FILE));
    assert.equal(finish.get('published'), String(published));
    assert.equal(finish.get('unpublished_content_type'), published ? null : 'DRAFT');
    assert.equal(finish.get('title'), '《安利》 農場');
    assert.equal(finish.get('thumb').size, 3);
    assert.equal(events.at(-1).url, 'https://www.facebook.com/77/videos/9/');
  });
}

test('Odysee publishes to the chosen channel and shares a signed unlisted link', async t => {
  const tus = tusServer('https://uploads-v4.na-backend.odysee.com/v1/uploads', {1: {kept: 0, status: 500}});
  let publishBody;
  let polls = 0;
  const events = await run(t, 'odysee', {platforms: {odyseeTarget: async () => ({token: 'OD', channelId: 'chan'})}, fetcher: async (url, init) => {
    if (url.hostname.startsWith('uploads-v4')) return tus.handle(url, init);
    if (url.hostname === 'thumbs.odycdn.com') return Response.json({type: 'success', message: 'https://thumbs.odycdn.com/x.jpg'});
    assert.equal(init.headers['X-Lbry-Auth-Token'], 'OD');
    if (url.pathname.endsWith('/uploads/')) return Response.json({status: 'upload_token_created', payload: {token: 'UP', location: 'https://uploads-v4.na-backend.odysee.com/v1/uploads/'}});
    if (url.pathname.endsWith('/asynqueries/')) { publishBody = JSON.parse(init.body); return Response.json({status: 'query_created', payload: {query_id: 'q1'}}); }
    if (url.pathname.endsWith('/q1')) return ++polls < 3 ? new Response(null, {status: 204}) : Response.json({result: {outputs: [{claim_id: 'ab12', name: '安利-農場'}]}});
    const sign = JSON.parse(init.body);
    assert.deepEqual([sign.method, sign.params.channel_id, sign.params.hexdata], ['channel_sign', 'chan', Buffer.from('ab12').toString('hex')]);
    return Response.json({result: {signature: 'sig', signing_ts: '123'}});
  }});
  assert.ok(same(tus.bytes, FILE));
  assert.deepEqual([...tus.auth], ['Bearer UP']);
  const {params} = publishBody;
  assert.deepEqual(params.tags, ['營養', 'farm', 'c:unlisted']);
  assert.equal(params.file_path, 'https://uploads-v4.na-backend.odysee.com/v1/uploads/file1');
  assert.equal(params.channel_id, 'chan');
  assert.equal(params.thumbnail_url, 'https://thumbs.odycdn.com/x.jpg');
  assert.equal(events.at(-1).url, `https://odysee.com/${encodeURIComponent('安利-農場')}:ab12?signature=sig&signature_ts=123`);
});

const PLAYLIST = {title: '微信安利君-紐崔萊', privacy: 'unlisted'};

/** 上傳一支 Odysee 影片，回傳播放清單相關的呼叫。 */
async function odysee(t, {privacy = 'public', pages = [[]], refuse} = {}) {
  const tus = tusServer('https://uploads-v4.na-backend.odysee.com/v1/uploads');
  const calls = [];
  const events = await run(t, 'odysee', {input: {privacy, playlist: PLAYLIST}, platforms: {odyseeTarget: async () => ({token: 'OD', channelId: 'chan'})}, fetcher: async (url, init) => {
    if (url.hostname.startsWith('uploads-v4')) return tus.handle(url, init);
    if (url.hostname === 'thumbs.odycdn.com') return Response.json({type: 'success', message: 'https://thumbs.odycdn.com/x.jpg'});
    if (url.pathname.endsWith('/uploads/')) return Response.json({payload: {token: 'UP', location: 'https://uploads-v4.na-backend.odysee.com/v1/uploads/'}});
    if (url.pathname.endsWith('/asynqueries/')) return Response.json({payload: {query_id: 'q1'}});
    if (url.pathname.endsWith('/q1')) return Response.json({result: {outputs: [{claim_id: 'ab12', name: 'n'}]}});
    const {method, params} = JSON.parse(init.body);
    if (method === 'channel_sign') return Response.json({result: {signature: 's', signing_ts: '1'}});
    calls.push([method, params]);
    if (method === 'collection_list') return Response.json({result: {items: pages[params.page - 1], total_pages: pages.length}});
    return refuse ? Response.json({error: {message: refuse}}) : Response.json({result: {}});
  }});
  return {calls, done: events.at(-1)};
}

test('a public Odysee video joins the playlist with the same title', async t => {
  const other = {claim_id: 'c0', name: 'x', value: {title: '其他'}};
  const mine = {claim_id: 'c9', name: 'y', value: {title: PLAYLIST.title, claims: ['old']}};
  const {calls, done} = await odysee(t, {pages: [[other], [mine]]});
  assert.deepEqual(calls.map(([method]) => method), ['collection_list', 'collection_list', 'collection_update']);
  assert.deepEqual(calls[2][1], {claim_id: 'c9', claims: ['ab12'], blocking: true});
  assert.deepEqual([done.type, done.playlist], ['done', true]);
});

test('a missing Odysee playlist is created on the channel', async t => {
  const {calls, done} = await odysee(t);
  assert.deepEqual(calls[1], ['collection_create', {
    name: '微信安利君-紐崔萊', title: '微信安利君-紐崔萊', bid: '0.001', claims: ['ab12'], channel_id: 'chan', thumbnail_url: 'https://thumbs.odycdn.com/x.jpg', blocking: true,
  }]);
  assert.equal(done.playlist, true);
});

test('a Facebook post gets the playlist as one hashtag at the end', async t => {
  const post = async input => {
    let description;
    const events = await run(t, 'facebook', {input, platforms: {facebookTarget: async () => ({pageId: '77', token: 'PAGE', version: 'v26.0'})}, fetcher: async (url, init) => {
      if (url.hostname === 'graph.facebook.com') return Response.json({});
      const form = await new Response(init.body).formData();
      if (form.get('upload_phase') === 'start') return Response.json({video_id: '9', upload_session_id: 's', start_offset: '1', end_offset: '1'});
      description = form.get('description').replace(/\r\n/g, '\n'); // 表單編碼會把換行統一成 CRLF
      return Response.json({success: true});
    }});
    return {description, done: events.at(-1)};
  };
  const tagged = await post({playlist: PLAYLIST});
  assert.equal(tagged.description, '說明\n\n#微信安利君紐崔萊');
  assert.deepEqual([tagged.done.type, tagged.done.playlistNote], ['done', '已在貼文加上標籤 #微信安利君紐崔萊']);
  assert.equal((await post({playlist: PLAYLIST, description: ''})).description, '#微信安利君紐崔萊');
  assert.equal((await post({playlist: PLAYLIST, description: '看 #微信安利君紐崔萊'})).description, '看 #微信安利君紐崔萊');
  assert.equal((await post({})).description, '說明');
  assert.match((await post({playlist: {title: '2026'}})).done.playlistNote, /手動加入/);
  assert.deepEqual([hashtag('事業 OPP！'), hashtag('--'), hashtag(undefined)], ['#事業OPP', '', '']);
});

test('hidden Odysee videos never reach a public playlist', async t => {
  for (const privacy of ['unlisted', 'private']) {
    const {calls, done} = await odysee(t, {privacy});
    assert.equal(calls.length, 0);
    assert.deepEqual([done.type, done.playlist], ['done', false]);
    assert.match(done.playlistNote, /只有公開的影片/);
  }
});

test('a playlist problem never turns a finished upload into an error', async t => {
  const {done} = await odysee(t, {refuse: 'Not enough funds to cover this transaction.'});
  assert.deepEqual([done.type, done.playlist], ['done', false]);
  assert.match(done.playlistNote, /LBC 餘額不足/);
});

test('Gan Jing World files the video by playlist name after the upload', async t => {
  const upload = async (result, playlist = PLAYLIST) => {
    const filed = [];
    const tus = tusServer('https://vodapi.cloudokyo.cloud/api/v1/tus/upload');
    const events = await run(t, 'gjw', {input: {playlist}, fetcher: tus.handle, platforms: {
      createGjw: async () => ({ok: true, contentId: 'c1', channelId: 'ch', uploadId: 'u'}), gjwToken: async () => 'x', finishGjw: async () => ({ok: true}),
      addGjwPlaylist: async input => { filed.push(input); return result; },
    }});
    return {filed, done: events.at(-1)};
  };
  const good = await upload({ok: true});
  assert.deepEqual(good.filed, [{contentId: 'c1', playlist: PLAYLIST}]);
  assert.equal(good.done.playlist, true);
  const refused = await upload({ok: false, missingScope: true});
  assert.deepEqual([refused.done.type, refused.done.playlist], ['done', false]);
  assert.match(refused.done.playlistNote, /playlist\.write/);
  const none = await upload({ok: true}, null);
  assert.deepEqual([none.filed.length, 'playlist' in none.done], [0, false]);
});

test('a refused upload stops at once and is explained', async t => {
  let posts = 0;
  const events = await run(t, 'facebook', {platforms: {facebookTarget: async () => ({pageId: '77', token: 'PAGE', version: 'v26.0'})}, fetcher: async () => {
    posts += 1;
    return Response.json({error: {message: 'expired', code: 190}}, {status: 400});
  }});
  assert.equal(posts, 1);
  assert.deepEqual(events, [{type: 'error', error: 'Facebook 粉專授權已失效，請到設定頁重新連接', code: 'auth'}]);
});

test('a chunk that is never accepted gives up instead of looping', async t => {
  t.mock.method(console, 'error', () => {});
  let patches = 0;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    if (init.method === 'POST') return new Response(null, {status: 201, headers: {Location: '/f'}});
    if (init.method === 'HEAD') return new Response(null, {headers: {'Upload-Offset': '0'}});
    patches += 1;
    return new Response('down', {status: 503});
  });
  const video = {size: 10, read: async () => new Response(new Uint8Array(10)).body};
  await assert.rejects(tusUpload({endpoint: 'https://x.test/', video, chunk: 10, metadata: {}, authorization: async () => 'x', onProgress: () => {}, delay: 1}), /503/);
  assert.equal(patches, 5);
});

test('reasons are written for people', () => {
  assert.match(explain('odysee', new RemoteError(200, 'Not enough funds to cover this transaction.')), /LBC 餘額不足/);
  assert.match(explain('facebook', new RemoteError(403, '{"error":{"code":200}}')), /權限/);
  assert.match(explain('gjw', new TypeError('reset')), /乾淨世界.*是否已出現/);
  assert.match(explain('gjw', new RemoteError(500)), /乾淨世界上傳失敗（500）/);
});

test('Odysee names keep Chinese but no reserved characters', () => {
  assert.equal(odyseeName('《大健康創業很火，普通人怎麼入場？》 #安利', 36000), '大健康創業很火-普通人怎麼入場-安利-10');
  assert.equal(odyseeName('！？', 36000), 'video-10');
});
