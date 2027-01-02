/**
 * 擁有者自己替影片分類：對沒有分類的影片提出三個建議，由擁有者決定放進哪個分類，也可以新增分類或再移出來。
 * 每支影片只能屬於一個分類，也就是一個播放清單（擁有者 2026-12-25 指定）。
 * 只用資料庫裡已經有的資料，不查微信也不付費。微信已經分好的也能改放（move）；重新讀微信的清單時只增不減，自己分的不會被蓋掉。
 */
import {isVague, NOT_VAGUE} from '../web/js/category.js';
import {withDb} from './db.js';
import {HttpError, json, readJson, sha256} from './http.js';
import {simplify} from './simplified.js';
import {fileNameOf, renameShelfFolder} from './drive.js';
import {followMoves, followName} from './rewrite.js';
import {cleanName, owned, tickList} from './sources.js';
import {explain, suggest} from './suggest.js';
import {eligible, hurry, listTitle, MEMBERS, plain, settingsOf, spare, toTraditional, unfiled} from './sync.js';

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
    SELECT v.videoId, v.title, v.tags, v.publishedAt, v.duration, v.status, json_extract(v.done, '$.youtube.id') IS NOT NULL AS youtube, json_extract(v.done, '$.odysee.id') IS NOT NULL AND json_extract(v.done, '$.odysee.privacy') IS NOT 'public' AS odysee, ${eligible(settings)} AS fits, ${spare} AS spare, COALESCE(f.fileId, '') != '' AS saved, substr(json_extract(f.draft, '$.caption'), 1, ${CAPTION}) AS caption
    FROM downloadstarry_sync_videos v LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
    WHERE v.sourceId = ? AND v.status != 'skipped' ORDER BY v.publishedAt DESC, v.videoId
  `).bind(id),
  db.prepare('SELECT videoId, listId, filed FROM downloadstarry_sync_sorted WHERE sourceId = ? AND gone = 0').bind(id),
];

const known = lists => lists.map(({listId, name}) => ({id: listId, name, own: listId.startsWith(OWN)}));
const usable = videos => videos.filter(({spare, lists}) => !spare || lists.length);

/** 一支影片的判斷依據，讓擁有者自己看：檔名、完整的說明、# 標籤，以及每個建議對到哪些字、像哪幾支。點開才查，不查微信、不付費。 */
async function reasons(env, id, videoId, lists, videos, wanted) {
  const video = videos.find(one => one.videoId === videoId);
  if (!video) throw new HttpError(404, '找不到這支影片');
  const row = await env.STARRY_ID_DB.prepare("SELECT fileId, json_extract(draft, '$.caption') AS caption, json_extract(draft, '$.fields.\"微信合集\"') AS topic, json_extract(draft, '$.fields.\"標記地點\"') AS place FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId = ?").bind(id, videoId).first();
  const file = row?.fileId ? await fileNameOf(env, row.fileId).catch(() => null) : '';
  return {id: videoId, file, title: video.title, caption: row?.caption || '', tags: video.tags, topic: row?.topic || '', place: row?.place || '', reasons: explain(known(lists), videos, video, wanted.filter(list => lists.some(({listId}) => listId === list)))};
}

/** 全部分類、沒有分類的影片與建議、擁有者自己分好的影片。加上 ?list= 只看一個分類，改名、刪除、合併、要不要傳之前用；加上 ?video= 只看一支影片的判斷依據。 */
export async function readSort(request, env, member, id) {
  const query = new URL(request.url).searchParams, one = query.get('list'), asked = query.get('video');
  if (one) {
    await owned(env, member, id);
    const {listId, name, total, youtube, loose, odysee, youtubeId} = await shelfOf(env, id, one);
    return json({list: {id: listId, name, total, youtube: youtube || 0, loose: loose || 0, odysee: odysee || 0, made: Boolean(youtubeId)}});
  }
  const settings = settingsOf((await owned(env, member, id)).settings);
  const [lists, members, rows, sorted] = (await withDb(env, db => db.batch(rowsOf(db, id, settings)))).map(({results}) => results);
  const inside = new Map(members.map(({videoId, lists: mine}) => [videoId, JSON.parse(mine)])), mine = new Map();
  for (const {videoId, listId, filed} of sorted) mine.set(videoId, {lists: [...mine.get(videoId)?.lists || [], listId], filed: Boolean(filed) && (mine.get(videoId)?.filed ?? true)});
  const videos = rows.map(row => ({...row, tags: JSON.parse(row.tags), caption: row.caption || '', lists: inside.get(row.videoId) || []}));
  if (asked) return json({video: await reasons(env, id, asked, lists, usable(videos), (query.get('lists') || '').split(',').filter(Boolean).slice(0, 5))});
  // 分類還沒勾選要傳時，勾起來會多傳幾支：符合其他條件、還沒傳過，也沒有放在別的有勾選的分類裡。
  const open = new Set(lists.filter(({enabled}) => enabled).map(({listId}) => listId)), more = new Map();
  for (const video of videos) if (video.fits && video.status !== 'done' && !video.lists.some(list => open.has(list))) for (const list of video.lists) more.set(list, (more.get(list) || 0) + 1);
  const about = ({videoId, title, publishedAt, duration, saved, fits, status, youtube, odysee}) => ({id: videoId, title: Array.from(title).slice(0, 80).join(''), publishedAt: publishedAt * 1000, duration, saved: Boolean(saved), fits: Boolean(fits), sent: status === 'done', ...(youtube && {youtube: true}), ...(odysee && {odysee: true})}); // 已經在這兩個平台的，改放時要用到額度或 LBC
  return json({
    lists: showLists(lists).map(list => ({...list, more: more.get(list.id) || 0})),
    videos: [...suggest(known(lists), usable(videos))].map(([video, {level, picks}]) => {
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

/** 比對名稱：不分繁體簡體、空白與符號。 */
const same = name => plain(simplify(name));

/** 名稱相同的就用現有的分類，沒有的才新增。別的帳號有同名的也一樣，各自一個，不共用。 */
async function findOrMake(env, id, changes, lists) {
  const known = new Map(lists.map(({listId, name}) => [same(name), listId])), db = env.STARRY_ID_DB, made = [];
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
      // 以前用這個名稱建立的，可能已經改成別的名稱了：換一個編號，才不會放到那裡去。
      let listId = '';
      for (let turn = 0; !listId || lists.some(one => one.listId === listId); turn++) listId = `${OWN}${(await sha256(turn ? `${key}#${turn}` : key)).slice(0, 24)}`;
      known.set(key, listId);
      made.push(db.prepare('INSERT OR IGNORE INTO downloadstarry_sync_lists (sourceId, listId, topic, topicType, name, enabled, position) VALUES (?, ?, ?, 0, ?, 0, ?)')
        .bind(id, listId, name, name, LAST + lists.length + made.length));
    }
    change.list = known.get(key);
  }
  return made;
}

/** 一個分類，以及裡面有幾支、傳到平台的有幾支；loose 是在 YouTube、還沒放進這個播放清單的。 */
async function shelfOf(env, id, listId) {
  const row = await withDb(env, db => db.prepare(`
    SELECT l.*, COUNT(v.videoId) AS total, SUM(json_extract(v.done, '$.youtube.id') IS NOT NULL) AS youtube,
      SUM(json_extract(v.done, '$.youtube.id') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM json_each(v.done, '$.youtube.lists') e WHERE e.value = l.listId)) AS loose, SUM(json_extract(v.done, '$.odysee.id') IS NOT NULL AND json_extract(v.done, '$.odysee.privacy') IS NOT 'public') AS odysee
    FROM downloadstarry_sync_lists l LEFT JOIN downloadstarry_sync_members m ON m.sourceId = l.sourceId AND m.listId = l.listId LEFT JOIN downloadstarry_sync_videos v ON v.sourceId = m.sourceId AND v.videoId = m.videoId
    WHERE l.sourceId = ? AND l.listId = ? GROUP BY l.listId`).bind(id, listId).first());
  if (!row) throw new HttpError(404, '找不到這個分類，請重新整理頁面');
  return row;
}
/** 自己建立的才能改名和刪除，微信的分類名稱由對方決定。 */
function ownShelf(env, id, listId) {
  if (!String(listId).startsWith(OWN)) throw new HttpError(409, '微信的分類不能改名或刪除，只有自己建立的可以');
  return shelfOf(env, id, listId);
}

/** 建立一個還沒有影片的分類，預設不傳。 */
async function makeShelf(env, {id}, name) {
  const db = env.STARRY_ID_DB, {results: lists} = await withDb(env, () => db.prepare('SELECT listId, name FROM downloadstarry_sync_lists WHERE sourceId = ?').bind(id).all());
  const made = await findOrMake(env, id, [{list: '', name: cleanName(name, 30)}], lists);
  if (!made.length) throw new HttpError(409, '已經有同名的播放清單了');
  await db.batch(made);
  return '';
}

/** 整個併過去：裡面的影片全部改放到另一個分類（to 是編號，或用 name 新增），和一支一支改放相同。 */
async function mergeShelf(env, id, {list, to = '', name = '', send}) {
  if (list === to) throw new HttpError(400, '要選另一個播放清單');
  await shelfOf(env, id, list);
  const {results} = await env.STARRY_ID_DB.prepare("SELECT v.videoId FROM downloadstarry_sync_members m JOIN downloadstarry_sync_videos v ON v.sourceId = m.sourceId AND v.videoId = m.videoId WHERE m.sourceId = ? AND m.listId = ? AND v.status != 'skipped'").bind(id, list).all();
  return [{list: to, name, send, move: true, videos: results.map(({videoId}) => videoId)}];
}

/** 改名：雲端硬碟的資料夾、YouTube 的播放清單、Odysee 標題上的名稱都跟著換。回傳要告訴擁有者的事。 */
async function renameShelf(env, ctx, row, {list, name}) {
  const {id} = row, shelf = await ownShelf(env, id, list), settings = settingsOf(row.settings), wanted = cleanName(name ?? '', 30), db = env.STARRY_ID_DB;
  if (!same(wanted)) throw new HttpError(400, '請填分類的名稱');
  if (isVague(wanted)) throw new HttpError(400, NOT_VAGUE);
  const [fresh] = await toTraditional(env, [wanted]);
  if (fresh === shelf.name) throw new HttpError(400, '名稱沒有變');
  const {results: lists} = await db.prepare('SELECT listId, name FROM downloadstarry_sync_lists WHERE sourceId = ?').bind(id).all(), twin = lists.find(one => one.listId !== shelf.listId && same(one.name) === same(fresh));
  if (twin) throw new HttpError(409, `已經有「${twin.name}」了。要合併的話，請把影片改放過去`);
  const {folder} = JSON.parse(row.state);
  if (folder?.id) {
    try { await renameShelfFolder(env, folder.id, shelf.listId, fresh); } catch (error) {
      console.error('category folder not renamed', error);
      throw new HttpError(502, '暫時改不了 Google 雲端硬碟的資料夾名稱，請稍後再試');
    }
  }
  // 擁有者另外取過播放清單名稱的，那個名稱不變。
  const auto = one => listTitle(settings, {name: one, title: ''}), custom = shelf.title && shelf.title !== auto(shelf.name), title = custom ? shelf.title : shelf.youtubeId ? auto(fresh) : '';
  const {results: inside} = await db.prepare('SELECT videoId FROM downloadstarry_sync_members WHERE sourceId = ? AND listId = ?').bind(id, shelf.listId).all(), videos = inside.map(({videoId}) => videoId);
  await db.batch([
    db.prepare('UPDATE downloadstarry_sync_lists SET name = ?, topic = ?, title = ? WHERE sourceId = ? AND listId = ?').bind(fresh, fresh, title, id, shelf.listId),
    db.prepare('UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE sourceId = ?1 AND videoId IN (SELECT value FROM json_each(?2))').bind(id, JSON.stringify(videos)), // 資料檔裡的分類要更新
    ...shelf.odysee && !custom ? followName(db, id, videos, Date.now()) : [],
  ]);
  if (shelf.odysee && !custom) ctx.waitUntil(hurry(env, ctx, id).catch(error => console.error('titles not updated', error)));
  if (!shelf.youtubeId || custom) return '';
  const result = await env.YOUTUBE.renamePlaylist({id: shelf.youtubeId, title, channel: settings.youtubeChannel}).catch(error => ({ok: false, error: String(error?.message)}));
  if (!result.ok) console.error('YouTube playlist not renamed', result.status, result.error);
  return result.ok ? '' : `YouTube 播放清單的名稱沒有改成功，請到 YouTube 改成「${title}」`;
}

/** 刪掉自己建立的分類：裡面的影片變成沒有分類，檔案搬回「未分類」。平台上的影片與播放清單都不動。 */
async function dropShelf(env, {id}, listId) {
  await ownShelf(env, id, listId);
  const db = env.STARRY_ID_DB, now = Date.now();
  await db.batch([
    db.prepare(`UPDATE downloadstarry_sync_sorted SET gone = 1, filed = 0, at = ?3 WHERE sourceId = ?1 AND listId = ?2 AND videoId IN (SELECT videoId FROM downloadstarry_sync_members WHERE sourceId = ?1 AND listId = ?2)`).bind(id, listId, now),
    db.prepare('DELETE FROM downloadstarry_sync_members WHERE sourceId = ? AND listId = ?').bind(id, listId),
    db.prepare('DELETE FROM downloadstarry_sync_lists WHERE sourceId = ? AND listId = ?').bind(id, listId),
  ]);
  return '';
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
 * merge {list, to 或 name, send}：整個併到另一個分類，微信分好的也可以。create（名稱）：建立一個空的。
 * rename {list, name}、delete（分類編號）：改名或刪除自己建立的分類，一次一個。
 */
export async function changeSort(request, env, ctx, member, id) {
  const row = await owned(env, member, id), input = await readJson(request);
  if (input.rename || input.delete || input.create) {
    const note = input.create ? await makeShelf(env, row, input.create) : input.rename ? await renameShelf(env, ctx, row, input.rename) : await dropShelf(env, row, input.delete);
    return json({note, lists: showLists((await listsOf(env.STARRY_ID_DB, id).all()).results)});
  }
  const [add, remove] = [cleanChanges(input.merge ? await mergeShelf(env, id, input.merge) : input.add), cleanChanges(input.merge ? undefined : input.remove)];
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
      ...followMoves(db, id, moved, now, settingsOf(row.settings).extras.shelf !== 'none'),
    ] : [],
  ];
  const results = await withDb(env, () => db.batch(parts.flat()));
  if (moved.length) ctx.waitUntil(hurry(env, ctx, id).catch(error => console.error('moved videos not updated', error)));
  /** 第幾段改了幾列。 */
  const count = part => { const start = parts.slice(0, part).flat().length; return results.slice(start, start + parts[part].length).reduce((sum, {results: rows}) => sum + (rows?.length || 0), 0); };
  return json({added: count(4), removed: count(1), moved: count(2), to: add.map(({list}) => list), lists: showLists((await listsOf(env.STARRY_ID_DB, id).all()).results)});
}
