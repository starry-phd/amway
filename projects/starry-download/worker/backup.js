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

/** 擁有者自己從硬碟刪掉的：不再自動存一次，等他重貼連結或按重試。 */
export const forgetBackup = (env, sourceId, videoId) => env.STARRY_ID_DB.batch([
  env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_files SET fileId = '', tries = ? WHERE sourceId = ? AND videoId = ?").bind(TRIES, sourceId, videoId),
  env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.gdrive') WHERE sourceId = ? AND videoId = ?").bind(sourceId, videoId),
]);

/** 沒有備份或暫時讀不到時回傳 null，擁有者刪掉了則是 false。video 與 cover 的格式見 stream.js。標題與說明以影片旁邊的資料檔為準，沒有或改壞了才用資料庫裡的。 */
export async function openBackup(env, sourceId, videoId) {
  const row = await withDb(env, db => db.prepare("SELECT * FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId = ? AND fileId != ''").bind(sourceId, videoId).first());
  if (!row) return null;
  try {
    const [video, cover, record] = await Promise.all([
      openDriveVideo(env, row.fileId), readDriveCover(env, row.coverId).catch(error => { console.error('backup cover unavailable', error); return null; }),
      readRecordFile(env, row.dataId).catch(error => { console.error('data file unavailable', error); return ''; }),
    ]);
    return {draft: {...JSON.parse(row.draft), ...readRecord(record)}, video, cover};
  } catch (error) {
    console.error('backup unavailable', videoId, error);
    if (error.status !== 404) return null;
    await forgetBackup(env, sourceId, videoId);
    return false;
  }
}

/** 只要標題、說明與封面，不打開影片，格式和 openBackup 相同。讀不到就丟出錯誤，不可以拿不完整的資料去蓋掉平台上的。 */
export async function openDetails(env, sourceId, videoId) {
  const row = await withDb(env, db => db.prepare('SELECT * FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId = ?').bind(sourceId, videoId).first());
  if (!row) return {draft: {}, cover: null};
  const [cover, record] = await Promise.all([readDriveCover(env, row.coverId).catch(error => { if (error.status === 404) return null; throw error; }), readRecordFile(env, row.dataId)]);
  return {draft: {...JSON.parse(row.draft), ...readRecord(record)}, cover};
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
export const missBackup = (env, sourceId, videoId) => withDb(env, db => db.prepare(`
  INSERT INTO downloadstarry_sync_files (sourceId, videoId, tries, savedAt) VALUES (?, ?, 1, ?) ON CONFLICT(sourceId, videoId) DO UPDATE SET tries = tries + 1, savedAt = excluded.savedAt
`).bind(sourceId, videoId, Date.now()).run());
