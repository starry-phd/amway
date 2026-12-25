/**
 * 擁有者自己替影片分類：對沒有分類的影片提出三個建議，由擁有者決定放進哪個分類，也可以新增分類或再移出來。
 * 每支影片只能屬於一個分類，也就是一個播放清單（擁有者 2026-12-25 指定）。
 * 只用資料庫裡已經有的資料，不查微信也不付費。微信已經分好的也能改放（move）；重新讀微信的清單時只增不減，自己分的不會被蓋掉。
 */
import {isVague, NOT_VAGUE} from '../web/js/category.js';
import {withDb} from './db.js';
import {HttpError, json, readJson, sha256} from './http.js';
import {simplify} from './simplified.js';
import {followMoves} from './rewrite.js';
import {cleanName, owned, tickList} from './sources.js';
import {suggest} from './suggest.js';
import {eligible, hurry, MEMBERS, plain, settingsOf, spare, toTraditional, unfiled} from './sync.js';

const CAPTION = 200; // 說明文字看前面幾個字
const TAGS = 6; // 每支影片最多回傳幾個標籤
const OWN = 'own-'; // 自己新增的分類，編號由名稱決定：刪掉以後再加同名的，雲端硬碟才會用回同一個資料夾
const LAST = 1000; // 排在微信的分類後面

/** 全部分類，以及各有幾支影片。 */
const listsOf = (db, id) => db.prepare(`
  SELECT l.listId, l.name, l.enabled, COUNT(v.videoId) AS total FROM downloadstarry_sync_lists l
    LEFT JOIN downloadstarry_sync_members m ON m.sourceId = l.sourceId AND m.listId = l.listId LEFT JOIN downloadstarry_sync_videos v ON v.sourceId = m.sourceId AND v.videoId = m.videoId AND v.status != 'skipped'
  WHERE l.sourceId = ? GROUP BY l.listId ORDER BY l.position, l.name`).bind(id);
const showLists = rows => rows.map(({listId, name, total, enabled}) => ({id: listId, name, total, enabled: Boolean(enabled), own: listId.startsWith(OWN)}));

const rowsOf = (db, id, settings) => [
  listsOf(db, id),
  db.prepare('SELECT videoId, json_group_array(listId) AS lists FROM downloadstarry_sync_members WHERE sourceId = ? GROUP BY videoId').bind(id),
  db.prepare(`
    SELECT v.videoId, v.title, v.tags, v.publishedAt, v.duration, v.status, ${eligible(settings)} AS fits, ${spare} AS spare, COALESCE(f.fileId, '') != '' AS saved, substr(json_extract(f.draft, '$.caption'), 1, ${CAPTION}) AS caption
    FROM downloadstarry_sync_videos v LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
    WHERE v.sourceId = ? AND v.status != 'skipped' ORDER BY v.publishedAt DESC, v.videoId
  `).bind(id),
  db.prepare('SELECT videoId, listId, filed FROM downloadstarry_sync_sorted WHERE sourceId = ? AND gone = 0').bind(id),
];

/** 全部分類、沒有分類的影片與建議、擁有者自己分好的影片。 */
export async function readSort(env, member, id) {
  const settings = settingsOf((await owned(env, member, id)).settings);
  const [lists, members, rows, sorted] = (await withDb(env, db => db.batch(rowsOf(db, id, settings)))).map(({results}) => results);
  const inside = new Map(members.map(({videoId, lists: mine}) => [videoId, JSON.parse(mine)])), mine = new Map();
  for (const {videoId, listId, filed} of sorted) mine.set(videoId, {lists: [...mine.get(videoId)?.lists || [], listId], filed: Boolean(filed) && (mine.get(videoId)?.filed ?? true)});
  const videos = rows.map(row => ({...row, tags: JSON.parse(row.tags), caption: row.caption || '', lists: inside.get(row.videoId) || []}));
  // 分類還沒勾選要傳時，勾起來會多傳幾支：符合其他條件、還沒傳過，也沒有放在別的有勾選的分類裡。
  const open = new Set(lists.filter(({enabled}) => enabled).map(({listId}) => listId)), more = new Map();
  for (const video of videos) if (video.fits && video.status !== 'done' && !video.lists.some(list => open.has(list))) for (const list of video.lists) more.set(list, (more.get(list) || 0) + 1);
  const about = ({videoId, title, publishedAt, duration, saved, fits, status}) => ({id: videoId, title: Array.from(title).slice(0, 80).join(''), publishedAt: publishedAt * 1000, duration, saved: Boolean(saved), fits: Boolean(fits), sent: status === 'done'});
  return json({
    lists: showLists(lists).map(list => ({...list, more: more.get(list.id) || 0})),
    videos: [...suggest(lists.map(({listId, name}) => ({id: listId, name})), videos.filter(({spare: twin, lists: inside}) => !twin || inside.length))].map(([video, {level, picks}]) => {
      // 對得上的標籤排前面，其餘的補到 TAGS 個。
      const useful = [...new Set([...picks.flatMap(({tags}) => tags), ...video.tags.keys()])].slice(0, TAGS), shown = new Map(useful.map((from, to) => [from, to]));
      return {...about(video), tags: useful.map(index => video.tags[index]), level, picks: picks.map(({list, by, tags}) => ({list, by, tags: tags.filter(tag => shown.has(tag)).map(tag => shown.get(tag))}))};
    }),
    sorted: videos.filter(({videoId}) => mine.has(videoId)).map(video => ({...about(video), ...mine.get(video.videoId)})),
  });
}

const LIMIT = 10000;
function cleanChanges(changes) {
  if (changes === undefined) return [];
  if (!Array.isArray(changes) || changes.length > 200) throw new HttpError(400, '資料格式不正確');
  return changes.map(change => {
    const videos = Array.isArray(change?.videos) ? [...new Set(change.videos.map(String))] : [];
    if (!videos.length || videos.length > LIMIT || videos.some(video => !/^\d{1,32}$/.test(video))) throw new HttpError(400, 'videos 要填影片編號');
    return {list: String(change.list ?? ''), name: cleanName(change.name ?? '', 30), send: change.send === true, move: change.move === true, videos: JSON.stringify(videos)};
  });
}

/** 名稱相同（不分繁體簡體、空白與符號）的就用現有的分類，沒有的才新增。 */
async function findOrMake(env, id, changes, lists) {
  const same = name => plain(simplify(name)), known = new Map(lists.map(({listId, name}) => [same(name), listId])), db = env.STARRY_ID_DB, made = [];
  const names = changes.filter(({list}) => !list).map(({name}) => name);
  if (names.some(name => !same(name))) throw new HttpError(400, '請填分類的名稱');
  if (names.some(isVague)) throw new HttpError(400, NOT_VAGUE);
  const local = names.length ? await toTraditional(env, names) : [];
  for (const change of changes) {
    if (change.list) {
      if (!lists.some(({listId}) => listId === change.list)) throw new HttpError(404, '找不到這個分類，請重新整理頁面');
      continue;
    }
    const name = local.shift(), key = same(name);
    if (!known.has(key)) {
      const listId = `${OWN}${(await sha256(key)).slice(0, 24)}`;
      known.set(key, listId);
      made.push(db.prepare('INSERT OR IGNORE INTO downloadstarry_sync_lists (sourceId, listId, topic, topicType, name, enabled, position) VALUES (?, ?, ?, 0, ?, 0, ?)')
        .bind(id, listId, name, name, LAST + lists.length + made.length));
    }
    change.list = known.get(key);
  }
  return made;
}

/** 每支影片只能屬於一個分類：要換的要用 move，或在同一次從原本的移出來。本來就在那個分類裡的不必改放，免得平台上白白更新一次。 */
async function onlyOne(env, id, add, remove) {
  const to = new Map(), moving = new Set(add.filter(({move}) => move).flatMap(({videos}) => JSON.parse(videos)));
  for (const {list, videos} of add) for (const video of JSON.parse(videos)) {
    if ((to.get(video) ?? list) !== list) throw new HttpError(400, '每支影片只能屬於一個播放清單，同一支不能放進兩個分類');
    to.set(video, list);
  }
  const {results} = await withDb(env, db => db.prepare(`
    SELECT m.videoId, m.listId, EXISTS (SELECT 1 FROM downloadstarry_sync_sorted s WHERE s.sourceId = m.sourceId AND s.videoId = m.videoId AND s.listId = m.listId AND s.gone = 0) AS mine
    FROM json_each(?2) j CROSS JOIN ${MEMBERS} ON m.sourceId = ?1 AND m.videoId = j.value`).bind(id, JSON.stringify([...to.keys()])).all());
  const out = new Set(remove.flatMap(({list, videos}) => JSON.parse(videos).map(video => `${list} ${video}`)));
  const stuck = results.filter(({videoId, listId, mine}) => listId !== to.get(videoId) && !moving.has(videoId) && !(mine && out.has(`${listId} ${videoId}`))).length;
  if (stuck) throw new HttpError(409, `每支影片只能屬於一個播放清單，有 ${stuck} 支已經在別的分類裡。要換分類請加上 move: true`);
  const here = new Map(results.map(({videoId, listId}) => [videoId, listId]));
  for (const change of add) if (change.move) change.videos = JSON.stringify(JSON.parse(change.videos).filter(video => here.get(video) !== change.list));
}

/**
 * add：放進分類（list 是現有的編號，或用 name 新增；send 是這個分類也要同步到影音平台），回傳的 to 依序是放到哪個分類。
 * add 加上 move：已經有分類的（包含微信分好的）也改放過來，已經上傳的在平台上跟著換。
 * remove：把自己分的移出來，微信分好的只能改放。
 */
export async function changeSort(request, env, ctx, member, id) {
  await owned(env, member, id);
  const input = await readJson(request), [add, remove] = [cleanChanges(input.add), cleanChanges(input.remove)];
  if (!add.length && !remove.length) throw new HttpError(400, '沒有要改的影片');
  const {results: lists} = await withDb(env, db => db.prepare('SELECT listId, name, enabled FROM downloadstarry_sync_lists WHERE sourceId = ?').bind(id).all());
  const made = await findOrMake(env, id, add, lists), now = Date.now();
  if (add.length) await onlyOne(env, id, add, remove);
  const taken = "(SELECT s.videoId FROM json_each(?3) j CROSS JOIN downloadstarry_sync_sorted s ON s.sourceId = ?1 AND s.videoId = j.value AND s.listId = ?2 AND s.gone = 0)";
  const moves = add.filter(({move}) => move), moved = [...new Set(moves.flatMap(({videos}) => JSON.parse(videos)))], db = env.STARRY_ID_DB;
  const parts = [
    made,
    remove.flatMap(({list, videos}) => [
      db.prepare(`DELETE FROM downloadstarry_sync_members WHERE sourceId = ?1 AND listId = ?2 AND videoId IN ${taken}`).bind(id, list, videos),
      db.prepare(`UPDATE downloadstarry_sync_sorted SET gone = 1, filed = 0, at = ?4 WHERE sourceId = ?1 AND listId = ?2 AND gone = 0 AND videoId IN (SELECT value FROM json_each(?3)) RETURNING videoId`).bind(id, list, videos, now),
      // 自己新增的分類沒有影片了就拿掉。已經建立 YouTube 播放清單的留著，以後再用才接得上。
      db.prepare(`DELETE FROM downloadstarry_sync_lists WHERE sourceId = ?1 AND listId = ?2 AND listId LIKE '${OWN}%' AND youtubeId = '' AND NOT EXISTS (SELECT 1 FROM downloadstarry_sync_members m WHERE m.sourceId = ?1 AND m.listId = ?2)`).bind(id, list),
    ]),
    // 改放：先從原本的分類拿出來。記成 gone，雲端硬碟的檔案才會跟著搬。
    moves.flatMap(({list, videos}) => [
      db.prepare(`
        INSERT INTO downloadstarry_sync_sorted (sourceId, videoId, listId, at, gone) SELECT ?1, m.videoId, m.listId, ?4, 1
        FROM json_each(?3) j CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value CROSS JOIN ${MEMBERS} ON m.sourceId = ?1 AND m.videoId = v.videoId WHERE v.status != 'skipped' AND m.listId != ?2
        ON CONFLICT (sourceId, videoId, listId) DO UPDATE SET at = excluded.at, gone = 1, filed = 0 RETURNING videoId
      `).bind(id, list, videos, now),
      db.prepare(`DELETE FROM downloadstarry_sync_members WHERE sourceId = ?1 AND videoId IN (SELECT value FROM json_each(?3)) AND listId != ?2
        AND EXISTS (SELECT 1 FROM downloadstarry_sync_sorted s WHERE s.sourceId = ?1 AND s.videoId = downloadstarry_sync_members.videoId AND s.listId = downloadstarry_sync_members.listId AND s.gone = 1)`).bind(id, list, videos),
    ]),
    add.filter(({send}) => send).flatMap(({list}) => tickList(db, id, lists.find(({listId}) => listId === list) || {listId: list}, true)),
    add.flatMap(({list, videos, move}) => [
      // 已經有分類的（微信分的，或之前自己分的）不再放。
      db.prepare(`
        INSERT INTO downloadstarry_sync_sorted (sourceId, videoId, listId, at) SELECT ?1, v.videoId, ?2, ?4 FROM json_each(?3) j CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value
        WHERE v.status != 'skipped' AND ${unfiled('?1', 'v.videoId')}
        ON CONFLICT (sourceId, videoId, listId) DO UPDATE SET at = excluded.at, gone = 0, filed = 0 RETURNING videoId
      `).bind(id, list, videos, now),
      db.prepare(`INSERT INTO downloadstarry_sync_members (sourceId, listId, videoId) SELECT ?1, ?2, t.videoId FROM ${taken} t WHERE ${unfiled('?1', 't.videoId')} ON CONFLICT DO NOTHING`).bind(id, list, videos),
      // 還沒傳的本來就在等，符合條件就會自動輪到；已經上傳的重新排入，只補播放清單。沒有勾選要傳的分類不會有播放清單。
      // 改放的由 followMoves 換，不符合「要傳哪些影片」的也會換。
      ...move ? [] : [db.prepare(`UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0 WHERE sourceId = ?1 AND videoId IN ${taken} AND +status = 'done'
        AND EXISTS (SELECT 1 FROM downloadstarry_sync_lists l WHERE l.sourceId = ?1 AND l.listId = ?2 AND l.enabled = 1)`).bind(id, list, videos)],
    ]),
    moved.length ? [
      db.prepare(`DELETE FROM downloadstarry_sync_lists WHERE sourceId = ?1 AND listId LIKE '${OWN}%' AND youtubeId = '' AND NOT EXISTS (SELECT 1 FROM downloadstarry_sync_members m WHERE m.sourceId = ?1 AND m.listId = downloadstarry_sync_lists.listId)
        AND listId IN (SELECT s.listId FROM json_each(?2) j CROSS JOIN downloadstarry_sync_sorted s ON s.sourceId = ?1 AND s.videoId = j.value AND s.gone = 1)`).bind(id, JSON.stringify(moved)),
      ...followMoves(db, id, moved, now),
    ] : [],
  ];
  const results = await withDb(env, () => db.batch(parts.flat()));
  if (moved.length) ctx.waitUntil(hurry(env, ctx, id).catch(error => console.error('moved videos not updated', error)));
  /** 第幾段改了幾列。 */
  const count = part => { const start = parts.slice(0, part).flat().length; return results.slice(start, start + parts[part].length).reduce((sum, {results: rows}) => sum + (rows?.length || 0), 0); };
  return json({added: count(4), removed: count(1), moved: count(2), to: add.map(({list}) => list), lists: showLists((await listsOf(env.STARRY_ID_DB, id).all()).results)});
}
