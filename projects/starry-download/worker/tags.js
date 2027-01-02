/**
 * 「# 標籤」的全局設定：一次套用到全部視頻號，以後加入的也一樣。規則本身（放哪裡、怎麼寫）在 web/js/fields.js 的 tagsOf 與 fill。
 *
 * 設定仍然存在每個帳號的 extras 裡，上傳、預覽、欄位對應都讀同一份；這裡只是一起改。
 * 雲端硬碟的說明與 .json 由排程自動重寫（sync.js 的 record），不花錢；已經上傳到平台的會用到額度，擁有者自己到「更新影片資訊」按。
 */
import {cleanExtras, FACTORY, NOTHING, SHELF_TAGS, TARGETS, UNFIXED} from '../web/js/fields.js';
import {withDb} from './db.js';
import {readMine} from './fields.js';
import {HttpError, json, readJson} from './http.js';
import {formOf, settingsOf} from './sync.js';

const sourcesOf = async (env, member) => (await withDb(env, db => db.prepare('SELECT id, name, settings FROM downloadstarry_sync_sources WHERE userId = ? ORDER BY createdAt').bind(member.id).all())).results
  .map(({settings, ...source}) => ({...source, settings: settingsOf(settings)}));

/** 每個視頻號現在的設定，以及已經上傳、還沒換成現在設定的各有幾支。 */
export async function readTags(env, member) {
  const sources = await sourcesOf(env, member), names = Object.keys(TARGETS), mine = (await readMine(env, member))?.extras || NOTHING;
  const counts = sources.length ? await env.STARRY_ID_DB.batch(sources.map(({id, settings}) => env.STARRY_ID_DB.prepare(`
    SELECT ${names.map(name => `COALESCE(SUM(json_extract(done, '$.${name}.id') > '' AND json_extract(done, '$.${name}.form') IS NOT ?), 0) AS ${name}`).join(', ')}
    FROM downloadstarry_sync_videos WHERE sourceId = ?`).bind(...names.map(name => formOf(settings, name)), id))) : [];
  return json({
    options: SHELF_TAGS, mine: {shelf: mine.shelf, tags: mine.tags},
    sources: sources.map(({id, name, settings: {extras, hidden}}, index) => ({id, name, hidden, shelf: extras.shelf, tags: extras.tags, old: counts[index].results[0]})),
  });
}

/** {shelf, tags}：只送要改的。全部視頻號（包含隱藏的）和擁有者的預設一起改。 */
export async function changeTags(request, env, member) {
  const {shelf, tags} = await readJson(request), change = {...(shelf !== undefined && {shelf}), ...(tags !== undefined && {tags})}, db = env.STARRY_ID_DB;
  if (!Object.keys(change).length) throw new HttpError(400, '缺少 shelf 或 tags');
  if (shelf !== undefined && !Object.hasOwn(SHELF_TAGS, shelf)) throw new HttpError(400, `shelf 只能是 ${Object.keys(SHELF_TAGS).join('、')}`);
  const sources = await sourcesOf(env, member), mine = await readMine(env, member) || {fields: FACTORY, extras: NOTHING, fixed: UNFIXED};
  await db.batch([
    ...sources.map(({id, settings}) => db.prepare("UPDATE downloadstarry_sync_sources SET settings = json_set(settings, '$.extras', json(?)) WHERE id = ?").bind(JSON.stringify(cleanExtras(change, settings.extras)), id)),
    db.prepare("INSERT INTO downloadstarry_preferences (userId, name, value) VALUES (?, 'fields', ?) ON CONFLICT(userId, name) DO UPDATE SET value = excluded.value").bind(member.id, JSON.stringify({...mine, extras: cleanExtras(change, mine.extras)})),
  ]);
  return readTags(env, member);
}
