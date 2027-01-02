/** 欄位對應：每個平台要放哪些欄位，以及擁有者的預設。欄位的定義與實際填入的內容在 web/js/fields.js，網頁和伺服器共用。 */
import {cleanExtras, cleanFields, cleanFixed, FACTORY, FIELDS, FIXED, GROUPS, must, NOTHING, placeOf, TARGETS, UNFIXED} from '../web/js/fields.js';
import {withDb} from './db.js';
import {HttpError, json, readJson} from './http.js';
import {enrich} from './record.js';
import {ABOUT, aboutOf, listTitle, MEMBERS, settingsOf, topicOf} from './sync.js';

const whole = ({fields, extras, fixed}) => ({fields: cleanFields(fields, FACTORY), extras: cleanExtras(extras, NOTHING), fixed: cleanFixed(fixed)});
/** 擁有者存的預設 {fields, extras, fixed}，新加入的帳號都用這一份；沒有存過就是 null。 */
export async function readMine(env, member) {
  const saved = await withDb(env, db => db.prepare("SELECT value FROM downloadstarry_preferences WHERE userId = ? AND name = 'fields'").bind(member.id).first());
  return saved && whole(JSON.parse(saved.value));
}

/** 有哪些欄位、各平台放到哪裡，給其他 App 用。 */
export async function readFields(env, member) {
  return json({targets: TARGETS, groups: GROUPS, factory: {fields: FACTORY, extras: NOTHING, fixed: UNFIXED}, mine: await readMine(env, member), fields: FIELDS.map(field => ({
    id: field.id, name: field.name, group: field.group, places: Object.fromEntries(Object.keys(TARGETS).map(target => [target, placeOf(field, target)])), must: Object.keys(TARGETS).filter(target => must(field, target)),
  })), fixed: FIXED.map(({id, target, name, options, blank}) => ({id, platform: target, name, options, blank}))});
}

export async function saveMine(request, env, member) {
  const input = await readJson(request);
  if (![input.fields, input.fixed].some(part => part && typeof part === 'object')) throw new HttpError(400, '缺少 fields 或 fixed');
  const before = await readMine(env, member); // 沒有送的部分照舊
  await withDb(env, db => db.prepare("INSERT INTO downloadstarry_preferences (userId, name, value) VALUES (?, 'fields', ?) ON CONFLICT(userId, name) DO UPDATE SET value = excluded.value")
    .bind(member.id, JSON.stringify(whole({...before, ...input}))).run());
  return json({mine: await readMine(env, member)});
}

/**
 * 拿一支存好的影片當範例，網頁用它顯示每個欄位的內容與上傳後的樣子。skip 是從最新的往後數第幾支，或用 id 指定影片編號。只讀資料庫。
 * have 是最近 1,000 支裡有這個欄位的有幾支（來源每一支都有，就是總數），只在第一次讀。
 */
export async function readSample(request, env, member, id) {
  const wanted = new URL(request.url).searchParams, video = wanted.get('id') || '', skip = Math.min(5000, Math.max(0, Math.floor(Number(wanted.get('skip'))) || 0));
  const [row, counts] = await withDb(env, async db => [
    await (video ? db.prepare(`${ABOUT} WHERE f.sourceId = ? AND f.videoId = ?`).bind(id, video)
      : db.prepare(`${ABOUT} WHERE f.sourceId = ?1 AND f.videoId IN (SELECT videoId FROM downloadstarry_sync_files WHERE sourceId = ?1 AND fileId != '' ORDER BY videoId DESC LIMIT 1 OFFSET ?2)`).bind(id, skip)).first(),
    skip || video ? null : (await db.prepare(`SELECT e.key AS name, COUNT(*) AS total FROM (SELECT draft FROM downloadstarry_sync_files WHERE sourceId = ? AND fileId != '' ORDER BY videoId DESC LIMIT 1000) d, json_each(d.draft, '$.fields') e GROUP BY 1`).bind(id).all()).results,
  ]);
  // 播放清單在平台上的名稱，Odysee 的標題會用到（shelved）；分類的名稱會變成標籤。
  const places = row ? (await env.STARRY_ID_DB.prepare(`SELECT l.title, l.name, s.settings FROM ${MEMBERS} CROSS JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId
    CROSS JOIN downloadstarry_sync_sources s ON s.id = m.sourceId WHERE m.sourceId = ? AND m.videoId = ? ORDER BY l.enabled DESC, l.position`).bind(id, row.videoId).all()).results.map(({settings, ...list}) => ({title: listTitle(settingsOf(settings), list), topic: topicOf(settingsOf(settings), list.name)})) : [];
  const saved = row && JSON.parse(row.draft), draft = saved && (saved.fields ? saved : enrich(saved, aboutOf(row)));
  return json({
    mine: await readMine(env, member), sample: draft && {id: row.videoId, title: draft.title, caption: draft.caption || '', tags: draft.tags || [], fields: draft.fields, shelves: places.map(({title}) => title), topic: places[0]?.topic},
    ...(counts && {have: Object.fromEntries(counts.map(({name, total}) => [name, total]))}),
  });
}
