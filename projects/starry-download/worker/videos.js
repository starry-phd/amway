/** 影片庫：同步帳號裡的每一支影片、整體狀況，以及在各平台的結果。網站的「影片庫」和其他 App 都用這裡。 */
import {withDb} from './db.js';
import {HttpError, json} from './http.js';
import {simplify} from './simplified.js';
import {chosen, plain, settingsOf} from './sync.js';

const SIZE = 100;
const STATUSES = ['waiting', 'working', 'done', 'failed', 'skipped'];
/** synced 選的平台都有了、partial 只傳到一部分平台（例如有平台還沒連接）、excluded 是不符合第二階段條件的（太短或太長、標題有不要的字、沒勾選的合集、不在任何一批裡、圖文）。雲端硬碟是第一階段，不影響狀況。 */
const STATES = ['synced', 'partial', 'waiting', 'working', 'failed', 'excluded'];

/** 選的平台裡，有還沒處理過這支影片的。status 是 done 只代表目前連接的平台都傳好了。 */
const MISSING = "EXISTS (SELECT 1 FROM json_each(?4) t WHERE json_type(v.done, '$.' || t.value) IS NULL)";
/** 至少有一個平台已經有這支影片。 */
const SOMEWHERE = "EXISTS (SELECT 1 FROM json_each(v.done) e WHERE e.key != 'gdrive' AND json_extract(e.value, '$.error') IS NULL AND json_extract(e.value, '$.sending') IS NULL)";

/** 排序。長度不明的影片放最後。 */
const SORTS = {new: 'publishedAt DESC', old: 'publishedAt ASC', longest: 'duration DESC', shortest: 'duration = 0, duration ASC'};
const bound = value => Math.min(1e6, Math.max(0, Math.round(Number(value)) || 0));

const taipei = seconds => seconds ? new Date((seconds + 28800) * 1000).toISOString().replace('.000Z', '+08:00') : null;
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
  const status = query.get('status') || '', state = query.get('state') || '', raw = query.get('raw') === '1', sort = query.get('sort') || 'new', [least, most] = ['min', 'max'].map(name => bound(query.get(name)));
  if (status && !STATUSES.includes(status)) throw new HttpError(400, `status 只能是 ${STATUSES.join('、')}`);
  if (state && !STATES.includes(state)) throw new HttpError(400, `state 只能是 ${STATES.join('、')}`);
  if (!Object.hasOwn(SORTS, sort)) throw new HttpError(400, `sort 只能是 ${Object.keys(SORTS).join('、')}`);
  const values = [id, query.get('list') || '', await search(env, id, query.get('q')), JSON.stringify(settings.targets)];
  const videos = `WITH videos AS (
    SELECT v.*, CASE WHEN v.status = 'done' THEN CASE WHEN ${MISSING} THEN 'partial' ELSE 'synced' END WHEN v.status = 'skipped' OR NOT ${chosen(settings)} THEN 'excluded'
      WHEN v.status IN ('failed', 'working') THEN v.status WHEN ${SOMEWHERE} THEN 'partial' ELSE 'waiting' END AS state
    FROM downloadstarry_sync_videos v WHERE v.sourceId = ?1${least ? ` AND v.duration >= ${least}` : ''}${most ? ` AND v.duration > 0 AND v.duration < ${most}` : ''}
      AND (?2 = '' OR EXISTS (SELECT 1 FROM downloadstarry_sync_members m WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId AND m.listId = ?2))
      AND (?3 IS NULL OR v.videoId IN (SELECT value FROM json_each(?3))))`;
  const [{results}, {results: groups}] = await withDb(env, db => db.batch([
    db.prepare(`${videos} SELECT videoId, title, publishedAt, duration, error, done, state, CASE state WHEN 'excluded' THEN 'skipped' ELSE status END AS status,
        (SELECT json_group_array(m.listId) FROM downloadstarry_sync_members m WHERE m.sourceId = videos.sourceId AND m.videoId = videos.videoId) AS lists
        ${raw ? ', (SELECT data FROM downloadstarry_sync_raw r WHERE r.sourceId = videos.sourceId AND r.videoId = videos.videoId) AS raw' : ''}
      FROM videos WHERE (?5 = '' OR state = ?5) AND (?6 = '' OR CASE state WHEN 'excluded' THEN 'skipped' ELSE status END = ?6)
      ORDER BY ${SORTS[sort]}, publishedAt DESC, videoId DESC LIMIT ?7 OFFSET ?8`).bind(...values, state, status, SIZE + 1, (page - 1) * SIZE),
    db.prepare(`${videos} SELECT state, COUNT(*) AS total, SUM(duration) AS seconds FROM videos GROUP BY state`).bind(...values),
  ]));
  const counts = Object.fromEntries(STATES.map(name => [name, groups.find(group => group.state === name)?.total || 0]));
  return json({
    videos: results.slice(0, SIZE).map(video => ({
      id: video.videoId, title: video.title, publishedAt: taipei(video.publishedAt), duration: video.duration || null, state: video.state, status: video.status, error: video.error,
      platforms: platformsOf(video.done, [...drive, ...video.state === 'excluded' ? [] : settings.targets]), lists: JSON.parse(video.lists), links: linksOf(video.done), ...(raw && {raw: JSON.parse(video.raw || 'null')}),
    })),
    counts: {all: Object.values(counts).reduce((sum, value) => sum + value, 0), ...counts}, seconds: groups.reduce((sum, group) => sum + (!state || group.state === state ? group.seconds : 0), 0), page, more: results.length > SIZE,
  });
}
