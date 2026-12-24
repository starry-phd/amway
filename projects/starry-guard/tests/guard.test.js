import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {afterEach, test} from 'node:test';
import {check, overview, resume, saveKey, setCycleDay} from '../worker/guard.js';
import {judge} from '../worker/judge.js';
import {cycleStart, measure} from '../worker/usage.js';
import {answer} from './sample.js';

const NOW = Date.UTC(2026, 11, 23, 16, 30), MINUTE = 60000, HOUR = 60 * MINUTE;
const TOKEN = 'cf-read-only-token-1234567890';
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function d1() {
  const db = new DatabaseSync(':memory:');
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    all: async () => ({results: db.prepare(sql).all(...values).map(row => ({...row}))}),
    run: async () => { db.prepare(sql).run(...values); },
  });
  return {prepare: sql => statement(sql), rows: () => Object.fromEntries(db.prepare('SELECT name, value FROM starryguard_state').all().map(({name, value}) => [name, value]))};
}

async function setup(first = {}) {
  const told = [], mails = [], asked = [], use = {now: first};
  globalThis.fetch = async (url, {headers, body}) => {
    asked.push(JSON.parse(body).variables);
    assert.equal(url, 'https://api.cloudflare.com/client/v4/graphql');
    if (use.now === 'down') return new Response('oops', {status: 502});
    if (use.now === 'denied' || headers.Authorization !== `Bearer ${TOKEN}`) return Response.json({data: null, errors: [{message: 'Authentication error'}]}, {status: 403});
    return Response.json({data: {viewer: {accounts: [answer(use.now)]}}});
  };
  const env = {DB: d1(), SECRET: 's'.repeat(40), ACCOUNT_ID: 'account', ACCOUNT_NAME: 'mine@example.com', ALERT_EMAIL: 'me@example.com',
    APP: {alert: async message => { if (use.pushFails) throw new Error('old version'); told.push(message); return 1; }}, EMAIL: {send: async mail => { if (use.mailFails) throw new Error('no'); mails.push(mail); }}};
  const at = async (minutes, now) => { if (now !== undefined) use.now = now; await check(env, NOW + minutes * MINUTE); };
  await check(env, NOW); // 還沒有金鑰，什麼都不做
  assert.equal(asked.length, 0);
  assert.deepEqual([(await overview(env)).ready, told.length], [false, 0]);
  return {env, told, mails, asked, use, at, pause: async () => (await overview(env)).paused};
}

/** 直接存好金鑰並做完第一次檢查。 */
async function running(first) {
  const kit = await setup(first), {now} = Date;
  Date.now = () => NOW;
  try { assert.equal(await saveKey(kit.env, TOKEN), ''); } finally { Date.now = now; }
  return kit;
}

test('the numbers match the bill worked out by hand', async () => {
  const {env, told, mails} = await running();
  const {ready, extra, items, since, paused} = await overview(env), item = id => items.find(entry => entry.id === id);
  assert.deepEqual([ready, since, paused], [true, '2026-12-01', null]);
  assert.equal(extra.toFixed(3), '0.256'); // 影片處理的記憶體與磁碟超過一點點
  assert.equal(item('d1Read').share.toFixed(3), '0.395');
  assert.equal(item('d1Size').used, 7.5e7);
  assert.equal(item('r2Write').used, 883); // 刪除不收費，也不算寫入
  assert.equal(item('r2Read').used, 15401);
  assert.equal(item('ai').used, 30);
  assert.deepEqual(told.map(({title}) => title), ['用量保全已啟動']); // 已經超過的項目不會一口氣全部通知
  assert.equal((await overview(env)).accountName, 'mine@example.com');
  assert.match(told[0].body, /^Cloudflare 帳號：mine@example\.com\n.*US\$0\.26（約 NT\$8）/);
  assert.match(mails[0].text, /settings#cloudflare/);
});

test('the key is checked first and never stored in plain text', async () => {
  const {env} = await setup();
  assert.match(await saveKey(env, 'wrong-key-000000000000'), /Account Analytics/);
  assert.equal((await overview(env)).ready, false);
  assert.equal(await saveKey(env, TOKEN), '');
  assert.equal(JSON.stringify(env.DB.rows()).includes(TOKEN), false);
  assert.equal(JSON.stringify(await overview(env)).includes(TOKEN), false);
});

test('saving the key works on a brand new database', async () => {
  const {env} = await setup();
  env.DB = d1();
  assert.equal(await saveKey(env, TOKEN), '');
  assert.equal((await overview(env)).ready, true);
});

test('an item the key may not read is left out, not the whole key', async () => {
  const {env} = await setup(), full = globalThis.fetch, asked = [];
  globalThis.fetch = async (url, options) => {
    const {query} = JSON.parse(options.body), bad = ['build', 'aiHour'].filter(name => query.includes(`  ${name}: `));
    asked.push(query);
    if (!bad.length) return full(url, options);
    return Response.json({data: null, errors: [{message: 'account does not have access to the path', path: ['viewer', 'accounts', '0', bad[0]]}]});
  };
  assert.equal(await saveKey(env, TOKEN), '');
  assert.equal(asked.slice(0, 3).filter(query => query.includes('d1Hour')).length, 3);
  const {items, extra} = await overview(env);
  assert.deepEqual(items.filter(({unknown}) => unknown).map(({id}) => id), ['build']);
  assert.equal(extra.toFixed(3), '0.256');
  globalThis.fetch = async () => Response.json({data: null, errors: [{message: 'does not have access', path: ['viewer', 'accounts', '0', 'queries']}]});
  assert.match(await saveKey(env, TOKEN), /不接受/); // 看不到資料庫用量的金鑰沒有用
});

test('a repeat of 2026-12-23 is stopped within one check', async () => {
  const {told, at, pause, env} = await running();
  await at(5, {hour: 9e7}); // 12:00 那時的速度：先提醒
  assert.match(told.at(-1).body, /資料庫讀取.*主要是繁星捕手/);
  assert.equal(await pause(), null);
  await at(10, {hour: 9e7});
  assert.equal(told.length, 2); // 同一件事六小時內不重複
  await at(15, {hour: 2.1e8}); // 16:00 之後的速度：馬上停
  assert.match((await pause()).reason, /2\.1 億列/);
  assert.deepEqual([told.length, told.at(-1).title], [3, '繁星捕手已自動暫停']);
  await at(20, {hour: 2.4e8, own: 0});
  assert.equal(told.length, 3); // 前一小時的用量還在，不再吵
  await at(40, {hour: 3e8, own: 5e7});
  assert.match(told.at(-1).body, /沒有真的停下來/);
  await resume(env, NOW + 41 * MINUTE);
  await at(45, {hour: 3e8, own: 1e6}); // 恢復後只看恢復以後的用量
  assert.equal(await pause(), null);
});

test('only usage after resuming counts', async () => {
  const {env, asked, at} = await running();
  await resume(env, NOW + 10 * MINUTE);
  await at(30, {});
  assert.equal(asked.at(-1).since, new Date(NOW + 10 * MINUTE).toISOString());
  assert.equal(asked.at(-1).hour, new Date(NOW - 30 * MINUTE).toISOString());
  await at(200, {});
  assert.equal(asked.at(-1).since, new Date(NOW + 140 * MINUTE).toISOString());
});

test('heavy use by another app warns but does not stop the downloader', async () => {
  const {told, at, pause} = await running();
  await at(5, {hour: 3e8, own: 1e6});
  assert.doesNotMatch(told.at(-1).body, /繁星捕手/);
  assert.equal(await pause(), null);
  await at(5 + 6 * 60, {hour: 3e8, own: 1e6});
  assert.equal(told.length, 3);
});

test('a busy hour says plainly whether there is anything to pay', () => {
  // 2026-12-24 的實際情形：這期傳出 196 GB、最近一小時 18.55 GB，免費額度是 500 GB。
  const text = used => {
    const data = answer();
    data.box[0].sum.txBytes = used;
    data.boxHour[0].sum.txBytes = 18.55e9;
    return judge(measure(data, NOW), {sent: {welcome: {at: 0, ok: true}}, cycle: '2026-12-01', now: NOW}).due.find(({key}) => key === 'rate:boxOut').text;
  };
  assert.equal(text(196e9), '「影片處理（傳出）」最近一小時用得特別多。目前還不用多付錢：這期的免費額度用了 39%，照這個速度大約 16 小時後會用完。用完以後，一天大約要多付 US$22.26（約 NT$735）。');
  assert.match(text(0), /大約 1 天後會用完/);
  assert.equal(text(501e9), '「影片處理（傳出）」最近一小時用得特別多。免費額度已經用完，照這個速度，一天會多收 US$22.26（約 NT$735）。');
});

test('quota steps are told once per bill', async () => {
  const {told, at, pause, env} = await running();
  await at(5, {reads: 2.01e10});
  assert.match(told.at(-1).body, /「資料庫讀取」這期的額度已經用了 80%/);
  await at(10, {reads: 2.02e10});
  assert.equal(told.length, 2);
  await at(15, {reads: 2.3e10, hour: 2e6}); // 快用完，繁星捕手還在用：停
  assert.match((await pause()).reason, /已經用了 92%/);
  await resume(env, NOW + 16 * MINUTE);
  await at(20, {reads: 2.31e10, hour: 2e6});
  assert.equal(await pause(), null); // 擁有者按了恢復，這一級就不再停
  await at(25, {reads: 2.51e10, hour: 2e6});
  assert.match((await pause()).reason, /100%/);
});

test('extra cost stops at US$3 and again at US$5', async () => {
  const {told, at, pause, env} = await running();
  const spent = dollars => ({memory: (25 * 3600 + dollars / 0.0000025) * 2 ** 30, disk: 0});
  await at(5, spent(1.2));
  assert.match(told.at(-1).body, /額外費用已經到 US\$1\.20/);
  await at(10, spent(3.1));
  assert.match((await pause()).reason, /US\$3\.10/);
  await resume(env, NOW + 11 * MINUTE);
  await at(15, spent(4));
  assert.equal(await pause(), null);
  await at(20, spent(5.1));
  assert.match((await pause()).reason, /US\$5\.10/);
});

test('mail still arrives when the downloader is broken, and failed notices are retried', async () => {
  const {told, mails, use, at, env} = await running();
  use.pushFails = true;
  await at(5, {hour: 5e8});
  assert.deepEqual([told.length, mails.at(-1).subject, mails.at(-1).to], [1, '繁星捕手已自動暫停', 'me@example.com']);
  use.mailFails = true;
  await resume(env, NOW + 6 * MINUTE);
  await at(10, {hour: 5e8});
  use.pushFails = use.mailFails = false;
  await at(15, {hour: 5e8, own: 0});
  assert.deepEqual([told.length, told.at(-1).title], [2, '繁星捕手已自動暫停']);
  await at(20, {hour: 5e8, own: 0});
  assert.equal(told.length, 2);
});

test('a notice nobody can receive is given up after three tries', async () => {
  const {use, at} = await running();
  let tries = 0;
  use.pushFails = use.mailFails = true;
  const {error} = console;
  console.error = (message = '') => { tries += String(message).startsWith('push'); };
  try { for (let minute = 5; minute <= 60; minute += 5) await at(minute, {hour: 9e7}); } finally { console.error = error; }
  assert.equal(tries, 3);
});

test('losing sight of the usage is reported once a day', async () => {
  const {told, at, env} = await running();
  await at(5, 'down');
  await at(10, 'down');
  assert.equal(told.length, 1);
  await at(15, 'down');
  assert.equal(told.at(-1).title, '用量保全看不到用量');
  assert.deepEqual([(await overview(env)).problem, (await overview(env)).items.length > 0], ['blind', true]);
  await at(20, 'denied');
  assert.equal((await overview(env)).problem, 'key');
  assert.equal(told.length, 2);
  await at(25, {});
  assert.equal((await overview(env)).problem, '');
});

test('bills can start on any day of the month', async () => {
  const day = time => new Date(time).toISOString().slice(0, 10);
  assert.equal(day(cycleStart(NOW, 1)), '2026-12-01');
  assert.equal(day(cycleStart(NOW, 23)), '2026-12-23');
  assert.equal(day(cycleStart(NOW, 24)), '2026-11-24');
  assert.equal(day(cycleStart(Date.UTC(2027, 2, 5), 31)), '2027-02-28');
  assert.equal(day(cycleStart(Date.UTC(2027, 0, 5), 9)), '2026-12-09');
  const {env, asked, told} = await running();
  await setCycleDay(env, 9);
  assert.equal(told.length, 1); // 改設定時不會把已經超過的項目重新通知一遍
  assert.equal((await overview(env)).cycleDay, 9);
  assert.match(asked.at(-1).day, /-09$/);
});
