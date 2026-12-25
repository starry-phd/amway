/**
 * 各平台今天還能傳幾支，網頁顯示在每個平台的開關下面。
 *
 * YouTube 沒有提供查詢剩餘額度的方法，所以每次呼叫花多少自己記（youtube-api.js 的 spent），美國太平洋時間午夜重新計算。
 * 額度屬於整個 Google Cloud 專案，所有帳號、頻道與一鍵上傳共用；用同一個專案的其他程式不會記到，真的用完時以 YouTube 的回應為準。
 * Odysee 沒有每日上限，看 LBC 還夠傳幾支。乾淨世界沒有公布。
 */
import {withDb} from './db.js';
import {json} from './http.js';
import {nextQuotaReset} from './sync.js';
import {takeSpent} from './youtube-api.js';

/** 上傳另外算，每天 100 支；封面、播放清單、更新資訊與讀取共用 10,000 點。 */
export const LIMITS = {uploads: 100, units: 10000};
/** 傳一支會用到的點數：封面 50、放進播放清單 50、讀取 1。 */
const EACH = 101;
/** Odysee 傳一支要多少 LBC：押金 0.001，加上手續費（2026-12-25 抽 20 支，平均 0.0008，說明越長越多）。 */
export const LBC_EACH = 0.0018;
const REMEMBER = 5 * 60000;

/** 額度的一天，例如 2026-12-25。 */
export const quotaDay = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles'}).format(now);

/** 把剛才的呼叫用掉的額度記下來。記不進去不影響上傳。 */
export async function keepSpent(env) {
  const {full, ...spent} = takeSpent(), day = quotaDay(), rows = Object.entries(spent).filter(([, used]) => used);
  if (!rows.length && !full) return;
  await withDb(env, db => db.batch([
    ...rows.map(([name, used]) => db.prepare('INSERT INTO downloadstarry_quota (day, name, used) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET used = used + excluded.used').bind(day, name, used)),
    ...full ? [db.prepare('INSERT INTO downloadstarry_quota (day, name, used) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET used = MAX(used, excluded.used)').bind(day, full, LIMITS[full])] : [],
  ])).catch(error => console.error('quota not kept', error.message));
}

/** YouTube 的每個呼叫做完，就把用掉的額度記下來。 */
export const metered = (env, youtube) => new Proxy(youtube, {get: (target, name) => typeof target[name] !== 'function' ? target[name] : async (...args) => {
  try { return await target[name](...args); } finally { await keepSpent(env); }
}});

/** 餘額要問 Odysee，記住 5 分鐘。 */
const funds = new WeakMap();
async function balanceOf(env) {
  const known = funds.get(env);
  if (known?.until > Date.now()) return known.balance;
  const balance = await env.PLATFORMS.odyseeFunds().catch(error => { console.error('Odysee balance unavailable', error.message); return null; });
  funds.set(env, {balance, until: Date.now() + REMEMBER});
  return balance;
}

export async function readQuota(env) {
  const now = Date.now(), [{results}, balance] = await Promise.all([withDb(env, db => db.prepare('SELECT name, used FROM downloadstarry_quota WHERE day = ?').bind(quotaDay(now)).all()), balanceOf(env)]);
  const used = {uploads: 0, units: 0, ...Object.fromEntries(results.map(row => [row.name, row.used]))}, rest = name => Math.max(0, LIMITS[name] - used[name]);
  return json({
    youtube: {left: Math.min(rest('uploads'), Math.floor(rest('units') / EACH)), uploads: {used: used.uploads, limit: LIMITS.uploads}, units: {used: used.units, limit: LIMITS.units}, resetAt: nextQuotaReset(now)},
    odysee: {limit: null, balance, each: LBC_EACH, left: balance === null ? null : Math.floor(balance / LBC_EACH)},
    gjw: {limit: null},
  });
}
