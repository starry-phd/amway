import assert from 'node:assert/strict';
import test from 'node:test';
import {channels, NotSignedIn} from '../worker/odysee.ts';

const server = replies => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({path: new URL(url).pathname + new URL(url).search, form: Object.fromEntries(new URLSearchParams(init.body)), headers: init.headers, body: init.body});
    const [status, body] = replies[calls.length - 1];
    return Response.json(body, {status});
  };
  return {calls, fetcher};
};

test('channels come from the wallet proxy', async () => {
  const {calls, fetcher} = server([[200, {result: {items: [{claim_id: 'c1', name: '@du', value: {title: '杜杜龍'}}, {claim_id: 'c2', name: '@b'}]}}]]);
  assert.deepEqual(await channels('T', fetcher), [{id: 'c1', name: '杜杜龍'}, {id: 'c2', name: '@b'}]);
  assert.equal(calls[0].path, '/api/v1/proxy?m=channel_list');
  assert.equal(calls[0].headers['X-Lbry-Auth-Token'], 'T');
});

test('a signed-out token and an outage read differently', async () => {
  for (const message of ['authentication required', 'internal-api error: could not authenticate user']) {
    await assert.rejects(channels('T', server([[200, {error: {code: -32084, message}}]]).fetcher), NotSignedIn);
  }
  await assert.rejects(channels('T', server([[403, '<html>']]).fetcher), error => !(error instanceof NotSignedIn) && /HTTP 403/.test(error.message));
});
