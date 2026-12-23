/**
 * Google 雲端硬碟裡的備份：影片、封面，以及上傳時要用的標題與說明。
 *
 * 微信的下載網址一兩天就會失效，重新查詢要付費，而擁有者規定同一支影片不能再付費一次。
 * 所以趁網址還能用時全部存好，之後補傳到任何平台都讀這裡。
 */
import {withDb} from './db.js';
import {openDriveVideo, readDriveCover, saveCover} from './drive.js';

export const TRIES = 3;

/** 擁有者自己從硬碟刪掉的：不再自動存一次，等他重貼連結或按重試。 */
export const forgetBackup = (env, sourceId, videoId) => env.STARRY_ID_DB.batch([
  env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_files SET fileId = '', tries = ? WHERE sourceId = ? AND videoId = ?").bind(TRIES, sourceId, videoId),
  env.STARRY_ID_DB.prepare("UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.gdrive') WHERE sourceId = ? AND videoId = ?").bind(sourceId, videoId),
]);

/** 沒有備份或暫時讀不到時回傳 null，擁有者刪掉了則是 false。video 與 cover 的格式見 stream.js。 */
export async function openBackup(env, sourceId, videoId) {
  const row = await withDb(env, db => db.prepare("SELECT * FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId = ? AND fileId != ''").bind(sourceId, videoId).first());
  if (!row) return null;
  try {
    const [video, cover] = await Promise.all([openDriveVideo(env, row.fileId), readDriveCover(env, row.coverId).catch(error => { console.error('backup cover unavailable', error); return null; })]);
    return {draft: JSON.parse(row.draft), video, cover};
  } catch (error) {
    console.error('backup unavailable', videoId, error);
    if (error.status !== 404) return null;
    await forgetBackup(env, sourceId, videoId);
    return false;
  }
}

/** 影片已經存進硬碟（fileId），再存封面，並記下上傳要用的資料。回傳封面的檔案編號。 */
export async function saveBackup(env, sourceId, videoId, {fileId, cover, draft}) {
  const coverId = cover ? await saveCover(env, {cover, beside: fileId, key: videoId}) : '';
  await withDb(env, db => db.prepare('INSERT OR REPLACE INTO downloadstarry_sync_files (sourceId, videoId, fileId, coverId, draft, savedAt) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(sourceId, videoId, fileId, coverId, JSON.stringify(draft), Date.now()).run());
  return coverId;
}

/** 試了 TRIES 次還是存不了就放棄這一支。 */
export const missBackup = (env, sourceId, videoId) => withDb(env, db => db.prepare(`
  INSERT INTO downloadstarry_sync_files (sourceId, videoId, tries, savedAt) VALUES (?, ?, 1, ?) ON CONFLICT(sourceId, videoId) DO UPDATE SET tries = tries + 1, savedAt = excluded.savedAt
`).bind(sourceId, videoId, Date.now()).run());
