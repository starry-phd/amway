import assert from 'node:assert/strict';
import test from 'node:test';
import {addToPlaylist, canUsePlaylists, MissingScope} from '../worker/gjwPlaylist.ts';

const ok = data => Response.json({result: {result_code: 201000, message: 'Ok'}, data});
const server = replies => {
  const calls = [];
  return {calls, fetcher: async (url, init) => {
    assert.equal(init.headers.Authorization, 'ACCESS');
    calls.push({path: new URL(url).pathname.split('/').at(-1), query: Object.fromEntries(new URL(url).searchParams), body: init.body && JSON.parse(init.body)});
    return replies[calls.length - 1];
  }};
};
const add = (fetcher, title = '紐崔萊') => addToPlaylist('ACCESS', 'pid', 'c1', {title, privacy: 'unlisted'}, fetcher);

test('a video joins the playlist with the same name, even on a later page', async () => {
  const {calls, fetcher} = server([ok({list: [{id: 'p1', name: '雅芝'}], start_key: 'K'}), ok({list: [{id: 'p2', name: '紐崔萊'}], start_key: ''}), ok()]);
  assert.deepEqual(await add(fetcher), {id: 'p2', created: false});
  assert.deepEqual(calls[0].query, {owner_id: 'pid', type: 'Created', visibility: 'all', page_size: '100'});
  assert.equal(calls[1].query.start_key, 'K');
  assert.deepEqual(calls[2], {path: 'assign', query: {}, body: {content_id: 'c1', list: [{id: 'p2', added: true}]}});
});

test('a missing playlist is created once with the same visibility', async () => {
  const {calls, fetcher} = server([ok({list: [], start_key: ''}), ok({id: 'new'}), ok()]);
  assert.deepEqual(await add(fetcher, '長'.repeat(120)), {id: 'new', created: true});
  assert.deepEqual(calls[1].body, {owner_id: 'pid', type: 'Created', name: '長'.repeat(100), visibility: 'unlisted'});
  assert.equal(calls[2].body.list[0].id, 'new');
});

test('a missing permission and an error hidden in HTTP 200 are both noticed', async () => {
  await assert.rejects(add(server([Response.json({message: 'Insufficient Scope'}, {status: 403})]).fetcher), MissingScope);
  await assert.rejects(add(server([Response.json({result: {result_code: 205005, message: 'Server internal error'}})]).fetcher), /Server internal error/);
});

test('only a clear refusal counts as a missing playlist permission', async t => {
  t.mock.method(console, 'error', () => {});
  const check = reply => canUsePlaylists('ACCESS', 'pid', server([reply]).fetcher);
  assert.equal(await check(ok({list: []})), true);
  assert.equal(await check(Response.json({message: 'Insufficient Scope'}, {status: 403})), false);
  assert.equal(await check(new Response('down', {status: 503})), true);
});
