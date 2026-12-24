/**
 * 單次同步：第二階段關著的時候，擁有者按一下才傳，傳完這些就停。
 * 要傳哪些在按下去的時候就選好，記在 downloadstarry_sync_turns；之後才符合條件的影片不會跟著傳。
 * settings.once 是 {at: 什麼時候按的, total: 選了幾支, over: 什麼時候傳完}，重新打開第二階段或按停止就清掉。
 */
import {withDb} from './db.js';
import {HttpError} from './http.js';
import {chosen, queue, sent} from './sync.js';

const DAY = 86400000;
const TURNS = 'downloadstarry_sync_turns';

/** 還在傳。 */
export const sending = ({once}) => Boolean(once && !once.over);
/** 只選這一次要傳的，接在查 downloadstarry_sync_videos v 的條件後面。 */
export const picked = `EXISTS (SELECT 1 FROM ${TURNS} t WHERE t.sourceId = v.sourceId AND t.videoId = v.videoId)`;

/** 選出這一次要傳的影片，照第二階段的順序。count 沒有填就是全部。回傳 settings.once。 */
export async function pickOnce(env, id, settings, connected, count) {
  if (settings.publish) throw new HttpError(400, '「同步到影音平台」已經打開，會自動傳，不必單次同步');
  if (sending(settings)) throw new HttpError(409, '上一次的單次同步還沒傳完');
  const most = count === undefined ? 1e6 : Number(count);
  if (!Number.isInteger(most) || most < 1) throw new HttpError(400, 'count 要填 1 以上的整數');
  const [, {results}] = await withDb(env, db => db.batch([
    db.prepare(`DELETE FROM ${TURNS} WHERE sourceId = ?`).bind(id),
    db.prepare(`
      INSERT INTO ${TURNS} (sourceId, videoId) SELECT v.sourceId, v.videoId FROM downloadstarry_sync_videos v LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
      WHERE v.sourceId = ? AND v.status IN ('waiting', 'working') AND NOT ${sent(connected)} AND ${chosen(settings)}
      ORDER BY COALESCE(f.fileId, '') = '', v.fresh DESC, ${queue(settings)} LIMIT ? RETURNING videoId
    `).bind(id, most),
  ]));
  if (!results.length) throw new HttpError(400, '沒有要傳的影片：符合條件的都傳過了，或還沒勾要傳的播放清單');
  return {at: Date.now(), total: results.length};
}

/** 選好的都傳完、或不再符合條件了，就停下來。 */
export async function endOnce(env, id, settings) {
  if (!sending(settings)) return;
  const left = await env.STARRY_ID_DB.prepare(`
    SELECT 1 FROM ${TURNS} t CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = t.sourceId AND v.videoId = t.videoId WHERE t.sourceId = ? AND v.status IN ('waiting', 'working') AND ${chosen(settings)} LIMIT 1
  `).bind(id).first();
  // 這時候可能已經停止又重新按了一次，所以只改同一次的。
  if (!left) await env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_sources SET settings = json_set(settings, '$.once.over', ?) WHERE id = ? AND json_extract(settings, '$.once.at') = ?").bind(Date.now(), id, settings.once.at).run();
}

/** 給網頁看的進度。傳完一天以後就不再提。 */
export async function describeOnce(env, id, {once}, connected, now = Date.now()) {
  if (!once || once.over < now - DAY) return null;
  const {results: [found]} = await withDb(env, db => db.prepare(`
    SELECT SUM(${sent(connected)}) AS done, SUM(v.status = 'failed') AS failed FROM ${TURNS} t CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = t.sourceId AND v.videoId = t.videoId WHERE t.sourceId = ?
  `).bind(id).all());
  return {at: once.at, total: once.total, over: once.over || 0, done: found.done || 0, failed: found.failed || 0};
}
