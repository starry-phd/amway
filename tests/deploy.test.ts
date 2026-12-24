/** 上線後檢查要先等到新版：部署慢就繼續等，部署失敗或逾時一定要顯示失敗。 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { readLive, waitForDeploy } from '../scripts/wait-deploy';
import { testApp } from './support/app';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

/** 第 switchAt 次讀取時換成新版；睡眠只記時間，不真的等。 */
async function run(switchAt: number, before: { commit?: string; problem?: string } = { commit: OLD }) {
  let reads = 0, waited = 0;
  const failure = await waitForDeploy({
    read: async () => ++reads >= switchAt ? { commit: NEW } : before,
    isCurrent: commit => commit === NEW, sleep: async ms => { waited += ms; }
  });
  return { failure, reads, minutes: waited / 60_000 };
}

test('部署慢就一直等到新版，不會拿舊版去檢查', async () => {
  assert.deepEqual(await run(1), { failure: null, reads: 1, minutes: 0.25 });
  const slow = await run(11); // 5 分鐘後才換版
  assert.equal(slow.failure, null);
  assert.equal(slow.reads, 11);
  assert.equal((await run(5, { problem: '沒有版本標記' })).failure, null); // 上一版還沒有版本標記
});

test('一直沒換版就停下來並說明原因', async () => {
  const stuck = await run(Infinity);
  assert.match(stuck.failure!, /20 分鐘.*舊版 aaaaaaa.*Cloudflare/);
  assert.equal(stuck.reads, 40);
  assert.ok(stuck.minutes <= 20);
  assert.match((await run(Infinity, { problem: '回應 500' })).failure!, /回應 500/);
});

test('讀版本：標記不見、格式不對、連不上都不算新版', async () => {
  const replies: Record<string, [number, string]> = { good: [200, JSON.stringify({ commit: NEW })], empty: [200, '{"commit":""}'], html: [200, '<!doctype html>'], missing: [404, ''], broken: [500, ''] };
  const server = createServer((request, response) => { const [status, body] = replies[request.url!.split('/')[1]]; response.writeHead(status).end(body); });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  assert.deepEqual(await readLive(`${site}/good`), { commit: NEW });
  for (const path of ['empty', 'html', 'missing', 'broken']) {
    const live = await readLive(`${site}/${path}`);
    assert.equal(live.commit, undefined, path);
    assert.ok(live.problem, path);
  }
  await new Promise(done => server.close(done));
  assert.ok((await readLive(site)).problem);
});

test('讀版本不會查資料庫', async () => {
  const app = await testApp();
  let queries = 0;
  for (const db of [app.db, app.central] as any[]) { const prepare = db.prepare.bind(db); db.prepare = (sql: string) => { queries += 1; return prepare(sql); }; }
  app.env.ASSETS = { fetch: async () => new Response(JSON.stringify({ commit: NEW }), { headers: { 'Content-Type': 'application/json' } }) };
  assert.equal((await app.call('GET', '/version.json')).data.commit, NEW);
  assert.equal(queries, 0);
});
