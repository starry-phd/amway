/**
 * 各平台今天還能傳幾支，網頁顯示在每個平台的開關下面。
 *
 * YouTube 沒有提供查詢剩餘額度的方法，所以每次呼叫花多少自己記（youtube-api.js 的 spent），美國太平洋時間午夜重新計算。
 * 額度屬於整個 Google Cloud 專案，所有帳號、頻道與一鍵上傳共用；用同一個專案的其他程式不會記到，真的用完時以 YouTube 的回應為準。
 * 自動作業（第二階段的自動上傳、慢慢更新舊影片）每天最多用一部分，其餘留給擁有者自己用（擁有者 2027-01-02 指定，預設一半，全部頻道與單一頻道分開設定），見 savedFor。
 * Odysee 沒有每日上限，看 LBC 還夠傳幾支。乾淨世界沒有公布。
 */
import {withDb} from './db.js';
import {HttpError, json, readJson} from './http.js';
import {nextQuotaReset} from './sync.js';
import {takeSpent} from './youtube-api.js';

/** 上傳另外算，每天 100 支；封面、播放清單、更新資訊與讀取共用 10,000 點。 */
export const LIMITS = {uploads: 100, units: 10000};
/** 自動作業每天最多用幾 %，其餘留給擁有者；0 是完全不自動用，100 是不限。擁有者在設定頁分開決定全部頻道合計，以及單一頻道。 */
const SHARE = {units: 50, uploads: 50};
const isShare = value => Number.isInteger(value) && value >= 0 && value <= 100;
/** 傳一支會用到的點數：封面 50、放進播放清單 50、讀取 1。 */
const EACH = 101;
/** Odysee 傳一支要多少 LBC：押金 0.001，加上手續費（2026-12-25 抽 20 支，平均 0.0008，說明越長越多）。 */
export const LBC_EACH = 0.0018;
const REMEMBER = 5 * 60000;

/** 額度的一天，例如 2026-12-25。 */
export const quotaDay = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles'}).format(now);

/** 把剛才的呼叫用掉的額度記下來：合計一份，這個頻道一份（名稱是 units/頻道 id，主要頻道的 id 是空的）。同時有兩個頻道在做時，頻道的那一份可能差幾十點，合計一定準。記不進去不影響上傳。 */
export async function keepSpent(env, channel = '') {
  const {full, ...spent} = takeSpent(), day = quotaDay(), rows = Object.entries(spent).filter(([, used]) => used).flatMap(([name, used]) => [[name, used], [`${name}/${channel}`, used]]);
  if (!rows.length && !full) return;
  await withDb(env, db => db.batch([
    ...rows.map(([name, used]) => db.prepare('INSERT INTO downloadstarry_quota (day, name, used) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET used = used + excluded.used').bind(day, name, used)),
    ...full ? [db.prepare('INSERT INTO downloadstarry_quota (day, name, used) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET used = MAX(used, excluded.used)').bind(day, full, LIMITS[full])] : [],
  ])).catch(error => console.error('quota not kept', error.message));
}

/** YouTube 的每個呼叫做完，就把用掉的額度記下來。 */
export const metered = (env, youtube) => new Proxy(youtube, {get: (target, name) => typeof target[name] !== 'function' ? target[name] : async (...args) => {
  try { return await target[name](...args); } finally { await keepSpent(env, args[0]?.channel); }
}});

/** 今天用掉多少（合計與各頻道），以及擁有者的規則 {all: {units, uploads}, channels: {頻道 id: {units, uploads}}}。沒有單獨設定的頻道只看合計。 */
async function usedToday(env, userId, now) {
  const {results} = await withDb(env, db => db.prepare("SELECT name, used FROM downloadstarry_quota WHERE day = ?1 UNION ALL SELECT name, value FROM downloadstarry_preferences WHERE userId = ?2 AND name = 'share'").bind(quotaDay(now), userId).all());
  const {share, ...found} = Object.fromEntries(results.map(row => [row.name, row.used])), rules = {all: SHARE, channels: {}, ...JSON.parse(share || '{}')};
  return {rules, used: (name, channel) => found[channel === undefined ? name : `${name}/${channel}`] || 0, channels: [...new Set(Object.keys(found).filter(name => name.includes('/')).map(name => name.slice(name.indexOf('/') + 1)))]};
}
/** 自動作業今天的份用完了沒。names 是要看哪幾種額度。回傳 {all, channels: {頻道 id: …}}，用完的是 {until, reason}，還能用的是 null 或沒有。 */
export async function savedFor(env, userId, names = ['units'], now = Date.now()) {
  const {rules, used} = await usedToday(env, userId, now);
  const pause = (rule, whose, channel) => {
    const name = names.find(one => rule[one] < 100 && used(one, channel) >= LIMITS[one] * rule[one] / 100);
    return name ? {until: nextQuotaReset(now), reason: rule[name] ? `${whose}自動用的${name === 'uploads' ? '上傳次數' : '點數'}今天到 ${rule[name]}% 了，其餘留給你自己用，明天自動繼續` : `你設定${whose}不自動使用 YouTube 額度`} : null;
  };
  return {all: pause(rules.all, '全部頻道'), channels: Object.fromEntries(Object.entries(rules.channels).map(([id, rule]) => [id, pause(rule, '這個頻道', id)]).filter(([, found]) => found))};
}
/** 這個頻道現在不可以自動用額度的原因，可以用是 null。budget 是 savedFor 的結果。 */
export const heldBack = ({all, channels}, channel = '') => all || channels[channel] || null;

/** {channel: 'all' 或頻道 id（主要頻道是空字串）, units, uploads}；單一頻道送 follow: true 是取消單獨設定。 */
export async function changeShare(request, env, member) {
  const {channel, units, uploads, follow = false} = await readJson(request), one = channel !== 'all';
  if (typeof channel !== 'string' || (one && !(await env.YOUTUBE.channels()).some(({id}) => id === channel))) throw new HttpError(400, '找不到這個 YouTube 頻道');
  if (!(one && follow === true) && ![units, uploads].every(isShare)) throw new HttpError(400, 'units 和 uploads 要是 0～100 的整數');
  const {rules} = await usedToday(env, member.id, Date.now());
  if (!one) rules.all = {units, uploads}; else if (follow === true) delete rules.channels[channel]; else rules.channels[channel] = {units, uploads};
  await withDb(env, db => db.prepare("INSERT INTO downloadstarry_preferences (userId, name, value) VALUES (?, 'share', ?) ON CONFLICT(userId, name) DO UPDATE SET value = excluded.value").bind(member.id, JSON.stringify(rules)).run());
  return readQuota(env, member);
}

/** 餘額要問 Odysee，記住 5 分鐘。 */
const funds = new WeakMap();
async function balanceOf(env) {
  const known = funds.get(env);
  if (known?.until > Date.now()) return known.balance;
  const balance = await env.PLATFORMS.odyseeFunds().catch(error => { console.error('Odysee balance unavailable', error.message); return null; });
  funds.set(env, {balance, until: Date.now() + REMEMBER});
  return balance;
}

export async function readQuota(env, member) {
  const now = Date.now(), [{used, rules, channels}, balance] = await Promise.all([usedToday(env, member.id, now), balanceOf(env)]), rest = name => Math.max(0, LIMITS[name] - used(name));
  const whole = name => ({used: used(name), limit: LIMITS[name]});
  return json({
    youtube: {left: Math.min(rest('uploads'), Math.floor(rest('units') / EACH)), uploads: whole('uploads'), units: whole('units'), rules, channels: Object.fromEntries(channels.map(id => [id, {units: used('units', id), uploads: used('uploads', id)}])), resetAt: nextQuotaReset(now)},
    odysee: {limit: null, balance, each: LBC_EACH, left: balance === null ? null : Math.floor(balance / LBC_EACH)},
    gjw: {limit: null},
  });
}
