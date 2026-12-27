/**
 * 改影片的名稱（擁有者 2026-12-28 指定）：雲端硬碟的影片、封面、.json 三個檔名，和 .json 裡的標題一起改；已經上傳的平台可以選要不要跟著改。
 *
 * 改過的名稱記在 downloadstarry_sync_names：重讀微信清單、重新下載時都不可以改回去。filed 是雲端硬碟改好了沒，
 * 改好以後以 .json 為準（擁有者可能直接改檔案）。真的改檔案的是鎖定這個帳號的那一輪（sync.js），才不會和存檔、上傳互相蓋掉。
 */
import {fileTitle} from '../web/js/fields.js';
import {forgetBackup} from './backup.js';
import {withDb} from './db.js';
import {fileNameOf, renameFile, stampName} from './drive.js';
import {HttpError, json, readJson} from './http.js';
import {notify} from './push.js';
import {followTitle} from './rewrite.js';
import {owned} from './sources.js';
import {hurry} from './sync.js';

const LIMIT = 100; // YouTube 的標題上限
const TRIES = 20, ONCE = 50;
const NAMES = 'downloadstarry_sync_names';
const PLATFORMS = ['youtube', 'gjw', 'odysee'];

const find = async (env, id, videoId) => {
  const row = await withDb(env, db => db.prepare(`SELECT v.title, v.done, v.publishedAt, COALESCE(f.fileId, '') AS fileId FROM downloadstarry_sync_videos v
    LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId WHERE v.sourceId = ? AND v.videoId = ?`).bind(id, String(videoId ?? '')).first());
  if (!row) throw new HttpError(404, '找不到這支影片');
  const done = JSON.parse(row.done);
  return {...row, sent: PLATFORMS.filter(name => done[name]?.id)};
};

/** 改名以前先看：現在的名稱、雲端硬碟裡的檔名（還沒存是空字串，暫時讀不到是 null），以及已經傳到哪些平台。 */
export async function readName(request, env, member, id) {
  await owned(env, member, id);
  const {title, publishedAt, fileId, sent} = await find(env, id, new URL(request.url).searchParams.get('video'));
  const file = fileId ? await fileNameOf(env, fileId).catch(error => { console.error('file name unavailable', error.message); return null; }) : '';
  return json({title, file, stamp: stampName(publishedAt), platforms: sent});
}

/** {video, title, platforms}：platforms 是標題要一起改的平台，省略就只改雲端硬碟和這裡的名稱。 */
export async function changeName(request, env, ctx, member, id) {
  await owned(env, member, id);
  const input = await readJson(request), title = String(input.title ?? '').replace(/\s+/g, ' ').trim(), {platforms = []} = input;
  if (!fileTitle(title)) throw new HttpError(400, '請填名稱');
  if (Array.from(title).length > LIMIT) throw new HttpError(400, `名稱最多 ${LIMIT} 個字`);
  const {sent} = await find(env, id, input.video), videoId = String(input.video);
  if (!Array.isArray(platforms) || platforms.some(name => !sent.includes(name))) throw new HttpError(400, 'platforms 只能是這支影片已經上傳的平台');
  const db = env.STARRY_ID_DB, now = Date.now();
  await db.batch([
    db.prepare(`INSERT INTO ${NAMES} (sourceId, videoId, title, at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET title = excluded.title, at = excluded.at, filed = 0, tries = 0`).bind(id, videoId, title, now),
    db.prepare('UPDATE downloadstarry_sync_videos SET title = ? WHERE sourceId = ? AND videoId = ?').bind(title, id, videoId),
    db.prepare('UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE sourceId = ? AND videoId = ?').bind(id, videoId),
    ...platforms.length ? followTitle(db, id, [videoId], platforms, now) : [],
  ]);
  // 頁面關掉時請求會中斷，放進 waitUntil 才會做完；來不及的由排程接著做。
  ctx.waitUntil(hurry(env, ctx, id).catch(error => console.error('video not renamed', error)));
  return json({title});
}

/** run 是 sync.js 正在處理這個帳號的那一輪。還沒存到雲端硬碟的，等存好了再改。 */
export async function rename(run) {
  const {env, id} = run, db = env.STARRY_ID_DB;
  const {results: jobs} = await withDb(env, () => db.prepare(`SELECT n.videoId, n.title, n.tries, f.fileId, v.publishedAt FROM ${NAMES} n
    CROSS JOIN downloadstarry_sync_files f ON f.sourceId = n.sourceId AND f.videoId = n.videoId CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = n.sourceId AND v.videoId = n.videoId
    WHERE n.sourceId = ? AND n.filed = 0 AND n.tries < ${TRIES} AND f.fileId != '' LIMIT ${ONCE}`).bind(id).all());
  if (!jobs.length || !await run.driveReady()) return;
  for (const {videoId, title, tries, fileId, publishedAt} of jobs) {
    if (run.late) return;
    try {
      // 先改影片：資料檔不見時會照影片的檔名重建。
      const stem = `${stampName(publishedAt)}${fileTitle(title)}`;
      await renameFile(env, fileId, stem);
      await run.record(videoId);
      const {coverId, dataId, recordedAt} = await db.prepare('SELECT coverId, dataId, recordedAt FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId = ?').bind(id, videoId).first();
      if (!recordedAt) throw new Error('data file not written');
      for (const [file, name] of [[coverId, `${stem}-cover`], [dataId, stem]]) if (file) await renameFile(env, file, name).catch(error => { if (error.status !== 404) throw error; }); // 被擁有者刪掉了
      await db.prepare(`UPDATE ${NAMES} SET filed = 1 WHERE sourceId = ? AND videoId = ? AND title = ?`).bind(id, videoId, title).run(); // 剛才又改了一次的，下一輪再做
    } catch (error) {
      if (error.status === 404) { await forgetBackup(env, id, videoId); continue; } // 擁有者刪掉了
      console.error('files not renamed', videoId, error.message);
      await db.prepare(`UPDATE ${NAMES} SET tries = tries + 1 WHERE sourceId = ? AND videoId = ?`).bind(id, videoId).run();
      if (tries + 1 === TRIES) run.ctx.waitUntil(notify(env, 's.userId = ?', run.row.userId, {title: '繁星捕手｜有檔案沒有改到名稱', body: `雲端硬碟的「${title}」改不了檔名，請再改一次。`, url: '/playlists'}).catch(() => {}));
    }
  }
}
