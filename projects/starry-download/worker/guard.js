/**
 * 用量保全（projects/starry-guard）的這一端。保全每 5 分鐘看整個 Cloudflare 帳號的用量，
 * 異常時在 starryguard_state 寫下 pause:download，這裡看到就停止同步與所有會讀資料庫的功能；單支下載不受影響。
 */
import {HttpError, json, readJson} from './http.js';
import {notify} from './push.js';
import {OWNER_EMAIL} from './session.js';

const HOUR = 3600000;
const PAUSED = '用量異常，繁星捕手已自動暫停。請到「設定 → Cloudflare 用量」看原因，按「恢復」就能繼續';

async function read(env) {
  try {
    const {results} = await env.STARRY_ID_DB.prepare("SELECT name, value FROM starryguard_state WHERE name IN ('pause:download', 'status', 'watch')").all();
    return Object.fromEntries(results.map(({name, value}) => [name, JSON.parse(value)]));
  } catch (error) {
    if (!/no such table/.test(String(error?.message))) throw error;
    return {}; // 還沒有部署保全
  }
}

/** 沒有暫停的結果記 30 秒，不必每個請求都讀資料庫。 */
const clear = new WeakMap();
export async function requireRunning(env) {
  if (clear.get(env) > Date.now()) return;
  if ((await read(env))['pause:download']?.at) throw new HttpError(503, PAUSED, 'PAUSED');
  clear.set(env, Date.now() + 30000);
}

export const alertOwner = (env, {title, body}) => notify(env, 'LOWER(u.primaryEmail) = ?', OWNER_EMAIL, {title, body, url: '/settings#cloudflare'});

/** 排程每一輪開始前：暫停時回傳 false。保全自己超過一小時沒檢查，也通知擁有者（一天一次）。 */
export async function mayRun(env, now = Date.now()) {
  const {status, watch, 'pause:download': pause} = await read(env);
  if (status && now - status.checkedAt > HOUR && !(now - watch?.at < 24 * HOUR)) {
    await env.STARRY_ID_DB.prepare(`INSERT INTO starryguard_state (name, value, updatedAt) VALUES ('watch', ?, ?)
      ON CONFLICT(name) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`).bind(JSON.stringify({at: now}), now).run();
    await alertOwner(env, {title: '用量保全停了', body: '已經超過一小時沒有檢查 Cloudflare 的用量。用量異常時不會通知你，請找 Claude 處理。'});
  }
  return !pause?.at;
}

/** 建立金鑰的頁面，權限先選好「帳戶分析：讀取」，只能看用量，不能改任何東西。 */
const keyUrl = account => `https://dash.cloudflare.com/profile/api-tokens?${new URLSearchParams({
  permissionGroupKeys: JSON.stringify([{key: 'account_analytics', type: 'read'}]), accountId: account, zoneId: 'all', name: '繁星用量保全',
})}`;

export async function readGuard(env) {
  if (!env.GUARD) throw new HttpError(503, '用量保全還沒有部署');
  const {account, ...state} = await env.GUARD.overview();
  return json({...state, stale: state.checkedAt > 0 && Date.now() - state.checkedAt > HOUR, keyUrl: keyUrl(account)});
}

export async function changeGuard(request, env) {
  if (!env.GUARD) throw new HttpError(503, '用量保全還沒有部署');
  const body = await readJson(request);
  if (body.key !== undefined) {
    const key = String(body.key).trim().replace(/^Bearer\s+/i, '');
    if (!/^[\w-]{30,200}$/.test(key)) throw new HttpError(400, '這不像 Cloudflare 金鑰，請重新複製');
    const problem = await env.GUARD.saveKey(key);
    if (problem) throw new HttpError(400, problem);
  } else if (body.cycleDay !== undefined) {
    if (!Number.isInteger(body.cycleDay) || body.cycleDay < 1 || body.cycleDay > 31) throw new HttpError(400, '帳單日要是 1 到 31');
    await env.GUARD.setCycleDay(body.cycleDay);
  } else if (body.resume === true) await env.GUARD.resume();
  else throw new HttpError(400, '沒有要做的事');
  return readGuard(env);
}
