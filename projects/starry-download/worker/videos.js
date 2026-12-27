/** 影片庫：同步帳號裡的每一支影片、整體狀況，以及在各平台的結果。網站的「影片庫」和其他 App 都用這裡。 */
import {withDb} from './db.js';
import {HttpError, json} from './http.js';
import {simplify} from './simplified.js';
import {TRIES} from './backup.js';
import {chosen, kept, lower, MEMBERS, plain, settingsOf, spare, unsorted} from './sync.js';

/** 正在永久刪除的（worker/erase.js），影片庫不再列出。 */
export const ERASING = '正在永久刪除';
const SIZE = 100;
const STATUSES = ['waiting', 'working', 'done', 'failed', 'skipped'];
/** synced 選的平台都有了、partial 只傳到一部分平台（例如有平台還沒連接）、unsorted 還沒有分類（分類後才會傳）、excluded 是不符合第二階段條件的（太短或太長、標題有不要的字、沒勾選的合集、不在任何一批裡、圖文）。雲端硬碟是第一階段，不影響狀況。 */
const STATES = ['synced', 'partial', 'waiting', 'working', 'failed', 'unsorted', 'excluded'];

/** 選的平台裡，有還沒處理過這支影片的。status 是 done 只代表目前連接的平台都傳好了。 */
const MISSING = "EXISTS (SELECT 1 FROM json_each(?4) t WHERE json_type(v.done, '$.' || t.value) IS NULL)";
/** 至少有一個平台已經有這支影片。 */
const SOMEWHERE = "EXISTS (SELECT 1 FROM json_each(v.done) e WHERE e.key != 'gdrive' AND json_extract(e.value, '$.error') IS NULL AND json_extract(e.value, '$.sending') IS NULL)";

/** 排序。長度不明、還沒存到雲端硬碟（不知道實際大小）的影片放最後。 */
const SORTS = {new: 'publishedAt DESC', old: 'publishedAt ASC', longest: 'duration DESC', shortest: 'duration = 0, duration ASC', largest: 'size DESC', smallest: 'size = 0, size ASC'};
const MB = 1048576;
const bound = value => Math.min(1e6, Math.max(0, Math.round(Number(value)) || 0));

export const taipei = seconds => seconds ? new Date((seconds + 28800) * 1000).toISOString().replace('.000Z', '+08:00') : null;
const urlOf = (platform, item) => item.url || (platform === 'youtube' && item.id ? `https://youtu.be/${item.id}` : '');
export const linksOf = done => Object.entries(JSON.parse(done)).map(([platform, item]) => ({platform, url: urlOf(platform, item)})).filter(({url}) => url);

/** 這支影片在每個平台怎麼樣了：要同步的平台都列出來，還沒傳的是 waiting。 */
function platformsOf(done, wanted) {
  const states = JSON.parse(done);
  return Object.fromEntries([...new Set([...wanted, ...Object.keys(states)])].map(name => {
    const item = states[name], url = item && urlOf(name, item);
    return [name, {
      state: !item ? 'waiting' : item.error ? 'failed' : item.sending ? 'working' : 'done',
      ...(url && {url}), ...(item?.privacy && {privacy: item.privacy}), ...(item?.error && {error: item.error}), ...(item?.note && {note: item.note}),
    }];
  }));
}

/** 標題含有每一個字詞的影片，不分繁簡體、大小寫與標點。沒有要搜尋時回傳 null。 */
async function search(env, id, words) {
  const wanted = String(words ?? '').slice(0, 100).split(/[^\p{L}\p{M}\p{N}]+/u).map(word => plain(simplify(word))).filter(Boolean);
  if (!wanted.length) return null;
  const {results} = await env.STARRY_ID_DB.prepare('SELECT videoId, title FROM downloadstarry_sync_videos WHERE sourceId = ?').bind(id).all();
  return JSON.stringify(results.filter(({title}) => {
    const text = plain(simplify(title));
    return wanted.every(word => text.includes(word));
  }).map(({videoId}) => videoId));
}

export async function readVideos(request, env, member, id) {
  const source = await withDb(env, db => db.prepare('SELECT settings FROM downloadstarry_sync_sources WHERE id = ? AND userId = ?').bind(id, member.id).first());
  if (!source) throw new HttpError(404, '找不到這個同步帳號');
  const settings = settingsOf(source.settings), drive = settings.backup ? ['gdrive'] : [];
  const query = new URL(request.url).searchParams, page = Math.min(10000, Math.max(1, Math.round(Number(query.get('page'))) || 1));
  const status = query.get('status') || '', wanted = (query.get('state') || '').split(',').filter(Boolean), raw = query.get('raw') === '1', low = query.get('low') === '1', sort = query.get('sort') || 'new', [least, most, light, heavy] = ['min', 'max', 'minMB', 'maxMB'].map(name => bound(query.get(name)));
  if (status && !STATUSES.includes(status)) throw new HttpError(400, `status 只能是 ${STATUSES.join('、')}`);
  if (wanted.some(state => !STATES.includes(state))) throw new HttpError(400, `state 只能是 ${STATES.join('、')}`);
  if (!Object.hasOwn(SORTS, sort)) throw new HttpError(400, `sort 只能是 ${Object.keys(SORTS).join('、')}`);
  const order = `${SORTS[sort]}, publishedAt DESC, videoId DESC`;
  const values = [id, query.get('list') || '', await search(env, id, query.get('q')), JSON.stringify(settings.targets)];
  const videos = `WITH videos AS (
    SELECT v.*, MAX(0, COALESCE(f.size, 0)) AS size, CASE WHEN ${lower} OR ${kept} THEN v.best END AS better, ${kept} AS kept, COALESCE(f.tries, 0) < ${TRIES} AS again, CASE WHEN v.status = 'done' THEN CASE WHEN ${MISSING} THEN 'partial' ELSE 'synced' END WHEN v.status = 'skipped' OR ${spare} THEN 'excluded' WHEN ${unsorted} THEN 'unsorted' WHEN NOT ${chosen(settings)} THEN 'excluded'
      WHEN v.status IN ('failed', 'working') THEN v.status WHEN ${SOMEWHERE} THEN 'partial' ELSE 'waiting' END AS state
    FROM downloadstarry_sync_videos v LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
    WHERE v.sourceId = ?1 AND v.error IS NOT '${ERASING}'${low ? ` AND (${lower} OR ${kept})` : ''}${light ? ` AND f.size >= ${light * MB}` : ''}${heavy ? ` AND f.size > 0 AND f.size < ${heavy * MB}` : ''}${least ? ` AND v.duration >= ${least}` : ''}${most ? ` AND v.duration > 0 AND v.duration < ${most}` : ''}
      AND (?2 = '' OR EXISTS (SELECT 1 FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId AND m.listId = ?2))
      AND (?3 IS NULL OR v.videoId IN (SELECT value FROM json_each(?3))))`;
  const [{results}, {results: groups}] = await withDb(env, db => db.batch([
    // 先選出這一頁，再查這一頁的合集與連結，不必每支影片都查。
    db.prepare(`${videos}, page AS (
      SELECT * FROM videos WHERE (?5 = '[]' OR state IN (SELECT value FROM json_each(?5))) AND (?6 = '' OR CASE WHEN state IN ('excluded', 'unsorted') THEN 'skipped' ELSE status END = ?6) ORDER BY ${order} LIMIT ?7 OFFSET ?8)
      SELECT videoId, title, publishedAt, duration, size, better, kept, again, error, done, state, CASE WHEN state IN ('excluded', 'unsorted') THEN 'skipped' ELSE status END AS status,
        (SELECT json_group_array(m.listId) FROM ${MEMBERS} WHERE m.sourceId = page.sourceId AND m.videoId = page.videoId) AS lists,
        (SELECT url FROM downloadstarry_sync_shares s WHERE s.sourceId = page.sourceId AND s.videoId = page.videoId) AS share
        ${raw ? ', (SELECT data FROM downloadstarry_sync_raw r WHERE r.sourceId = page.sourceId AND r.videoId = page.videoId) AS raw' : ''}
      FROM page ORDER BY ${order}`).bind(...values, JSON.stringify(wanted), status, SIZE + 1, (page - 1) * SIZE),
    db.prepare(`${videos} SELECT state, COUNT(*) AS total, SUM(duration) AS seconds, SUM(size) AS bytes FROM videos GROUP BY state`).bind(...values),
  ]));
  const sum = name => groups.reduce((total, group) => total + (!wanted.length || wanted.includes(group.state) ? group[name] : 0), 0);
  const counts = Object.fromEntries(STATES.map(name => [name, groups.find(group => group.state === name)?.total || 0]));
  return json({
    videos: results.slice(0, SIZE).map(video => ({
      id: video.videoId, title: video.title, publishedAt: taipei(video.publishedAt), duration: video.duration || null, size: video.size || null, better: video.better, ...(video.better && {refetch: Boolean(video.again), kept: Boolean(video.kept), asked: Boolean(JSON.parse(video.done).gdrive?.asked)}), state: video.state, status: video.status, error: video.error,
      platforms: platformsOf(video.done, [...drive, ...['excluded', 'unsorted'].includes(video.state) ? [] : settings.targets]), lists: JSON.parse(video.lists), links: linksOf(video.done), share: video.share ?? null, ...(raw && {raw: JSON.parse(video.raw || 'null')}),
    })),
    counts: {all: Object.values(counts).reduce((sum, value) => sum + value, 0), ...counts}, seconds: sum('seconds'), bytes: sum('bytes'), page, more: results.length > SIZE,
  });
}
