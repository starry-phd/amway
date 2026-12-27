/**
 * Google 雲端硬碟裡的備份：影片、封面，以及上傳時要用的標題與說明。
 *
 * 微信的下載網址一兩天就會失效，重新查詢要付費，而擁有者規定同一支影片不能再付費一次。
 * 所以趁網址還能用時全部存好，之後補傳到任何平台都讀這裡。
 */
import {withDb} from './db.js';
import {listVideos, openDriveVideo, readDriveCover, readRecordFile, saveCover} from './drive.js';
import {readRecord} from './record.js';

export const TRIES = 3;
/** tries 記成這個數字：微信不提供這支影片。網址還新就明確拒絕兩次，再試或付費拿新的網址都一樣（2026-12-25 付費查了 11 支，全部還是被拒絕）。 */
export const REFUSED = 100;
/** 微信只給較低的畫質，擁有者看過以後選擇留著、不再提醒的，tries 記成這個數字。 */
export const KEPT = 50;
const NO = /-5103189/; // 微信拒絕下載時的錯誤代碼

/** 擁有者自己從硬碟刪掉的：不再自動存一次，等他重貼連結或按重試。 */
export const forgetBackup = (env, sourceId, videoId) => env.STARRY_ID_DB.batch([
  env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_files SET fileId = '', tries = ? WHERE sourceId = ? AND videoId = ?").bind(TRIES, sourceId, videoId),
  env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.gdrive') WHERE sourceId = ? AND videoId = ?").bind(sourceId, videoId),
]);

/** 擁有者剛改了名稱（worker/rename.js）、雲端硬碟還沒改好的，先用新的。原本的標題留在 guessed_title，才認得出以前上傳過的同一支。 */
export const renamed = (draft, title, first = draft.guessed_title) => title ? {...draft, title, guessed_title: first || draft.title || ''} : draft;
const NAME = '(SELECT n.title FROM downloadstarry_sync_names n WHERE n.sourceId = f.sourceId AND n.videoId = f.videoId AND n.filed = 0) AS name';

/** 沒有備份或暫時讀不到時回傳 null，擁有者刪掉了則是 false。video 與 cover 的格式見 stream.js。標題與說明以影片旁邊的資料檔為準，沒有或改壞了才用資料庫裡的。 */
export async function openBackup(env, sourceId, videoId) {
  const row = await withDb(env, db => db.prepare(`SELECT f.*, ${NAME} FROM downloadstarry_sync_files f WHERE f.sourceId = ? AND f.videoId = ? AND f.fileId != ''`).bind(sourceId, videoId).first());
  if (!row) return null;
  try {
    const [video, cover, record] = await Promise.all([
      openDriveVideo(env, row.fileId), readDriveCover(env, row.coverId).catch(error => { console.error('backup cover unavailable', error); return null; }),
      readRecordFile(env, row.dataId).catch(error => { console.error('data file unavailable', error); return ''; }),
    ]);
    return {draft: renamed({...JSON.parse(row.draft), ...readRecord(record)}, row.name), video, cover};
  } catch (error) {
    console.error('backup unavailable', videoId, error);
    if (error.status !== 404) return null;
    await forgetBackup(env, sourceId, videoId);
    return false;
  }
}

/** 只要標題、說明與封面，不打開影片，格式和 openBackup 相同。讀不到就丟出錯誤，不可以拿不完整的資料去蓋掉平台上的。 */
export async function openDetails(env, sourceId, videoId) {
  const row = await withDb(env, db => db.prepare(`SELECT f.*, ${NAME} FROM downloadstarry_sync_files f WHERE f.sourceId = ? AND f.videoId = ?`).bind(sourceId, videoId).first());
  if (!row) return {draft: {}, cover: null};
  const [cover, record] = await Promise.all([readDriveCover(env, row.coverId).catch(error => { if (error.status === 404) return null; throw error; }), readRecordFile(env, row.dataId)]);
  return {draft: renamed({...JSON.parse(row.draft), ...readRecord(record)}, row.name), cover};
}

/** 影片已經存進硬碟（fileId），再存封面，並記下上傳要用的資料。回傳封面的檔案編號。 */
export async function saveBackup(env, sourceId, videoId, {fileId, cover, draft, size = 0, tries = 0}) {
  const coverId = cover ? await saveCover(env, {cover, beside: fileId, key: videoId}) : '';
  await withDb(env, db => db.prepare(`INSERT INTO downloadstarry_sync_files (sourceId, videoId, fileId, coverId, draft, savedAt, size, tries) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sourceId, videoId) DO UPDATE SET fileId = excluded.fileId, coverId = excluded.coverId, draft = excluded.draft, tries = excluded.tries, savedAt = excluded.savedAt, recordedAt = 0, size = CASE WHEN excluded.size THEN excluded.size ELSE size END`)
    .bind(sourceId, videoId, fileId, coverId, JSON.stringify(draft), Date.now(), size, tries).run());
  return coverId;
}

/** 記下每個檔案的大小與畫質，用來核對。以前存的沒有記，一次向 Google 問完；都有了就不再問。 */
export async function measureSaved(env) {
  const {results} = await withDb(env, db => db.prepare("SELECT sourceId, videoId, fileId FROM downloadstarry_sync_files WHERE size = 0 AND fileId != ''").all());
  if (!results.length) return;
  const files = await listVideos(env), rows = results.map(({sourceId, videoId, fileId}) => {
    const {size, videoMediaMetadata: {width = 0, height = 0} = {}} = files.get(fileId) || {};
    return [sourceId, videoId, Number(size) || -1, width, height];
  });
  const change = env.STARRY_ID_DB.prepare(`UPDATE downloadstarry_sync_files SET size = json_extract(j.value, '$[2]'), width = json_extract(j.value, '$[3]'), height = json_extract(j.value, '$[4]')
    FROM json_each(?) j WHERE sourceId = json_extract(j.value, '$[0]') AND videoId = json_extract(j.value, '$[1]')`);
  for (let start = 0; start < rows.length; start += 500) await change.bind(JSON.stringify(rows.slice(start, start + 500))).run();
}

/** 試了 TRIES 次還是存不了就放棄這一支。 */
/** 下載網址多久以內一直試：微信標示有效 48 小時（urlValidDuration），20 小時試了 20 次還不行，再試也沒有用。 */
const ALIVE = 20 * 3600000;
/**
 * 這一次沒存到。網址還新的時候，連線中斷和過期分不出來，所以每小時再試，不算到放棄；
 * 微信明確拒絕（NO）的，第二次就確定是不提供；網址舊了又說過期，就是真的過期，不必再試。error.low 是拿到較低的畫質，照樣一次一次算。
 */
export const missBackup = (env, sourceId, videoId, error = {}) => {
  console.warn('video not saved', videoId, error.detail || error.message || '');
  const next = `CASE WHEN ?4 THEN COALESCE(f.tries, 0) + 1 WHEN ?6 AND l.linkAt > ?3 - ${ALIVE} AND f.tries > 0 THEN ${REFUSED} WHEN l.linkAt > ?3 - ${ALIVE} THEN MAX(COALESCE(f.tries, 0), ${TRIES - 2}) WHEN ?5 THEN ${TRIES} ELSE COALESCE(f.tries, 0) + 1 END`;
  return withDb(env, db => db.prepare(`
    INSERT INTO downloadstarry_sync_files (sourceId, videoId, tries, savedAt)
    SELECT ?1, ?2, ${next}, ?3 FROM (SELECT 1) LEFT JOIN downloadstarry_sync_files f ON f.sourceId = ?1 AND f.videoId = ?2 LEFT JOIN downloadstarry_sync_links l ON l.sourceId = ?1 AND l.videoId = ?2 WHERE true
    ON CONFLICT(sourceId, videoId) DO UPDATE SET tries = excluded.tries, savedAt = excluded.savedAt
  `).bind(sourceId, videoId, Date.now(), Number(Boolean(error.low)), Number(Boolean(error.gone)), Number(NO.test(error.detail || ''))).run());
};
