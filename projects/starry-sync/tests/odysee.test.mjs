import assert from 'node:assert/strict';
import test from 'node:test';
import {channels, newToken, signedIn, signIn} from '../worker/odysee.ts';

const server = replies => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({path: new URL(url).pathname + new URL(url).search, form: Object.fromEntries(new URLSearchParams(init.body)), headers: init.headers, body: init.body});
    const [status, body] = replies[calls.length - 1];
    return Response.json(body, {status});
  };
  return {calls, fetcher};
};

test('a password is exchanged for a token', async () => {
  const {calls, fetcher} = server([[200, {success: true, data: {auth_token: 'T'}}], [200, {success: true, data: {}}], [200, {success: true, data: {has_verified_email: true}}]]);
  const token = await newToken(fetcher);
  assert.equal(token, 'T');
  assert.equal(await signIn(token, 'a@b.c', 'pw', fetcher), 'ok');
  assert.equal(await signedIn(token, fetcher), true);
  assert.deepEqual(calls.map(call => call.path), ['/user/new', '/user/signin', '/user/me']);
  assert.deepEqual(calls[1].form, {auth_token: 'T', email: 'a@b.c', password: 'pw'});
});

test('a confirmation mail is requested when Odysee asks for one', async () => {
  const {calls, fetcher} = server([[409, {success: false, error: 'verify'}], [200, {success: true, data: 'ok'}]]);
  assert.equal(await signIn('T', 'a@b.c', 'pw', fetcher), 'verify');
  assert.equal(calls[1].path, '/user_email/resend_token');
  assert.equal('password' in calls[1].form, false);
});

test('a wrong password and an outage read differently', async t => {
  t.mock.method(console, 'error', () => {});
  assert.match(await signIn('T', 'a', 'b', server([[401, {success: false, error: 'no'}]]).fetcher), /Email 或密碼/);
  assert.match(await signIn('T', 'a', 'b', server([[502, {}]]).fetcher), /稍後再試/);
});

test('channels come from the wallet proxy', async () => {
  const {calls, fetcher} = server([[200, {result: {items: [{claim_id: 'c1', name: '@du', value: {title: '杜杜龍'}}, {claim_id: 'c2', name: '@b'}]}}]]);
  assert.deepEqual(await channels('T', fetcher), [{id: 'c1', name: '杜杜龍'}, {id: 'c2', name: '@b'}]);
  assert.equal(calls[0].path, '/api/v1/proxy?m=channel_list');
  assert.equal(calls[0].headers['X-Lbry-Auth-Token'], 'T');
});
