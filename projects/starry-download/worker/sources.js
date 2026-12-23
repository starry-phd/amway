/** 設定頁「微信自動同步」的管理功能。實際的同步在 sync.js，由排程執行。 */
import {TRIES} from './backup.js';
import {withDb} from './db.js';
import {renameHome} from './drive.js';
import {HttpError, json, readJson} from './http.js';
import {odyseeChannels} from './platforms.js';
import {changePrivacy, describePrivacy, requireSettled} from './privacy.js';
import {ALL, batchOf, DEFAULTS, homeOf, included, kept, listTitle, short, tick, unsaved} from './sync.js';
import * as tikhub from './tikhub.js';
import {cleanChannel} from './youtube.js';
import {payer} from './usage.js';
import {linksOf} from './videos.js';

/** 估計雲端硬碟要多少空間：安利 1,906 支影片實際提供的檔案，平均每秒約 150 KB。 */
const BYTES_PER_SECOND = 150000;

const text = (value, limit) => Array.from(String(value ?? '').replace(/[<>\s]+/g, ' ').trim()).slice(0, limit).join('');
const within = (value, low, high, otherwise) => Number.isFinite(Number(value)) && value !== '' && value !== null ? Math.min(high, Math.max(low, Math.round(Number(value)))) : otherwise;

export function cleanSettings(input, current = DEFAULTS) {
  const next = {...DEFAULTS, ...current};
  if (input.prefix !== undefined) next.prefix = text(input.prefix, 60);
  if (['private', 'unlisted', 'public'].includes(input.privacy)) next.privacy = input.privacy;
  if (Array.isArray(input.targets)) next.targets = ALL.filter(name => input.targets.includes(name));
  if (typeof input.odyseeChannel === 'string') next.odyseeChannel = input.odyseeChannel.trim().slice(0, 64);
  if (input.youtubeChannel !== undefined) next.youtubeChannel = cleanChannel(input.youtubeChannel);
  if (['new', 'old'].includes(input.order)) next.order = input.order;
  if (Array.isArray(input.batches)) next.batches = input.batches.slice(0, 20).map(batch => ({list: /^[\w-]{1,64}$/.test(batch?.list ?? '') ? String(batch.list) : '', seconds: within(batch?.seconds ?? 0, 0, 36000, 0)}));
  if (typeof input.loose === 'boolean') next.loose = input.loose;
  if (typeof input.lists === 'boolean') next.lists = input.lists;
  if (typeof input.backup === 'boolean') next.backup = input.backup;
  if (input.driveFolder !== undefined) next.driveFolder = text(input.driveFolder, 60);
  if (typeof input.driveLists === 'boolean') next.driveLists = input.driveLists;
  const perDay = input.perDay ?? next.perDay; // YouTube 每天最多接受 100 支，留一些給手動上傳；0 是不限，傳到 YouTube 說額度用完為止
  next.perDay = perDay === 0 || perDay === '0' ? 0 : within(perDay, 1, 80, next.perDay);
  next.hours = within(input.hours ?? next.hours, 1, 48, next.hours);
  next.skipSeconds = within(input.skipSeconds ?? next.skipSeconds, 0, 3600, next.skipSeconds);
  return next;
}

async function checked(env, settings, before = DEFAULTS) {
  if (!settings.targets.length) throw new HttpError(400, '至少要選一個平台');
  if (settings.odyseeChannel && settings.odyseeChannel !== before.odyseeChannel) {
    const {channels} = await (await odyseeChannels(env)).json();
    if (!channels.some(({id}) => id === settings.odyseeChannel)) throw new HttpError(400, '找不到這個 Odysee 頻道');
  }
  if (settings.youtubeChannel && settings.youtubeChannel !== before.youtubeChannel && !(await env.YOUTUBE.channels()).some(({id}) => id === settings.youtubeChannel)) {
    throw new HttpError(400, '找不到這個 YouTube 頻道，請先加入');
  }
  return settings;
}

const explain = error => { throw error instanceof tikhub.TikhubError ? new HttpError(error.status === 401 ? 400 : 502, error.message) : error; };

async function tikhubKey(env) {
  const key = await env.PLATFORMS?.tikhubKey();
  if (!key) throw new HttpError(400, '請先貼上 TikHub 金鑰');
  return key;
}

export async function readKey(env) {
  const key = await env.PLATFORMS?.tikhubKey();
  if (!key) return json({connected: false, balance: null});
  return json({connected: true, balance: await tikhub.balance(key).catch(explain)});
}

export async function saveKey(request, env) {
  if (!env.PLATFORMS) throw new HttpError(503, '尚未連接繁星共振');
  const key = String((await readJson(request)).key ?? '').trim().replace(/^Bearer\s+/i, '');
  if (!/^[\x21-\x7e]{16,300}$/.test(key)) throw new HttpError(400, '這不像 TikHub 金鑰，請到 TikHub 後台重新複製');
  const balance = await tikhub.balance(key).catch(explain);
  await env.PLATFORMS.saveTikhub({key});
  await withDb(env, db => db.prepare('UPDATE downloadstarry_sync_sources SET holdUntil = 0, error = \'\'').run());
  return json({connected: true, balance});
}

export async function removeKey(env) {
  await env.PLATFORMS?.removeTikhub();
  return json({connected: false, balance: null});
}

const owned = async (env, member, id) => {
  const row = await withDb(env, db => db.prepare('SELECT * FROM downloadstarry_sync_sources WHERE id = ? AND userId = ?').bind(id, member.id).first());
  if (!row) throw new HttpError(404, '找不到這個同步帳號');
  return row;
};

async function describe(env, row, now = Date.now()) {
  const settings = {...DEFAULTS, ...JSON.parse(row.settings)}, state = JSON.parse(row.state);
  const has = (name, field) => `SUM(json_extract(v.done, '$.${name}.${field}') IS NOT NULL)`;
  const [counts, lists, recent, shorts, full, saved, rest, drive, batches] = await withDb(env, db => db.batch([
    db.prepare(`
      SELECT COUNT(*) AS total, SUM(v.status = 'done') AS done, SUM(v.status IN ('waiting', 'working')) AS waiting, SUM(v.status = 'failed') AS failed,
        SUM(v.uploadedAt > ?) AS today,
        ${settings.targets.map(name => `${has(name, 'id')} + ${has(name, 'before')} - SUM(json_extract(v.done, '$.${name}.id') IS NOT NULL AND json_extract(v.done, '$.${name}.before') IS NOT NULL) AS ${name}_done, ${has(name, 'final')} AS ${name}_failed`).join(', ')}
      FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped' AND ${included(settings)}
    `).bind(now - 86400000, row.id),
    db.prepare(`
      SELECT l.*, (SELECT COUNT(*) FROM downloadstarry_sync_members m JOIN downloadstarry_sync_videos v ON v.sourceId = m.sourceId AND v.videoId = m.videoId
        WHERE m.sourceId = l.sourceId AND m.listId = l.listId AND v.status = 'done' AND NOT ${short(settings)}) AS done,
        (SELECT COUNT(*) FROM downloadstarry_sync_members m JOIN downloadstarry_sync_videos v ON v.sourceId = m.sourceId AND v.videoId = m.videoId
        WHERE m.sourceId = l.sourceId AND m.listId = l.listId AND ${short(settings)}) AS short
      FROM downloadstarry_sync_lists l WHERE l.sourceId = ? ORDER BY l.position, l.name
    `).bind(row.id),
    db.prepare(`
      SELECT videoId, title, status, error, done, publishedAt, updatedAt FROM downloadstarry_sync_videos v
      WHERE sourceId = ? AND (uploadedAt > 0 OR status IN ('failed', 'working')) ORDER BY status = 'working' DESC, updatedAt DESC LIMIT 20
    `).bind(row.id),
    db.prepare(`SELECT COUNT(*) AS short FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND ${short(settings)}`).bind(row.id),
    // 一天的數量傳滿時，最早那一支滿 24 小時後才會繼續。
    db.prepare('SELECT uploadedAt FROM downloadstarry_sync_videos WHERE sourceId = ? AND fresh = 0 AND uploadedAt > ? ORDER BY uploadedAt DESC LIMIT 1 OFFSET ?').bind(row.id, now - 86400000, Math.max(0, settings.perDay - 1)),
    // 剛開始備份還不到一小時，要照實際花的時間換算，否則估計的時間會長好幾倍。
    db.prepare(`
      SELECT SUM(fileId != '' AND savedAt > ?1) * 3600000 / MAX(600000, ?2 - MIN(CASE WHEN fileId != '' AND savedAt > ?1 THEN savedAt END)) AS hourly, SUM(fileId = '' AND tries >= ?3) AS lost
      FROM downloadstarry_sync_files WHERE sourceId = ?4
    `).bind(now - 3600000, now, TRIES, row.id),
    db.prepare(`SELECT COUNT(*) AS rest ${unsaved(settings)}`).bind(row.id),
    db.prepare(`
      SELECT COUNT(*) AS total, ${has('gdrive', 'id')} AS done, ${has('gdrive', 'final')} AS failed,
        SUM(CASE WHEN v.status IN ('waiting', 'working') AND json_extract(v.done, '$.gdrive.id') IS NULL THEN v.duration ELSE 0 END) AS seconds
      FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped' AND ${kept(settings)}
    `).bind(row.id),
    ...settings.batches.length ? [db.prepare(`
      SELECT ${batchOf(settings)} AS batch, COUNT(*) AS total, SUM(v.status = 'done') AS done, SUM(json_extract(v.done, '$.gdrive.id') IS NOT NULL) AS saved
      FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped' AND ${included(settings)} GROUP BY 1
    `).bind(row.id)] : [],
  ]));
  const number = Object.fromEntries(Object.entries({...counts.results[0], ...shorts.results[0], ...saved.results[0], ...rest.results[0]}).map(([name, value]) => [name, Number(value) || 0]));
  const count = Object.fromEntries(['total', 'done', 'waiting', 'failed', 'today', 'short'].map(name => [name, number[name]]));
  const saving = row.status === 'active' && settings.backup && settings.targets.includes('gdrive') && state.connected?.includes('gdrive') && !(state.pauses?.gdrive?.until > now);
  const running = row.leaseUntil > now, stuck = kind => state.stuck?.[kind]?.until > now && state.stuck[kind];
  return {
    id: row.id, channelId: row.channelId, name: row.name, status: row.status, settings, error: row.error || stuck('upload').reason || '', checkedAt: row.checkedAt, nextAt: row.nextAt,
    news: (state.news || []).filter(({at}) => at > now - 30 * 86400000), indexed: Boolean(state.indexed), reading: Boolean(state.phase) || !state.indexed || !state.listed, count, bytes: (Number(drive.results[0].seconds) || 0) * BYTES_PER_SECOND,
    running, now: running && state.now || null, resumeAt: settings.perDay && full.results[0] ? full.results[0].uploadedAt + 86400000 : 0,
    platforms: Object.fromEntries(settings.targets.map(name => [name, name === 'gdrive'
      ? {total: drive.results[0].total, done: Number(drive.results[0].done) || 0, failed: Number(drive.results[0].failed) || 0}
      : {total: count.total, done: number[`${name}_done`], failed: number[`${name}_failed`]}])),
    folder: state.folder && settings.targets.includes('gdrive') ? {name: homeOf(settings), url: `https://drive.google.com/drive/folders/${state.folder.id}`} : null,
    batches: settings.batches.length ? [...settings.batches, null].map((_, index) => {
      const {total = 0, done = 0, saved = 0} = batches.results.find(({batch}) => batch === index) || {};
      return {total, done, saved};
    }) : [],
    backup: {left: saving && !stuck('backup') ? number.rest : 0, hourly: number.hourly, lost: number.lost},
    pauses: [...Object.entries(state.pauses || {}).filter(([, pause]) => pause.until > now).map(([platform, pause]) => ({platform, ...pause})), ...(stuck('backup') ? [{platform: 'gdrive', ...stuck('backup')}] : [])],
    privacy: await describePrivacy(env, row.id, now),
    lists: lists.results.map(list => ({id: list.listId, name: list.name, title: listTitle(settings, list), total: Math.max(0, list.total - list.short), done: list.done, enabled: Boolean(list.enabled), made: Boolean(list.youtubeId)})),
    recent: recent.results.map(video => {
      const states = Object.entries(JSON.parse(video.done));
      return {
        id: video.videoId, title: video.title, status: video.status, error: video.error, updatedAt: video.updatedAt,
        links: linksOf(video.done),
        notes: states.filter(([, item]) => item.note).map(([, item]) => item.note),
      };
    }),
  };
}

export async function readSources(env, member) {
  const [{results}, key] = await Promise.all([
    withDb(env, db => db.prepare('SELECT * FROM downloadstarry_sync_sources WHERE userId = ? ORDER BY createdAt').bind(member.id).all()),
    env.PLATFORMS?.tikhubKey(),
  ]);
  return json({connected: Boolean(key), sources: await Promise.all(results.map(row => describe(env, row)))});
}

const answer = async (env, member, id) => json(await describe(env, await owned(env, member, id)));
export const readSource = answer;

/** 按下按鈕後馬上先讀一點清單，畫面才有反應；其餘由排程接手。 */
const kick = (env, ctx, id) => ctx.waitUntil(tick(env, ctx, {budget: 12000, lease: 60000, only: id, upload: false}).catch(error => console.error('sync kick failed', error)));

export async function addSource(request, env, ctx, member) {
  const input = await readJson(request);
  const given = String(input.channelId ?? '').trim();
  const share = given.match(/weixin\.qq\.com\/sph\/[A-Za-z0-9]+/)?.[0];
  const channelId = share ? `https://${share}` : given;
  if (!share && !/^sph[A-Za-z0-9_-]{6,40}$/.test(given)) throw new HttpError(400, '請貼上這個帳號任何一支影片的分享連結（https://weixin.qq.com/sph/…）');
  const settings = await checked(env, cleanSettings(input));
  const key = await tikhubKey(env);
  const {results} = await withDb(env, db => db.prepare('SELECT id FROM downloadstarry_sync_sources WHERE userId = ? AND channelId = ?').bind(member.id, channelId).all());
  if (results.length) throw new HttpError(409, '這個帳號已經加入了');
  const found = await tikhub.account(payer(env, key, 'add'), channelId).catch(explain);
  if (!found) throw new HttpError(404, share ? '讀不到這支影片的帳號，請換這個帳號的另一支影片' : 'TikHub 用 ID 查不到這個帳號，請改貼這個帳號任何一支影片的分享連結');
  // 同一個帳號可能用不同的影片或 ID 加入。
  if (await env.STARRY_ID_DB.prepare('SELECT 1 FROM downloadstarry_sync_sources WHERE userId = ? AND username = ?').bind(member.id, found.username).first()) throw new HttpError(409, '這個帳號已經加入了');
  const id = crypto.randomUUID();
  await env.STARRY_ID_DB.prepare('INSERT INTO downloadstarry_sync_sources (id, userId, channelId, username, name, status, settings, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, member.id, channelId, found.username, text(found.name, 100), 'new', JSON.stringify(settings), Date.now()).run();
  kick(env, ctx, id);
  return answer(env, member, id);
}

const ACTIONS = {
  start: "status = 'active', holdUntil = 0, error = '', state = json_remove(state, '$.stuck')",
  pause: "status = 'paused'",
  resume: "holdUntil = 0, error = '', state = json_remove(state, '$.pauses', '$.stuck', '$.connectedAt')", // 馬上再試，不查詢 TikHub
  check: "nextAt = 0, holdUntil = 0, error = '', state = json_remove(state, '$.pauses', '$.stuck', '$.connectedAt', '$.listedAt')",
};

/** 換了雲端硬碟的資料夾名稱，就把現有的資料夾改名。別的帳號也在用的資料夾不改。 */
async function moveFolder(env, member, row, before, settings) {
  const from = homeOf(before), to = homeOf(settings);
  if (from === to || !JSON.parse(row.state).connected?.includes('gdrive')) return;
  const {results} = await env.STARRY_ID_DB.prepare('SELECT settings FROM downloadstarry_sync_sources WHERE userId = ? AND id <> ?').bind(member.id, row.id).all();
  if (results.some(other => homeOf({...DEFAULTS, ...JSON.parse(other.settings)}) === from)) return;
  try { await renameHome(env, from, to); } catch (error) {
    console.error('folder not renamed', error);
    throw new HttpError(502, '暫時改不了 Google 雲端硬碟的資料夾名稱，請稍後再試');
  }
}

export async function changeSource(request, env, ctx, member, id) {
  const row = await owned(env, member, id);
  const input = await readJson(request);
  const db = env.STARRY_ID_DB;
  if (input.settings) {
    const before = JSON.parse(row.settings);
    const settings = await checked(env, cleanSettings(input.settings, before), before);
    // 換了平台或頻道，下一輪就重新確認有哪些影片要補傳。
    await moveFolder(env, member, row, {...DEFAULTS, ...before}, settings);
    const moved = settings.youtubeChannel !== (before.youtubeChannel || ''); // 額度與授權是各頻道分開的
    await db.prepare(`UPDATE downloadstarry_sync_sources SET settings = ?, state = json_remove(state, '$.connectedAt'${moved ? ", '$.pauses.youtube'" : ''}) WHERE id = ?`).bind(JSON.stringify(settings), id).run();
  }
  if (input.action === 'retry') {
    // 只清掉失敗的平台，已經傳好的保留。
    const {results} = await db.prepare("SELECT videoId, done FROM downloadstarry_sync_videos WHERE sourceId = ? AND status = 'failed'").bind(id).all();
    for (let start = 0; start < results.length; start += 50) {
      await db.batch(results.slice(start, start + 50).map(video => db.prepare("UPDATE downloadstarry_sync_videos SET status = 'waiting', tries = 0, nextAt = 0, error = '', done = ? WHERE sourceId = ? AND videoId = ?")
        .bind(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(video.done)).filter(([, state]) => !state.error))), id, video.videoId)));
    }
  } else if (input.action) {
    if (!Object.hasOwn(ACTIONS, input.action)) throw new HttpError(400, '不支援的操作');
    if (input.action === 'start') await requireSettled(env, id);
    await db.prepare(`UPDATE downloadstarry_sync_sources SET ${ACTIONS[input.action]} WHERE id = ?`).bind(id).run();
    if (input.action === 'check' && row.status === 'active') kick(env, ctx, id);
  }
  return answer(env, member, id);
}

/** 全部改成私人、恢復，或停止。規則見 privacy.js。 */
export async function changeSourcePrivacy(request, env, ctx, member, id) {
  await changePrivacy(request, env, member, id);
  kick(env, ctx, id);
  return answer(env, member, id);
}

export async function changeLists(request, env, member, id) {
  const row = await owned(env, member, id);
  const {changes} = await readJson(request);
  if (!Array.isArray(changes) || !changes.length || changes.length > 200) throw new HttpError(400, '資料格式不正確');
  const db = env.STARRY_ID_DB, settings = {...DEFAULTS, ...JSON.parse(row.settings)};
  for (const change of changes) {
    const list = await db.prepare('SELECT * FROM downloadstarry_sync_lists WHERE sourceId = ? AND listId = ?').bind(id, String(change.id)).first();
    if (!list) throw new HttpError(404, '找不到這個合集');
    if (typeof change.enabled === 'boolean') {
      await db.batch([
        db.prepare('UPDATE downloadstarry_sync_lists SET enabled = ? WHERE sourceId = ? AND listId = ?').bind(Number(change.enabled), id, list.listId),
        // 重新勾選時，已經上傳過的影片也要補進這份清單。
        ...(change.enabled && !list.enabled ? [db.prepare(`UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0 WHERE sourceId = ? AND status = 'done'
          AND videoId IN (SELECT videoId FROM downloadstarry_sync_members WHERE sourceId = ? AND listId = ?)`).bind(id, id, list.listId)] : []),
      ]);
    }
    if (typeof change.title === 'string') {
      if (list.youtubeId) throw new HttpError(409, '這份播放清單已經建立，要改名請直接到 YouTube 改');
      const title = text(change.title, 150);
      await db.prepare('UPDATE downloadstarry_sync_lists SET title = ? WHERE sourceId = ? AND listId = ?')
        .bind(title === listTitle(settings, {...list, title: ''}) ? '' : title, id, list.listId).run();
    }
  }
  return answer(env, member, id);
}

/** 只移除同步設定與進度；已經上傳的影片和播放清單都不會動。 */
export async function removeSource(env, member, id) {
  await owned(env, member, id);
  await withDb(env, db => db.batch([
    ...['videos', 'members', 'lists', 'links', 'files', 'raw'].map(name => db.prepare(`DELETE FROM downloadstarry_sync_${name} WHERE sourceId = ?`).bind(id)),
    db.prepare('DELETE FROM downloadstarry_sync_changes WHERE sourceId = ?').bind(id),
    db.prepare('DELETE FROM downloadstarry_sync_sources WHERE id = ?').bind(id),
  ]));
  return json({ok: true});
}
