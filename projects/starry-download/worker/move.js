/**
 * 從繁星共振搬家，只在搬家期間使用，確認正常後整個檔案連同 wrangler.jsonc 的兩個 services 一起刪掉。
 *
 * downloadstarry_connections 的 moved 那一筆決定用哪一邊：asked 是請排程開始搬，yes 是用自己的，其他都照舊問繁星共振。
 * 搬完會先用自己的連線實際連一次，全部成功才改成 yes；改回別的值，一分鐘內就會切回繁星共振。
 */
import {Platforms, YouTube} from './connections.js';
import {withDb} from './db.js';
import {driveAccount, googleAccess} from './google.js';
import {alertOwner} from './guard.js';
import {metered} from './quota.js';
import {save} from './vault.js';
import {myChannel} from './youtube-api.js';

const FORMER = 'https://sync.starry.phd/';
const REMEMBER = 60000;
const states = new WeakMap(), wrapped = new WeakMap();

const readState = async env => (await withDb(env, db => db.prepare("SELECT accountId FROM downloadstarry_connections WHERE provider = 'moved'").first()))?.accountId || '';
const writeState = (env, state, note = '') => withDb(env, db => db.prepare(`INSERT INTO downloadstarry_connections (provider, accountId, accountName, updatedAt) VALUES ('moved', ?, ?, ?)
  ON CONFLICT(provider) DO UPDATE SET accountId = excluded.accountId, accountName = excluded.accountName, updatedAt = excluded.updatedAt`).bind(state, note, Date.now()).run());

async function moved(env) {
  const known = states.get(env);
  if (known?.until > Date.now()) return known.own;
  const own = await readState(env) === 'yes';
  states.set(env, {own, until: Date.now() + REMEMBER});
  return own;
}

const either = (env, own, former) => new Proxy({}, {get: (_, name) => name === 'then' ? undefined : async (...args) => {
  if (!former || await moved(env)) return own[name](...args);
  return name === 'gjwLogin' ? FORMER : former[name](...args);
}});

/** 同一個 env 一直回傳同一份，其他模組用 env 當鑰匙記住的東西才有效。 */
export function withConnections(env) {
  if (!wrapped.has(env)) wrapped.set(env, {...env, YOUTUBE: either(env, metered(env, new YouTube(env)), env.YOUTUBE), PLATFORMS: either(env, new Platforms(env), env.PLATFORMS)});
  return wrapped.get(env);
}

/** 由排程呼叫。env 要用原本的，才找得到繁星共振。 */
export async function moveIn(env) {
  if (!env.PLATFORMS || await readState(env) !== 'asked') return;
  await writeState(env, 'moving'); // 失敗時不會每 5 分鐘重來一次
  const good = [], bad = [];
  const check = async (name, needed, test) => {
    const ok = await test().catch(error => { console.error('connection not moved', name, error); return false; });
    (ok ? good : bad).push(name);
    return ok || !needed;
  };
  try {
    const {google, app, rows} = await env.PLATFORMS.handover();
    await save(env, 'google-app', {access: google.secret, id: google.id});
    if (app.id) await save(env, 'gjw-app', {access: app.secret, id: app.id});
    // expiresIn 是 0：第一次使用就會用自己的憑證換一次權杖，才知道真的能獨立運作。
    for (const {provider, id, name, access, refresh} of rows) await save(env, provider, {access, refresh, id, name});

    const platforms = new Platforms(env), has = name => rows.some(({provider}) => provider === name), channels = rows.filter(({provider}) => /^youtube(:|$)/.test(provider));
    const former = new Map((await env.YOUTUBE.channels()).map(({id, connected}) => [id ? `youtube:${id}` : 'youtube', connected]));
    const results = [
      ...channels.map(({provider, id}) => check(provider, former.get(provider), async () => (await myChannel(await googleAccess(env, provider)))?.id === id)),
      ...(has('gdrive') ? [check('gdrive', true, async () => Boolean(await driveAccount(await googleAccess(env, 'gdrive'))))] : []),
      ...(has('odysee') ? [check('odysee', false, async () => (await platforms.odyseeChannels()).channels.length > 0)] : []),
      ...(has('tikhub') ? [check('tikhub', true, async () => await platforms.tikhubKey() === await env.PLATFORMS.tikhubKey())] : []),
    ];
    const ready = (await Promise.all(results)).every(Boolean);
    await writeState(env, ready ? 'yes' : 'failed', JSON.stringify({good, bad, waiting: has('gjw') ? ['gjw'] : []}));
    if (ready) states.set(env, {own: true, until: Date.now() + REMEMBER});
    else throw new Error(`not ready: ${bad.join()}`);
  } catch (error) {
    console.error('connections not moved', error);
    if (await readState(env) === 'moving') await writeState(env, 'failed', '讀不到繁星共振的資料');
    await alertOwner(env, {title: '獨立版還沒切換', body: '有連線搬移後不能用，所以繼續使用原本的方式，存檔不受影響。Claude 會處理。'}).catch(() => {});
  }
}
