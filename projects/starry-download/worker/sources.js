/** 「微信帳號」頁的管理功能。實際的同步在 sync.js，由排程執行。 */
import {cleanExtras, cleanFields, cleanFixed} from '../web/js/fields.js';
import {KEPT, REFUSED, TRIES} from './backup.js';
import {LIMIT as REFETCH, refetch, refetchLower} from './refetch.js';
import {withDb} from './db.js';
import {readDriveThumb, renameFolder} from './drive.js';
import {readMine, readSample} from './fields.js';
import {keepSettled} from './overview.js';
import {readRepeats} from './repeats.js';
import {changeRewrites, describeRewrites, readRewrites} from './rewrite.js';
import {HttpError, json, readJson} from './http.js';
import {describeOnce, pickOnce, sending} from './once.js';
import {odyseeChannels} from './platforms.js';
import {changePrivacy, describePrivacy, requireSettled} from './privacy.js';
import {AHEAD, ALL, batchOf, CHECK_LIMIT, chosen, DEFAULTS, eligible, homeOf, hurry, included, kept, listTitle, long, lower, MEMBERS, mistagged, nextCheck, prefixOf, relink, SAVED, sent, settingsOf, short, spare, tick, toTraditional, unsaved, unsure, unsorted, unwanted, wakeVideos} from './sync.js';
import {simplify, traditional} from './simplified.js';
import * as tikhub from './tikhub.js';
import {cleanChannel} from './youtube.js';
import {payer, PRICE} from './usage.js';
import {linksOf} from './videos.js';

/** 估計雲端硬碟要多少空間：安利 1,906 支影片實際提供的檔案，平均每秒約 150 KB。 */
const BYTES_PER_SECOND = 150000;

/**
 * 會花錢的操作都要先讓擁有者看過金額並同意，請求才會帶 pay: true。網頁由 pay.js 的確認視窗負責，其他 App 也一樣。
 * 沒有同意就不查詢，回應 402 與 code: PAYMENT。
 */
export function requireConsent({pay}, message) {
  if (pay !== true) throw new HttpError(402, `${message}請先讓擁有者確認，同意後再帶 pay: true。`, 'PAYMENT');
}
/** 自動檢查新影片每個月至少查幾次。有新影片時會再多查幾次。 */
const checksPerMonth = ({backup, checkHours}) => backup && checkHours ? 720 / checkHours : 0;
function requireCheckConsent(input, before, next) {
  const count = checksPerMonth(next);
  if (count > checksPerMonth(before)) requireConsent(input, `自動檢查新影片每 ${next.checkHours} 小時付費查詢一次，每個月約 US$${(count * PRICE).toFixed(2)}～${(count * PRICE * CHECK_LIMIT).toFixed(2)}。`);
}

const day = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && !Number.isNaN(Date.parse(value)) ? value : '';
const text = (value, limit) => Array.from(String(value ?? '').replace(/[<>\s]+/g, ' ').trim()).slice(0, limit).join('');
const within = (value, low, high, otherwise) => Number.isFinite(Number(value)) && value !== '' && value !== null ? Math.min(high, Math.max(low, Math.round(Number(value)))) : otherwise;

/** # 標籤，用空格分開。全形的 ＃、黏在一起的 #甲#乙 也接受。 */
const cleanTags = value => text(String(value ?? '').replace(/[,，、]/g, ' ').replace(/\s*[#＃]\s*/g, ' #'), 200);

const SWITCHES = ['backup', 'publish', 'rest'];
const cleanBatch = batch => ({
  list: /^[\w-]{1,64}$/.test(batch?.list ?? '') ? String(batch.list) : '', seconds: within(batch?.seconds ?? 0, 0, 36000, 0), most: within(batch?.most ?? 0, 0, 36000, 0),
  from: day(batch?.from), to: day(batch?.to), words: text(batch?.words, 60), tags: cleanTags(batch?.tags),
});

export function cleanSettings(input, current = DEFAULTS) {
  const next = {...current};
  if (input.loose === true || input.lists === false) throw new HttpError(400, '沒有分類的影片不能同步：每支影片都要有明確的分類，這個設定已經取消');
  for (const name of SWITCHES) if (typeof input[name] === 'boolean') next[name] = input[name];
  if (input.driveFolder !== undefined) next.driveFolder = text(input.driveFolder, 60);
  if (['private', 'unlisted', 'public'].includes(input.privacy)) next.privacy = input.privacy;
  if (Array.isArray(input.targets)) next.targets = ALL.filter(name => input.targets.includes(name));
  if (typeof input.odyseeChannel === 'string') next.odyseeChannel = input.odyseeChannel.trim().slice(0, 64);
  if (input.youtubeChannel !== undefined) next.youtubeChannel = cleanChannel(input.youtubeChannel);
  if (['new', 'old'].includes(input.order)) next.order = input.order;
  if (input.fields) next.fields = cleanFields(input.fields, next.fields);
  if (input.extras) next.extras = cleanExtras(input.extras, next.extras);
  if (input.fixed) next.fixed = cleanFixed(input.fixed, next.fixed);
  if (Array.isArray(input.batches)) next.batches = input.batches.slice(0, 20).map(cleanBatch);
  const perDay = input.perDay ?? next.perDay; // YouTube 每天最多接受 100 支，留一些給手動上傳；0 是不限，傳到 YouTube 說額度用完為止
  next.perDay = perDay === 0 || perDay === '0' ? 0 : within(perDay, 1, 80, next.perDay);
  next.checkHours = within(input.checkHours ?? next.checkHours, 0, 720, next.checkHours);
  next.skipSeconds = within(input.skipSeconds ?? next.skipSeconds, 0, 3600, next.skipSeconds);
  next.maxSeconds = within(input.maxSeconds ?? next.maxSeconds, 0, 36000, next.maxSeconds);
  if (input.without !== undefined) next.without = text(String(input.without ?? '').replace(/[,，、]/g, ' '), 100);
  if (input.withoutTags !== undefined) next.withoutTags = cleanTags(input.withoutTags);
  return next;
}

function requireRange({skipSeconds, maxSeconds}) {
  if (maxSeconds && maxSeconds <= skipSeconds + 1) throw new HttpError(400, '最長要大於最短，不然沒有影片符合');
}

async function checked(env, settings, before = DEFAULTS) {
  requireRange(settings);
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
  const key = await env.PLATFORMS.tikhubKey();
  if (!key) throw new HttpError(400, '請先貼上 TikHub 金鑰');
  return key;
}

export async function readKey(env) {
  const key = await env.PLATFORMS.tikhubKey();
  if (!key) return json({connected: false, balance: null});
  return json({connected: true, balance: await tikhub.balance(key).catch(explain)});
}

export async function saveKey(request, env) {
  const key = String((await readJson(request)).key ?? '').trim().replace(/^Bearer\s+/i, '');
  if (!/^[\x21-\x7e]{16,300}$/.test(key)) throw new HttpError(400, '這不像 TikHub 金鑰，請到 TikHub 後台重新複製');
  const balance = await tikhub.balance(key).catch(explain);
  await env.PLATFORMS.saveTikhub({key});
  await withDb(env, db => db.prepare("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.stuck.read')").run());
  return json({connected: true, balance});
}

export async function removeKey(env) {
  await env.PLATFORMS.removeTikhub();
  return json({connected: false, balance: null});
}

export const owned = async (env, member, id) => {
  const row = await withDb(env, db => db.prepare('SELECT * FROM downloadstarry_sync_sources WHERE id = ? AND userId = ?').bind(id, member.id).first());
  if (!row) throw new HttpError(404, '找不到這個同步帳號');
  return row;
};

/** 不傳的原因，照這個順序只算第一個。 */
const reasonOf = settings => `CASE WHEN ${spare} THEN 'twins' WHEN ${unsorted} THEN 'unsorted' WHEN ${short(settings)} THEN 'short' WHEN ${long(settings)} THEN 'long' WHEN ${unwanted(settings)} THEN 'words' WHEN ${mistagged(settings)} THEN 'tags' WHEN NOT (${included(settings)}) THEN 'lists' WHEN NOT ${chosen(settings)} THEN 'batches' ELSE 'sent' END`;
/** 還沒連接的平台不算，連接以後才會補傳。 */
const connectedOf = ({targets}, {connected = []}) => targets.filter(name => connected.includes(name));
const sentOf = (settings, state) => sent(connectedOf(settings, state));
/** 影片長度分成幾段（秒），每一段算到下一個數字之前。 */
const LENGTHS = [0, 60, 180, 600, 1e9];

async function describe(env, row, settings = settingsOf(row.settings), now = Date.now()) {
  const state = JSON.parse(row.state), {targets} = settings, over = sentOf(settings, state);
  const has = (name, field) => `json_extract(v.done, '$.${name}.${field}') IS NOT NULL`;
  const uploaded = name => `SUM(${has(name, 'id')} OR ${has(name, 'before')}) AS ${name}_done`;
  const [counts, lists, recent, reasons, lengths, full, speed, rest, drive, repeats, batches] = await withDb(env, db => db.batch([
    db.prepare(`
      SELECT COUNT(*) AS total, SUM(${over}) AS done, SUM(v.status IN ('waiting', 'working') AND NOT ${over}) AS waiting, SUM(v.status = 'waiting' AND ${over}) AS filing, SUM(v.status = 'failed') AS failed, SUM(v.uploadedAt > ?) AS today,
        ${targets.map(name => `${uploaded(name)}, SUM(${has(name, 'final')}) AS ${name}_failed`).join(', ') || '0'}
      FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped' AND ${chosen(settings)}
    `).bind(now - 86400000, row.id),
    db.prepare(`
      WITH found AS (
        SELECT c.listId, COUNT(*) AS everything, SUM(${eligible(settings)}) AS total, SUM(${eligible(settings)} AND ${over}) AS done
        FROM downloadstarry_sync_members c JOIN downloadstarry_sync_videos v ON v.sourceId = c.sourceId AND v.videoId = c.videoId
        WHERE c.sourceId = ?1 AND v.status != 'skipped' GROUP BY c.listId)
      SELECT l.*, f.everything, f.total AS found, f.done FROM downloadstarry_sync_lists l LEFT JOIN found f ON f.listId = l.listId WHERE l.sourceId = ?1 ORDER BY l.position, l.name
    `).bind(row.id),
    db.prepare(`
      SELECT videoId, title, status, error, done, publishedAt, updatedAt FROM downloadstarry_sync_videos v
      WHERE sourceId = ? AND (uploadedAt > 0 OR status IN ('failed', 'working')) ORDER BY status = 'working' DESC, updatedAt DESC LIMIT 20
    `).bind(row.id),
    db.prepare(`SELECT ${reasonOf(settings)} AS reason, COUNT(*) AS total, SUM(CASE WHEN v.status = 'failed' OR ${over} THEN 0 ELSE v.duration END) AS seconds FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped' GROUP BY 1`).bind(row.id),
    db.prepare(`SELECT ${LENGTHS.slice(1).map((end, index) => `SUM(v.duration > 0 AND v.duration >= ${LENGTHS[index]} AND v.duration < ${end}) AS n${index}`).join()} FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped'`).bind(row.id),
    // 一天的數量傳滿時，最早那一支滿 24 小時後才會繼續。
    db.prepare('SELECT uploadedAt FROM downloadstarry_sync_videos WHERE sourceId = ? AND fresh = 0 AND uploadedAt > ? ORDER BY uploadedAt DESC LIMIT 1 OFFSET ?').bind(row.id, now - 86400000, Math.max(0, settings.perDay - 1)),
    // 剛開始還不到一小時，要照實際花的時間換算，否則估計的時間會長好幾倍。
    db.prepare(`
      SELECT SUM(fileId != '' AND savedAt > ?1) * 3600000 / MAX(600000, ?2 - MIN(CASE WHEN fileId != '' AND savedAt > ?1 THEN savedAt END)) AS hourly
      FROM downloadstarry_sync_files WHERE sourceId = ?3
    `).bind(now - 3600000, now, row.id),
    db.prepare(`SELECT COUNT(*) AS rest ${unsaved}`).bind(row.id),
    db.prepare(`
      SELECT COUNT(*) AS total, SUM(COALESCE(f.fileId, '') != '') AS done, SUM(COALESCE(f.fileId, '') = '' AND f.tries >= ?) AS lost, SUM(COALESCE(f.fileId, '') = '' AND f.tries >= ${REFUSED}) AS refused, SUM(${lower}) AS lower, SUM(${kept}) AS kept, SUM(COALESCE(f.fileId, '') != '' AND (f.dataId != '' OR f.recordedAt > 0)) AS records, SUM(COALESCE(f.fileId, '') != '' AND f.coverId != '') AS covers, SUM(${unsure}) AS unsure,
        SUM(CASE WHEN COALESCE(f.fileId, '') = '' THEN v.duration ELSE 0 END) AS seconds
      FROM downloadstarry_sync_videos v LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId WHERE v.sourceId = ? AND v.status != 'skipped'
    `).bind(TRIES, row.id),
    db.prepare('SELECT SUM(exact) AS same, SUM(1 - exact) AS alike FROM downloadstarry_sync_repeats WHERE sourceId = ?').bind(row.id),
    ...settings.batches.length ? [db.prepare(`
      SELECT ${batchOf(settings)} AS batch, COUNT(*) AS total, SUM(${over}) AS done${targets.map(name => `, ${uploaded(name)}`).join('')}
      FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped' AND ${included(settings)} GROUP BY 1
    `).bind(row.id)] : [],
  ]));
  const numbers = found => Object.fromEntries(Object.entries(found || {}).map(([name, value]) => [name, Number(value) || 0]));
  const [number, saved] = [{...counts.results[0], ...speed.results[0], ...rest.results[0]}, drive.results[0]].map(numbers);
  const because = Object.fromEntries(reasons.results.map(({reason, total}) => [reason, total])), left = name => because[name] || 0;
  const running = row.leaseUntil > now, problem = stage => state.stuck?.[stage]?.until > now ? state.stuck[stage] : null;
  return {
    id: row.id, channelId: row.channelId, name: row.name, status: settings.backup || settings.publish || sending(settings) ? 'active' : 'paused', settings, indexed: Boolean(state.indexed), reading: Boolean(state.phase) || !state.indexed || !state.listed,
    listing: !state.indexed && state.pass?.total ? {read: state.pass.read, total: state.pass.total, until: settings.backup && saved.total >= (env.AHEAD || AHEAD) ? Math.ceil(saved.total * SAVED / 100) - saved.lost : 0} : null, // 第一次讀清單讀到哪裡；先停下來，存到 until 支才接著讀
    checkedAt: row.checkedAt, nextAt: settings.backup && settings.checkHours ? row.nextAt : 0, news: (state.news || []).filter(({at}) => at > now - 30 * 86400000),
    running, now: running && state.now || null, problems: Object.fromEntries(['read', 'backup', 'upload'].map(stage => [stage, problem(stage)])),
    pauses: Object.entries(state.pauses || {}).filter(([, pause]) => pause.until > now).map(([platform, pause]) => ({platform, ...pause})),
    // 第一階段
    backup: {total: saved.total, done: saved.done, left: number.rest, lost: saved.lost, refused: saved.refused || 0, lower: saved.lower, kept: saved.kept, unsure: saved.unsure, covers: saved.covers, records: saved.records, hourly: number.hourly, bytes: saved.seconds * BYTES_PER_SECOND},
    repeats: Object.fromEntries(['same', 'alike'].map(name => [name, Number(repeats.results[0][name]) || 0])), // 檔案完全相同而沒有再存的、疑似重複但還是存了的
    folder: state.folder ? {name: homeOf(settings), url: `https://drive.google.com/drive/folders/${state.folder.id}`} : null,
    // 第二階段。once 是單次同步的進度，沒有就是 null
    once: await describeOnce(env, row.id, settings, connectedOf(settings, state), now),
    count: {...Object.fromEntries(['total', 'done', 'waiting', 'filing', 'failed', 'today'].map(name => [name, number[name]])), short: left('short'), seconds: reasons.results.find(({reason}) => reason === 'sent')?.seconds || 0},
    excluded: Object.fromEntries(['twins', 'unsorted', 'short', 'long', 'words', 'tags', 'lists', 'batches'].map(name => [name, left(name)])), lengths: Object.values(numbers(lengths.results[0])),
    platforms: Object.fromEntries(targets.map(name => [name, {total: number.total, done: number[`${name}_done`], failed: number[`${name}_failed`]}])),
    batches: settings.batches.length ? [...settings.batches, null].map((_, index) => {
      const found = numbers(batches.results.find(({batch}) => batch === index));
      return {total: found.total || 0, done: found.done || 0, platforms: Object.fromEntries(targets.map(name => [name, found[`${name}_done`] || 0]))};
    }) : [],
    resumeAt: settings.perDay && full.results[0] ? full.results[0].uploadedAt + 86400000 : 0,
    privacy: await describePrivacy(env, row.id, now),
    rewrite: await describeRewrites(env, row.id, state, now), // 「更新影片資訊」的進度，沒有就是 null
    lists: lists.results.map(list => ({id: list.listId, name: list.name, title: listTitle(settings, list), total: state.indexed ? list.found || 0 : list.total, all: state.indexed ? list.everything || 0 : list.total, done: list.done || 0, enabled: Boolean(list.enabled), made: Boolean(list.youtubeId), playlistId: list.youtubeId || ''})),
    recent: recent.results.map(video => ({
      id: video.videoId, title: video.title, status: video.status, error: video.error, updatedAt: video.updatedAt,
      links: linksOf(video.done), notes: Object.values(JSON.parse(video.done)).filter(item => item.note).map(item => item.note),
    })),
  };
}

export async function readSources(env, member) {
  const [{results}, key] = await Promise.all([
    withDb(env, db => db.prepare('SELECT * FROM downloadstarry_sync_sources WHERE userId = ? ORDER BY createdAt').bind(member.id).all()),
    env.PLATFORMS.tikhubKey(),
  ]);
  return json({connected: Boolean(key), sources: await Promise.all(results.map(row => describe(env, row)))});
}

const answer = async (env, member, id) => json(await describe(env, await owned(env, member, id)));
export const readSource = answer;

/** 換成這些設定會傳哪些影片，只計算、不儲存。 */
export async function previewSource(request, env, member, id) {
  const row = await owned(env, member, id), input = await readJson(request), settings = cleanSettings(input.settings || {}, settingsOf(row.settings));
  requireRange(settings);
  const {results} = await env.STARRY_ID_DB.prepare('SELECT listId, enabled FROM downloadstarry_sync_lists WHERE sourceId = ?').bind(id).all();
  const enabled = new Map(results.map(list => [list.listId, Boolean(list.enabled)]));
  for (const change of Array.isArray(input.changes) ? input.changes : []) if (enabled.has(change?.id) && typeof change.enabled === 'boolean') enabled.set(change.id, change.enabled);
  const on = [...enabled].filter(([, chosen]) => chosen).map(([list]) => list);
  const {count, excluded, lists, batches, platforms} = await describe(env, row, {...settings, on});
  return json({settings, count, excluded, lists: lists.map(list => ({...list, enabled: enabled.get(list.id)})), batches, platforms});
}

/**
 * 每支影片的長度、合集與狀況，讓網頁自己算數量：拖動時間軸、勾清單時馬上看得到剩幾支，不必每動一下就查一次資料庫。
 * keys 是每支影片的編號，和 videos 一樣的順序，標題另外用 readTitles 讀。每支是 [長度, 不傳的原因（0 沒有、1 標題、2 標籤、3 和別支重複）, 第幾批, 狀況（0 還沒傳、1 傳好了、2 失敗）, …在 lists 的第幾個（-1 是已經不在的合集）]。
 * 怎麼算在 web/js/tally.js，結果要和 describe 相同。
 */
export async function readFigures(request, env, member, id) {
  const row = await owned(env, member, id), settings = cleanSettings((await readJson(request)).settings || {}, settingsOf(row.settings)), db = env.STARRY_ID_DB;
  const [{results: lists}, {results}] = await db.batch([
    db.prepare('SELECT listId FROM downloadstarry_sync_lists WHERE sourceId = ? ORDER BY position, name').bind(id),
    db.prepare(`
      SELECT v.rowid AS place, v.duration, CASE WHEN ${spare} THEN 3 WHEN ${unwanted(settings)} THEN 1 WHEN ${mistagged(settings)} THEN 2 ELSE 0 END AS reason, ${settings.batches.length ? batchOf(settings) : 0} AS batch, CASE WHEN ${sentOf(settings, JSON.parse(row.state))} THEN 1 WHEN v.status = 'failed' THEN 2 ELSE 0 END AS state,
        (SELECT json_group_array(m.listId) FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId) AS lists
      FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.status != 'skipped'
    `).bind(id),
  ]);
  const places = new Map(lists.map(({listId}, index) => [listId, index]));
  return json({lists: [...places.keys()], keys: results.map(({place}) => place), videos: results.map(video => [video.duration, video.reason, video.batch, video.state, ...JSON.parse(video.lists).map(list => places.get(list) ?? -1)])});
}

/** 每支影片的標題，給篩選結果的預覽用：[編號（和 readFigures 的 keys 相同）, 標題（最多 80 個字）, 發布時間（秒）, 有沒有存在雲端硬碟]。after 是已經有的最大編號，只拿之後新增的。 */
export async function readTitles(request, env, member, id) {
  await owned(env, member, id);
  const after = Math.max(0, Math.floor(Number(new URL(request.url).searchParams.get('after'))) || 0);
  const {results} = await env.STARRY_ID_DB.prepare(`
    SELECT v.rowid AS place, substr(v.title, 1, 80) AS title, v.publishedAt, json_extract(v.done, '$.gdrive.url') IS NOT NULL AS saved FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND v.rowid > ? AND v.status != 'skipped'
  `).bind(id, after).all();
  return json({videos: results.map(({place, title, publishedAt, saved}) => [place, title, publishedAt, saved])});
}

/** 打開雲端硬碟裡的那支影片：video 是 readTitles 的編號，id 是影片編號。標題有幾千個，不必先把每一支的網址都送到手機。 */
export async function watchVideo(request, env, member, id) {
  await owned(env, member, id);
  const wanted = new URL(request.url).searchParams, place = Number(wanted.get('video')), find = (where, value) => env.STARRY_ID_DB
    .prepare(`SELECT json_extract(done, '$.gdrive.url') AS url FROM downloadstarry_sync_videos WHERE ${where} = ? AND sourceId = ?`).bind(value, id).first();
  const row = wanted.get('id') ? await find('videoId', wanted.get('id')) : Number.isSafeInteger(place) && await find('rowid', place);
  if (!row?.url?.startsWith('https://drive.google.com/')) throw new HttpError(404, '這支影片還沒存到雲端硬碟');
  return new Response(null, {status: 302, headers: {Location: row.url, 'Cache-Control': 'no-store'}});
}

/** 影片的封面縮圖，讓擁有者一眼比對兩支影片是不是同一支。圖不會變，瀏覽器留著就不必再讀。 */
export async function showCover(request, env, member, id) {
  await owned(env, member, id);
  const row = await env.STARRY_ID_DB.prepare('SELECT coverId FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId = ?').bind(id, new URL(request.url).searchParams.get('id') || '').first();
  const cover = row?.coverId && await readDriveThumb(env, row.coverId).catch(error => { console.error('cover not shown', error.message); return null; });
  if (!cover) throw new HttpError(404, '這支影片沒有封面');
  return new Response(cover.image, {headers: {'Content-Type': /^image\/(jpeg|png|webp|gif)$/.test(cover.mimeType) ? cover.mimeType : 'application/octet-stream', 'Cache-Control': 'private, max-age=2592000, immutable', 'X-Content-Type-Options': 'nosniff'}});
}

/** 同意付費後馬上先讀一點清單，畫面才有反應；其餘由排程接手。 */
const kick = (env, ctx, id) => ctx.waitUntil(tick(env, ctx, {budget: 12000, only: id, upload: false}).catch(error => console.error('sync kick failed', error)));

/** 帳號名稱後面會接「-」變成播放清單的前綴詞，所以結尾不留「-」。 */
export const cleanName = (value, limit = 60) => text(value, limit).replace(/[\s-]+$/, '');

export async function addSource(request, env, ctx, member) {
  const input = await readJson(request);
  const given = String(input.channelId ?? '').trim();
  const share = given.match(/weixin\.qq\.com\/sph\/[A-Za-z0-9]+/)?.[0];
  const channelId = share ? `https://${share}` : given;
  if (!share && !/^sph[A-Za-z0-9_-]{6,40}$/.test(given)) throw new HttpError(400, '請貼上這個帳號任何一支影片的分享連結（https://weixin.qq.com/sph/…）');
  const settings = await checked(env, cleanSettings(input, {...DEFAULTS, ...await readMine(env, member)}));
  requireConsent(input, '加入帳號要付費讀取影片清單，每 1,000 支影片約 US$1.3。');
  const key = await tikhubKey(env);
  const {results} = await withDb(env, db => db.prepare('SELECT channelId, name, settings FROM downloadstarry_sync_sources WHERE userId = ?').bind(member.id).all());
  if (results.some(row => row.channelId === channelId)) throw new HttpError(409, '這個帳號已經加入了');
  // 名稱相同，兩個帳號的資料夾與播放清單會混在一起。付費之前就擋下。
  let name = cleanName(input.name);
  const taken = new Set(results.map(row => row.name)), folders = new Set(results.map(row => homeOf(settingsOf(row.settings))));
  if (settings.driveFolder && folders.has(settings.driveFolder)) throw new HttpError(400, `已經有帳號用「${settings.driveFolder}」這個雲端硬碟資料夾，請換一個`);
  if (taken.has(name)) throw new HttpError(400, `已經有帳號叫「${name}」，請換一個名稱`);
  if (name && !settings.driveFolder && folders.has(name)) throw new HttpError(400, `已經有帳號用「${name}」這個雲端硬碟資料夾，請換一個名稱`);
  const found = await tikhub.account(payer(env, key, 'add'), channelId).catch(explain);
  if (!found) throw new HttpError(404, share ? '讀不到這支影片的帳號，請換這個帳號的另一支影片' : 'TikHub 用 ID 查不到這個帳號，請改貼這個帳號任何一支影片的分享連結');
  // 同一個帳號可能用不同的影片或 ID 加入。
  const joined = await env.STARRY_ID_DB.prepare('SELECT name, settings FROM downloadstarry_sync_sources WHERE userId = ? AND username = ?').bind(member.id, found.username).first();
  if (joined) throw new HttpError(409, settingsOf(joined.settings).hidden ? `「${joined.name}」已經加入了，只是隱藏起來。請到「已隱藏的帳號」按「恢復顯示」` : '這個帳號已經加入了');
  if (!name) { // 沒有取名時是「微信＋視頻號的名稱」
    const [own] = await toTraditional(env, [found.name]), base = cleanName(text(`微信${own}`, 50));
    name = base;
    for (let number = 2; taken.has(name) || (!settings.driveFolder && folders.has(name)); number++) name = `${base} ${number}`;
  }
  settings.prefix = prefixOf(name);
  const id = crypto.randomUUID();
  await env.STARRY_ID_DB.prepare('INSERT INTO downloadstarry_sync_sources (id, userId, channelId, username, name, status, settings, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, member.id, channelId, found.username, name, 'active', JSON.stringify(settings), Date.now()).run();
  kick(env, ctx, id);
  return answer(env, member, id);
}

/** resume 只是馬上再試，不查詢 TikHub。 */
const ACTIONS = {
  resume: "state = json_remove(state, '$.pauses', '$.stuck', '$.connectedAt')",
  hide: "settings = json_set(settings, '$.hidden', json('true'))", // 取代移除：先收起來、全部暫停，紀錄都留著
  show: "settings = json_remove(settings, '$.hidden')",
  check: "nextAt = 0, state = json_set(json_remove(state, '$.pauses', '$.stuck', '$.connectedAt'), '$.relist', 1)",
};

/** 換了雲端硬碟的資料夾名稱，就把現有的資料夾改名。別的帳號也在用的資料夾不改。 */
/** 名稱不能和別的帳號相同，否則播放清單、資料夾分不出是誰的。 */
async function requireOwnNames(env, member, id, before, next) {
  const {results} = await withDb(env, db => db.prepare('SELECT name, settings FROM downloadstarry_sync_sources WHERE userId = ? AND id <> ?').bind(member.id, id).all());
  const others = results.map(row => ({name: row.name, folder: homeOf(settingsOf(row.settings))}));
  for (const [field, label] of Object.entries({name: '帳號名稱', folder: '雲端硬碟資料夾'})) {
    if (next[field] && next[field] !== before[field] && others.some(other => other[field] === next[field])) throw new HttpError(400, `${label}「${next[field]}」已經有別的帳號在用，請換一個`);
  }
}

/** 暫時問不到平台也沒關係，排程和下一次單次同步會再確認。 */
const noticePlatforms = async (env, member, id) => relink(env, await owned(env, member, id)).catch(error => console.error('platforms not checked', error));

export async function changeSource(request, env, ctx, member, id) {
  const row = await owned(env, member, id);
  const input = await readJson(request), {action} = input;
  const db = env.STARRY_ID_DB;
  if (action && !['start', 'pause', 'once', 'retry', 'skip', 'refetch', 'refetchLower', 'keepLower'].includes(action) && !Object.hasOwn(ACTIONS, action)) throw new HttpError(400, '不支援的操作');
  // start 與 pause 是第二階段的開關，pause 也會停止單次同步。
  const wanted = {...input.settings, ...(['start', 'pause'].includes(action) && {publish: action === 'start'})};
  const name = input.name === undefined ? row.name : cleanName(input.name);
  if (!name) throw new HttpError(400, '請填帳號名稱');
  if (input.settings || Object.keys(wanted).length || name !== row.name) {
    const before = settingsOf(row.settings), settings = await checked(env, cleanSettings(wanted, before), before);
    settings.prefix = prefixOf(name);
    // 資料夾已經建立以後，只改帳號名稱不會動到它。
    if (settings.prefix !== before.prefix && wanted.driveFolder === undefined && !before.driveFolder && JSON.parse(row.state).folder) settings.driveFolder = homeOf(before);
    await requireOwnNames(env, member, id, {name: row.name, folder: homeOf(before)}, {name, folder: homeOf(settings)});
    if (settings.publish && !before.publish) await requireSettled(env, id);
    if (typeof wanted.publish === 'boolean') settings.once = null;
    requireCheckConsent(input, before, settings);
    const {folder} = JSON.parse(row.state);
    if (folder?.key && homeOf(settings) !== homeOf(before)) {
      try { await renameFolder(env, folder.id, homeOf(settings)); } catch (error) {
        console.error('folder not renamed', error);
        throw new HttpError(502, '暫時改不了 Google 雲端硬碟的資料夾名稱，請稍後再試');
      }
    }
    const forget = [
      '$.connectedAt', // 換了平台或頻道，下一輪就重新確認有哪些影片要補傳
      settings.youtubeChannel !== before.youtubeChannel && '$.pauses.youtube', // 額度與授權是各頻道分開的
      settings.publish && !before.publish && '$.stuck.upload', settings.backup && !before.backup && '$.stuck.backup',
    ].filter(Boolean);
    await db.prepare(`UPDATE downloadstarry_sync_sources SET settings = ?, name = ?, nextAt = CASE WHEN nextAt AND ? THEN ? ELSE nextAt END, state = json_remove(state, ${forget.map(path => `'${path}'`).join()}) WHERE id = ?`)
      .bind(JSON.stringify(settings), name, Number(settings.checkHours !== before.checkHours), nextCheck(settings, row.checkedAt), id).run();
    if (['targets', 'odyseeChannel'].some(field => String(settings[field]) !== String(before[field]))) await noticePlatforms(env, member, id);
  }
  if (action === 'once') {
    await requireSettled(env, id);
    await noticePlatforms(env, member, id);
    await keepSettled(env, {userId: member.id, within: 600000});
    const now = await owned(env, member, id), settings = settingsOf(now.settings), once = await pickOnce(env, id, settings, connectedOf(settings, JSON.parse(now.state)), input.count);
    await db.prepare("UPDATE downloadstarry_sync_sources SET settings = json_set(settings, '$.once', json(?)), state = json_remove(state, '$.connectedAt', '$.stuck.upload') WHERE id = ?").bind(JSON.stringify(once), id).run();
  }
  let bought;
  if (action === 'refetch') {
    const count = Number(input.count);
    if (!Number.isInteger(count) || count < 1 || count > REFETCH) throw new HttpError(400, `count 要填 1～${REFETCH}`);
    requireConsent(input, `重新取得 ${count} 支影片的下載網址，最多 US$${(count * PRICE).toFixed(2)}。`);
    if (!settingsOf(row.settings).backup) throw new HttpError(400, '請先打開「存到 Google 雲端硬碟」');
    bought = await refetch(env, payer(env, await tikhubKey(env), 'refetch', id), id, count).catch(explain);
    kick(env, ctx, id);
  }
  if (action === 'refetchLower') {
    const {videos} = input;
    if (!Array.isArray(videos) || !videos.length || videos.length > REFETCH || new Set(videos).size !== videos.length || !videos.every(video => /^\d{1,32}$/.test(video))) throw new HttpError(400, `videos 要填 1～${REFETCH} 支影片的 id，不可以重複`);
    requireConsent(input, `重新取得 ${videos.length} 支影片的下載網址，最多 US$${(videos.length * PRICE).toFixed(2)}。`);
    if (!settingsOf(row.settings).backup) throw new HttpError(400, '請先打開「存到 Google 雲端硬碟」');
    bought = await refetchLower(env, payer(env, await tikhubKey(env), 'refetch', id), id, videos).catch(explain);
    kick(env, ctx, id);
  }
  if (action === 'skip') { // 試到放棄、雲端硬碟沒有、也沒傳過的，以後不再算進去。影片庫還看得到
    await withDb(env, () => db.prepare(`UPDATE downloadstarry_sync_videos SET status = 'skipped', error = '下載不到，你選擇略過' WHERE sourceId = ?1 AND status IN ('waiting', 'failed') AND uploadedAt = 0
      AND json_extract(done, '$.gdrive.id') IS NULL AND videoId IN (SELECT videoId FROM downloadstarry_sync_files WHERE sourceId = ?1 AND fileId = '' AND tries >= ?2)`).bind(id, TRIES).run());
  }
  if (action === 'keepLower') { // 試到最後微信都只給較低的，擁有者看過以後選擇留著
    const {videos, on = true} = input;
    if (!Array.isArray(videos) || !videos.length || videos.length > 100 || !videos.every(video => /^\d{1,32}$/.test(video))) throw new HttpError(400, 'videos 要填 1～100 支影片的 id');
    if (typeof on !== 'boolean') throw new HttpError(400, 'on 只能是 true 或 false');
    await withDb(env, () => db.prepare(`UPDATE downloadstarry_sync_files SET tries = ?3 WHERE sourceId = ?1 AND videoId IN (SELECT value FROM json_each(?2)) AND fileId != '' AND ${on ? `tries >= ${TRIES}` : `tries = ${KEPT}`}`)
      .bind(id, JSON.stringify(videos), on ? KEPT : TRIES).run());
  }
  if (action === 'retry') {
    // 單次同步失敗的，重試就是接著傳同一次。
    await db.prepare("UPDATE downloadstarry_sync_sources SET settings = json_remove(settings, '$.once.over') WHERE id = ? AND json_extract(settings, '$.publish') IS NOT 1 AND json_extract(settings, '$.once.over') > 0").bind(id).run();
    // 只清掉失敗的平台，已經傳好的保留。
    const {results} = await db.prepare("SELECT videoId, done FROM downloadstarry_sync_videos WHERE sourceId = ? AND status = 'failed'").bind(id).all();
    for (let start = 0; start < results.length; start += 50) {
      await db.batch(results.slice(start, start + 50).map(video => db.prepare("UPDATE downloadstarry_sync_videos SET status = 'waiting', tries = 0, nextAt = 0, error = '', done = ? WHERE sourceId = ? AND videoId = ?")
        .bind(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(video.done)).filter(([, state]) => !state.error))), id, video.videoId)));
    }
    await withDb(env, () => db.prepare("UPDATE downloadstarry_sync_files SET tries = 0, savedAt = 0 WHERE sourceId = ? AND fileId = '' AND tries < ?").bind(id, REFUSED).run());
  }
  if (Object.hasOwn(ACTIONS, action || '')) {
    if (action === 'check') {
      if (!settingsOf(row.settings).backup) throw new HttpError(400, '請先打開「存到 Google 雲端硬碟」');
      requireConsent(input, `檢查新影片要 US$${PRICE}～${PRICE * CHECK_LIMIT}。`);
    }
    await db.prepare(`UPDATE downloadstarry_sync_sources SET ${ACTIONS[action]} WHERE id = ?`).bind(id).run();
    if (action === 'resume') await wakeVideos(db, id).run();
    if (action === 'check') kick(env, ctx, id);
  }
  if (bought) return json({...await (await answer(env, member, id)).json(), refetched: bought});
  return answer(env, member, id);
}

/** 全部改成私人、恢復，或停止。規則見 privacy.js。 */
export async function changeSourcePrivacy(request, env, ctx, member, id) {
  await changePrivacy(request, env, member, id);
  kick(env, ctx, id);
  return answer(env, member, id);
}

/** 把已經上傳的影片換成最新的欄位對應，規則見 rewrite.js。 */
export const readSourceRewrites = async (request, env, member, id) => readRewrites(env, await owned(env, member, id), new URL(request.url).searchParams.get('progress') === '1');
export async function changeSourceRewrites(request, env, ctx, member, id) {
  const action = await changeRewrites(request, env, await owned(env, member, id));
  if (action === 'stop') return readSourceRewrites(request, env, member, id);
  // 頁面關掉時請求會中斷，放進 waitUntil 才會把手上的那一支改完。
  const work = hurry(env, ctx, id).catch(error => console.error('videos not rewritten', error));
  ctx.waitUntil(work);
  if (action !== 'go') return readSourceRewrites(request, env, member, id);
  await work;
  return readRewrites(env, await owned(env, member, id), true);
}

/** 勾選或取消一個合集。重新勾選時，已經上傳過的影片也要補進這份清單；已經在清單裡的不必再排一次。 */
export const tickList = (db, id, {listId, enabled}, wanted) => [
  db.prepare('UPDATE downloadstarry_sync_lists SET enabled = ? WHERE sourceId = ? AND listId = ?').bind(Number(wanted), id, listId),
  ...(wanted && !enabled ? [db.prepare(`UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0 WHERE sourceId = ?1 AND status = 'done'
    AND videoId IN (SELECT videoId FROM downloadstarry_sync_members WHERE sourceId = ?1 AND listId = ?2)
    AND EXISTS (SELECT 1 FROM json_each(done) d WHERE d.key != 'gdrive' AND json_extract(d.value, '$.id') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM json_each(d.value, '$.lists') l WHERE l.value = ?2))`).bind(id, listId)] : []),
];

export async function changeLists(request, env, member, id) {
  const row = await owned(env, member, id);
  const {changes} = await readJson(request);
  if (!Array.isArray(changes) || !changes.length || changes.length > 200) throw new HttpError(400, '資料格式不正確');
  const db = env.STARRY_ID_DB, settings = settingsOf(row.settings);
  for (const change of changes) {
    const list = await db.prepare('SELECT * FROM downloadstarry_sync_lists WHERE sourceId = ? AND listId = ?').bind(id, String(change.id)).first();
    if (!list) throw new HttpError(404, '找不到這個合集');
    if (typeof change.enabled === 'boolean') {
      await db.batch(tickList(db, id, list, change.enabled));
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

const SHARES = 5; // 一次最多取得幾支的連結，也就是一個請求最多花 US$0.05
/** 付費取得視頻號分享連結。每一支只付一次，之後都用存下來的。 */
export async function buyShares(request, env, member, id) {
  await owned(env, member, id);
  const input = await readJson(request), ids = [...new Set(Array.isArray(input.ids) ? input.ids.map(String) : [])].filter(item => /^\d{1,32}$/.test(item));
  if (!ids.length || ids.length > SHARES) throw new HttpError(400, `ids 要有 1～${SHARES} 個影片編號`);
  requireConsent(input, `取得 ${ids.length} 支影片的視頻號連結要 US$${(ids.length * PRICE).toFixed(2)}。`);
  const key = await tikhubKey(env), list = JSON.stringify(ids);
  const {results} = await withDb(env, db => db.prepare(`SELECT v.videoId FROM json_each(?2) j CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value
    LEFT JOIN downloadstarry_sync_shares s ON s.sourceId = v.sourceId AND s.videoId = v.videoId WHERE s.videoId IS NULL`).bind(id, list).all());
  const asked = await Promise.allSettled(results.map(async ({videoId}) => {
    const url = await tikhub.shareLink(payer(env, key, 'share', id), videoId);
    await withDb(env, db => db.prepare('INSERT OR REPLACE INTO downloadstarry_sync_shares (sourceId, videoId, url) VALUES (?, ?, ?)').bind(id, videoId, url).run());
    await env.STARRY_ID_DB.prepare('UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE sourceId = ? AND videoId = ?').bind(id, videoId).run(); // 連結也要寫進說明與資料檔
  }));
  const failed = asked.find(({status}) => status === 'rejected');
  if (failed) explain(failed.reason); // 成功的已經存下來，再按一次不會重複付費
  const known = await withDb(env, db => db.prepare('SELECT videoId, url FROM downloadstarry_sync_shares WHERE sourceId = ? AND videoId IN (SELECT value FROM json_each(?))').bind(id, list).all());
  return json({links: Object.fromEntries(known.results.map(({videoId, url}) => [videoId, url]))});
}

/** 這個帳號用過的標籤，由多到少，給篩選的欄位選。繁體、簡體與大小寫算同一個；q 是要找的字，videos 是標籤裡有這些字的影片數。 */
export async function readSourceTags(request, env, member, id) {
  await owned(env, member, id);
  const wanted = simplify((new URL(request.url).searchParams.get('q') || '').slice(0, 60).replace(/[#＃\s]/g, '').toLowerCase()), found = new Map();
  const {results} = await env.STARRY_ID_DB.prepare("SELECT tags FROM downloadstarry_sync_videos WHERE sourceId = ? AND status != 'skipped'").bind(id).all();
  let videos = 0;
  for (const {tags} of results) {
    const mine = new Map(JSON.parse(tags).map(tag => [simplify(tag.toLowerCase()), tag])), hits = [...mine].filter(([key]) => key.includes(wanted));
    videos += hits.length > 0;
    for (const [key, tag] of hits) {
      const known = found.get(key) || {name: tag, total: 0};
      found.set(key, {name: simplify(known.name) === known.name ? tag : known.name, total: known.total + 1}); // 有繁體的就用繁體
    }
  }
  const tags = [...found.values()].sort((a, b) => b.total - a.total || a.name.length - b.name.length).slice(0, 12);
  return json({tags: tags.map(({name, total}) => ({name: simplify(name) === name ? traditional(name) : name, total})), videos});
}

export const readSourceRepeats = async (env, member, id) => { await owned(env, member, id); return readRepeats(env, id); };
export const readSourceFields = async (request, env, member, id) => { await owned(env, member, id); return readSample(request, env, member, id); };
