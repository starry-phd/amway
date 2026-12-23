/** 每 5 分鐘的檢查，以及繁星捕手設定頁用到的功能。 */
import {judge, remember, TRIES} from './judge.js';
import {load, open, save, seal} from './store.js';
import {cycleStart, readUsage} from './usage.js';

const HOUR = 3600000;
const BLIND = 3; // 連續幾次查不到才通知
const SETTLE = 15 * 60000; // 暫停後，進行中的那一輪最多還要這麼久才會結束
const LINK = 'https://download.starry.phd/settings#cloudflare';

/** 手機通知和信件都送，有一個送到就算通知到了。擁有者有好幾個 Cloudflare 帳號，所以每次都寫明是哪一個。 */
async function tell(env, title, text) {
  const body = env.ACCOUNT_NAME ? `Cloudflare 帳號：${env.ACCOUNT_NAME}\n${text}` : text;
  const [push, mail] = await Promise.allSettled([
    env.APP.alert({title, body}),
    env.ALERT_EMAIL ? env.EMAIL.send({from: {email: 'notifications@starry.phd', name: '用量保全'}, to: env.ALERT_EMAIL, subject: title, text: `${body}\n\n看用量、恢復使用：${LINK}`}).then(() => 1) : 0,
  ]);
  for (const [name, result] of [['push', push], ['mail', mail]]) if (result.status === 'rejected') console.error(`${name} not sent`, result.reason?.code || '', result.reason?.message);
  return push.value > 0 || mail.value > 0;
}

export async function check(env, now = Date.now(), quiet = false) {
  const state = await load(env.DB), {sent = {}, status = {}, settings = {}} = state, pause = state['pause:download'] || {};
  if (!state.key) return;
  let usage;
  try {
    usage = await readUsage(env.ACCOUNT_ID, await open(env.SECRET, state.key), {now, day: settings.cycleDay, since: pause.at ? pause.at + SETTLE : pause.resumedAt});
  } catch (error) {
    console.error('usage not read', error.message);
    const failures = (status.failures || 0) + 1, last = sent.blind;
    await save(env.DB, 'status', {...status, checkedAt: now, failures, problem: error.denied ? 'key' : 'blind'});
    if (failures < BLIND || (last && now - last.at < 24 * HOUR && (last.ok || last.tries >= TRIES))) return;
    const ok = await tell(env, '用量保全看不到用量', error.denied ? 'Cloudflare 不接受用量金鑰了，請到設定頁換一把。換好之前，用量異常不會通知你。' : '一直查不到 Cloudflare 的用量，用量異常時可能不會通知你。它會繼續試。');
    await save(env.DB, 'sent', remember(sent, [{key: 'blind'}], ok, now));
    return;
  }
  const cycle = new Date(cycleStart(now, settings.cycleDay)).toISOString().slice(0, 10);
  const {due, stop} = judge(usage, {sent, cycle, now, paused: Boolean(pause.at), quiet});
  // 先停下來，再通知。上次沒通知成功的也一起補。
  const halt = stop ? {at: now, reason: stop, tries: 0} : pause.at && !pause.told && pause.tries < TRIES ? pause : null;
  if (stop) await save(env.DB, 'pause:download', halt);
  await save(env.DB, 'status', {checkedAt: now, okAt: now, failures: 0, problem: '', cycle, extra: usage.extra, items: usage.items.map(({daily, ...item}) => item)});
  const loud = due.filter(({quiet}) => !quiet);
  let ok = true;
  if (halt || loud.length) {
    const lines = [halt && `${halt.reason}，所以先自動暫停。要繼續用，請到設定頁按「恢復」。`, ...loud.map(({text}) => text)].filter(Boolean);
    ok = await tell(env, halt ? '繁星捕手已自動暫停' : loud.every(({key}) => key === 'welcome') ? '用量保全已啟動' : 'Cloudflare 用量提醒', lines.join('\n'));
  }
  // 通知的這段時間擁有者可能已經按了恢復，所以只改同一次暫停。
  if (halt) await env.DB.prepare("UPDATE starryguard_state SET value = ? WHERE name = 'pause:download' AND json_extract(value, '$.at') = ?").bind(JSON.stringify({...halt, told: ok, tries: halt.tries + 1}), halt.at).run();
  if (due.length) await save(env.DB, 'sent', remember(sent, due, ok, now));
}

export async function overview(env) {
  const {key, status = {}, settings = {}, ...rest} = await load(env.DB), pause = rest['pause:download'] || {};
  return {
    ready: Boolean(key), problem: status.problem || '', checkedAt: status.checkedAt || 0, since: status.cycle || '', cycleDay: settings.cycleDay || 1,
    extra: status.extra || 0, items: status.items || [], paused: pause.at ? {at: pause.at, reason: pause.reason} : null, account: env.ACCOUNT_ID, accountName: env.ACCOUNT_NAME || '',
  };
}

/** 先試著查一次，能用才存。回傳錯誤訊息，空字串表示成功。 */
export async function saveKey(env, key) {
  try { await readUsage(env.ACCOUNT_ID, key); } catch (error) {
    console.error('key refused', error.message);
    return error.denied ? 'Cloudflare 不接受這把金鑰。請重新建立一把，權限選「Account Analytics（帳戶分析）」的「Read（讀取）」' : 'Cloudflare 暫時查不到用量，請稍後再試';
  }
  await save(env.DB, 'key', await seal(env.SECRET, key));
  await check(env);
  return '';
}

export const resume = (env, now = Date.now()) => save(env.DB, 'pause:download', {at: 0, resumedAt: now});

export async function setCycleDay(env, cycleDay) {
  await save(env.DB, 'settings', {cycleDay});
  await check(env, Date.now(), true);
}
