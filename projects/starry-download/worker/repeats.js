/**
 * 重複的影片：同一個帳號重發，或兩個帳號都有。讀清單時就比對，不必先下載。
 *
 * 檔案指紋（微信給的 md5Sum）相同就是同一個檔案：只存第一份，其餘不存也不上傳（status 是 skipped），並記下第一份是哪一支。
 * 說明和長度都相同、檔案卻不同的只算「疑似」，照樣存：可能是重新剪過的版本，而下載網址過期以後要再付費才拿得回來。
 */
import {withDb} from './db.js';
import {json} from './http.js';
import {simplify} from './simplified.js';
import {homeOf, LOOSE, MEMBERS, monthOf, plain, settingsOf, unfiled, UNSORTED} from './sync.js';
import {bestSpec} from './tikhub.js';

const SHORTEST = 12; // 說明太短的（例如「新年快樂」）不拿來比對

/** 一支影片可以拿來比對的記號，[記號, 是不是檔案指紋]。 */
function marksOf({md5, text, duration}) {
  const words = plain(simplify(text));
  return [md5 && [`md5:${md5}`, 1], words.length >= SHORTEST && duration > 0 && [`text:${duration}:${words.slice(0, 120)}`, 0]].filter(Boolean);
}

/** 比對並記錄。videos 是 {id, md5, text, duration}，排在前面的當作第一份。和新增影片放在同一個 batch，影片才不會在比對之前就被拿去下載。 */
export function compare(db, userId, sourceId, videos) {
  const marks = JSON.stringify(videos.flatMap(video => marksOf(video).map(([mark, exact]) => ({id: video.id, mark, exact}))));
  const id = "json_extract(j.value, '$.id')", mark = "json_extract(j.value, '$.mark')", exact = "json_extract(j.value, '$.exact')";
  return [
    db.prepare(`INSERT OR IGNORE INTO downloadstarry_sync_marks (userId, mark, sourceId, videoId) SELECT ?1, ${mark}, ?2, ${id} FROM json_each(?3) j ORDER BY j.key`).bind(userId, sourceId, marks),
    db.prepare(`INSERT INTO downloadstarry_sync_repeats (sourceId, videoId, exact, ofSource, ofVideo)
      SELECT ?2, ${id}, ${exact}, k.sourceId, k.videoId FROM json_each(?3) j CROSS JOIN downloadstarry_sync_marks k ON k.userId = ?1 AND k.mark = ${mark}
      WHERE NOT (k.sourceId = ?2 AND k.videoId = ${id})
      ON CONFLICT(sourceId, videoId) DO UPDATE SET exact = excluded.exact, ofSource = excluded.ofSource, ofVideo = excluded.ofVideo WHERE excluded.exact > exact`).bind(userId, sourceId, marks),
    // 已經存好的就留著。加號讓 SQLite 用影片編號找，只讀這幾支，不會把等待中的全部讀一遍。
    db.prepare(`UPDATE downloadstarry_sync_videos SET status = 'skipped', error = '和另一支影片重複，沒有再存' WHERE sourceId = ?1 AND videoId IN (SELECT ${id} FROM json_each(?2) j)
      AND +status = 'waiting' AND json_extract(done, '$.gdrive.id') IS NULL
      AND EXISTS (SELECT 1 FROM downloadstarry_sync_repeats r WHERE r.sourceId = ?1 AND r.videoId = downloadstarry_sync_videos.videoId AND r.exact = 1)`).bind(sourceId, marks),
  ];
}

/** 第一份沒有分類，而沒有存的那一支在合集裡時，第一份就用那個分類。已經有分類的不變：每支影片只能屬於一個播放清單。 */
export const shareLists = (db, sourceId, ids) => db.prepare(`
  INSERT OR IGNORE INTO downloadstarry_sync_members (sourceId, listId, videoId)
  SELECT r.ofSource, MIN(m.listId), r.ofVideo FROM json_each(?2) j CROSS JOIN downloadstarry_sync_repeats r ON r.sourceId = ?1 AND r.videoId = j.value AND r.exact = 1 AND r.ofSource = ?1
    CROSS JOIN ${MEMBERS} ON m.sourceId = ?1 AND m.videoId = r.videoId
  WHERE ${unfiled('?1', 'r.ofVideo')} GROUP BY r.ofVideo`).bind(sourceId, JSON.stringify(ids));

/** 這個功能之前就讀進來的影片補比對一次。已經存好的優先當作第一份，再來是比較早發布的。 */
export async function compareAll(env, userId, sourceId) {
  const videos = [];
  for (let last = ''; ;) {
    const {results} = await withDb(env, db => db.prepare(`
      SELECT v.videoId AS id, v.duration, v.publishedAt, COALESCE(f.fileId, '') != '' AS saved, json_extract(r.data, '$.objectDesc.media[0].md5Sum') AS md5, json_extract(r.data, '$.objectDesc.description') AS text
      FROM downloadstarry_sync_videos v JOIN downloadstarry_sync_raw r ON r.sourceId = v.sourceId AND r.videoId = v.videoId
        LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
      WHERE v.sourceId = ? AND v.videoId > ? AND v.status != 'skipped' ORDER BY v.videoId LIMIT 1000
    `).bind(sourceId, last).all());
    videos.push(...results);
    if (results.length < 1000) break;
    last = results.at(-1).id;
  }
  videos.sort((a, b) => b.saved - a.saved || a.publishedAt - b.publishedAt);
  for (let start = 0; start < videos.length; start += 300) {
    const some = videos.slice(start, start + 300);
    await withDb(env, db => db.batch([...compare(db, userId, sourceId, some), shareLists(db, sourceId, some.map(({id}) => id))]));
  }
}

/** 重複的影片，以及它和哪一支重複。兩邊都附上在雲端硬碟的位置與視頻號連結，讓擁有者自己打開比對。 */
/** 檔案大小與解析度：存好的是雲端硬碟裡的實際檔案，還沒存的是微信列出、可以下載的最高畫質。不知道的是 0。 */
function pictureOf({size, width, height, quality, spec}) {
  if (!(size > 0)) return bestSpec(JSON.parse(spec || '[]'));
  const [, wide = 0, high = 0] = /^(\d+)×(\d+)/.exec(quality || '') || []; // Google 還沒量好的，用下載時量到的
  return {size, width: width || Number(wide), height: height || Number(high)};
}

export async function readRepeats(env, sourceId) {
  const columns = (table, name) => ['sourceId', 'videoId', 'title', 'publishedAt', 'duration', 'done'].map(column => `${table}.${column} AS ${name}_${column}`).join(', ');
  const fileOf = (table, name) => `${table}.size AS ${name}_size, ${table}.width AS ${name}_width, ${table}.height AS ${name}_height, json_extract(${table}.draft, '$.fields.畫質') AS ${name}_quality`;
  const [{results}, {results: lists}] = await withDb(env, db => db.batch([
    // 疑似重複的對象自己也可能是沒有存的那一支，要再往前找一層。
    db.prepare(`SELECT r.exact, ${columns('v', 'it')}, me.name AS it_name, me.settings AS it_settings, a.url AS it_share, ${fileOf('x', 'it')}, json_extract(p.data, '$.objectDesc.media[0].spec') AS it_spec, ${columns('o', 'of')}, s.name AS of_name, s.settings AS of_settings, b.url AS of_share, ${fileOf('y', 'of')}, json_extract(q.data, '$.objectDesc.media[0].spec') AS of_spec
      FROM downloadstarry_sync_repeats r JOIN downloadstarry_sync_videos v ON v.sourceId = r.sourceId AND v.videoId = r.videoId
        JOIN downloadstarry_sync_sources me ON me.id = r.sourceId
        LEFT JOIN downloadstarry_sync_repeats c ON c.sourceId = r.ofSource AND c.videoId = r.ofVideo AND c.exact = 1
        LEFT JOIN downloadstarry_sync_videos o ON o.sourceId = COALESCE(c.ofSource, r.ofSource) AND o.videoId = COALESCE(c.ofVideo, r.ofVideo)
        LEFT JOIN downloadstarry_sync_sources s ON s.id = o.sourceId
        LEFT JOIN downloadstarry_sync_files x ON x.sourceId = r.sourceId AND x.videoId = r.videoId AND x.fileId != ''
        LEFT JOIN downloadstarry_sync_files y ON y.sourceId = o.sourceId AND y.videoId = o.videoId AND y.fileId != ''
        LEFT JOIN downloadstarry_sync_raw p ON p.sourceId = r.sourceId AND p.videoId = r.videoId
        LEFT JOIN downloadstarry_sync_raw q ON q.sourceId = o.sourceId AND q.videoId = o.videoId
        LEFT JOIN downloadstarry_sync_shares a ON a.sourceId = r.sourceId AND a.videoId = r.videoId
        LEFT JOIN downloadstarry_sync_shares b ON b.sourceId = o.sourceId AND b.videoId = o.videoId
      WHERE r.sourceId = ? ORDER BY r.exact DESC, v.publishedAt DESC LIMIT 500`).bind(sourceId),
    db.prepare('SELECT sourceId, listId, name FROM downloadstarry_sync_lists WHERE sourceId = ?1 OR sourceId IN (SELECT DISTINCT ofSource FROM downloadstarry_sync_repeats WHERE sourceId = ?1)').bind(sourceId),
  ]));
  const names = new Map(lists.map(list => [`${list.sourceId}/${list.listId}`, list.name]));
  const side = (row, name) => {
    const video = Object.fromEntries(Object.entries(row).filter(([key]) => key.startsWith(`${name}_`)).map(([key, value]) => [key.slice(3), value]));
    if (!video.name) return null;
    const {gdrive} = JSON.parse(video.done), [list] = gdrive?.lists || [];
    const inside = list === LOOSE ? `${UNSORTED}／${monthOf(video.publishedAt)}` : names.get(`${video.sourceId}/${list}`);
    return {
      source: video.sourceId, account: video.name, id: video.videoId, title: video.title, publishedAt: video.publishedAt, duration: video.duration,
      folder: gdrive?.id ? [homeOf(settingsOf(video.settings)), inside].filter(Boolean).join('／') : '', url: gdrive?.url || '', share: video.share ?? null, ...pictureOf(video),
    };
  };
  return json({repeats: results.map(row => ({same: Boolean(row.exact), ...side(row, 'it'), first: side(row, 'of')}))});
}
