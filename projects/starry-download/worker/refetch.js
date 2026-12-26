/**
 * 付費重新取得存不了的影片的下載網址（擁有者 2026-12-25 同意）：試到放棄、雲端硬碟沒有的才可以，微信不提供的（REFUSED）不查，每一支查一次，按一次最多 LIMIT 支。
 * 存到的不是最高畫質的，也可以（擁有者 2026-12-26 同意，見 refetchLower），每一支只付一次。
 * 只換下載網址，之後照平常的流程下載、檢查是不是最高畫質、存進雲端硬碟。自動執行的程式不可以呼叫這裡。
 */
import {REFUSED, TRIES} from './backup.js';
import {withDb} from './db.js';
import {HttpError} from './http.js';
import {lower} from './sync.js';
import * as tikhub from './tikhub.js';

export const LIMIT = 50;
const AT_ONCE = 4;

/** payer 是付費的身分，count 是擁有者同意的支數。帳號的問題（餘額不足、金鑰失效）會停下來並丟出錯誤，已經查到的都留著。 */
export async function refetch(env, payer, sourceId, count) {
  const db = env.STARRY_ID_DB, now = Date.now();
  // 先占住再查：同時按兩次不會重複付費，剛剛才試過的一分鐘內不再查。中途中斷的，一小時後用舊網址再試一次就會回到存不了。
  const {results: claimed} = await withDb(env, () => db.prepare(`
    UPDATE downloadstarry_sync_files SET tries = ${TRIES - 1}, savedAt = ?2 WHERE sourceId = ?1 AND fileId = '' AND tries >= ${TRIES} AND tries < ${REFUSED} AND videoId IN (
      SELECT f.videoId FROM downloadstarry_sync_files f CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = f.sourceId AND v.videoId = f.videoId
      WHERE f.sourceId = ?1 AND f.fileId = '' AND f.tries >= ${TRIES} AND f.tries < ${REFUSED} AND f.savedAt < ?2 - 60000 AND v.status NOT IN ('skipped', 'working') LIMIT ?3) RETURNING videoId
  `).bind(sourceId, now, Math.min(LIMIT, count)).all());
  const giveBack = ids => ids.length && db.prepare(`UPDATE downloadstarry_sync_files SET tries = ${TRIES}, savedAt = ? WHERE sourceId = ? AND fileId = '' AND videoId IN (SELECT value FROM json_each(?))`).bind(Date.now(), sourceId, JSON.stringify(ids)).run();
  if (!claimed.length) throw new HttpError(409, '剛剛才試過，請過一分鐘再按。沒有付費');
  const waiting = claimed.map(({videoId}) => videoId);
  let found = 0, stopped;
  const lane = async () => {
    for (let id; !stopped && (id = waiting.shift());) {
      try {
        const {nonce} = await db.prepare('SELECT nonce FROM downloadstarry_sync_videos WHERE sourceId = ? AND videoId = ?').bind(sourceId, id).first();
        const video = await tikhub.videoById(payer, id, nonce);
        if (!video?.link) { await giveBack([id]); continue; }
        await db.batch([
          db.prepare(`INSERT INTO downloadstarry_sync_links (sourceId, videoId, link, linkAt) VALUES (?, ?, ?, ?)
            ON CONFLICT(sourceId, videoId) DO UPDATE SET link = excluded.link, linkAt = excluded.linkAt`).bind(sourceId, id, video.link, Date.now()),
          db.prepare('UPDATE downloadstarry_sync_videos SET best = MAX(best, ?) WHERE sourceId = ? AND videoId = ?').bind(video.best, sourceId, id),
          db.prepare("UPDATE downloadstarry_sync_files SET tries = 0, savedAt = 0 WHERE sourceId = ? AND videoId = ? AND fileId = ''").bind(sourceId, id),
        ]);
        found += 1;
      } catch (error) {
        console.error('link not bought', id, error.message);
        await giveBack([id]);
        if (tikhub.isAccountError(error)) stopped = error;
      }
    }
  };
  await Promise.all(Array.from({length: AT_ONCE}, lane));
  await giveBack(waiting);
  if (stopped && !found) throw stopped;
  return {found, missing: claimed.length - found};
}

/**
 * 微信一直只給較低畫質的，付費換一組新的下載網址再試一次。videos 是擁有者勾選、同意付費的影片編號。
 * 每支只查一次，記在 done.gdrive.asked；現在的檔案留著，拿到更大的才換掉。
 */
export async function refetchLower(env, payer, sourceId, videos) {
  const db = env.STARRY_ID_DB, now = Date.now();
  // 先記下來再查：同時按兩次不會重複付費。
  const {results: claimed} = await withDb(env, () => db.prepare(`
    UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.gdrive.asked', ?3) WHERE sourceId = ?1 AND videoId IN (
      SELECT v.videoId FROM json_each(?2) j CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
      WHERE v.status NOT IN ('skipped', 'working') AND json_extract(v.done, '$.gdrive.id') IS NOT NULL AND json_extract(v.done, '$.gdrive.asked') IS NULL AND f.tries >= ${TRIES} AND ${lower}) RETURNING videoId, nonce
  `).bind(sourceId, JSON.stringify(videos), now).all());
  if (!claimed.length) throw new HttpError(409, '這幾支已經付費重抓過，或正在處理。沒有付費');
  const waiting = [...claimed], unpaid = [];
  let found = 0, stopped;
  const lane = async () => {
    for (let one; !stopped && (one = waiting.shift());) {
      try {
        const video = await tikhub.videoById(payer, one.videoId, one.nonce);
        if (!video?.link) continue;
        await db.batch([
          db.prepare(`INSERT INTO downloadstarry_sync_links (sourceId, videoId, link, linkAt) VALUES (?, ?, ?, ?)
            ON CONFLICT(sourceId, videoId) DO UPDATE SET link = excluded.link, linkAt = excluded.linkAt`).bind(sourceId, one.videoId, video.link, Date.now()),
          db.prepare('UPDATE downloadstarry_sync_files SET tries = 0, savedAt = 0 WHERE sourceId = ? AND videoId = ?').bind(sourceId, one.videoId),
        ]);
        found += 1;
      } catch (error) {
        console.error('link not bought', one.videoId, error.message);
        if (tikhub.isAccountError(error)) { stopped = error; unpaid.push(one); }
      }
    }
  };
  await Promise.all(Array.from({length: AT_ONCE}, lane));
  // 餘額不足或金鑰失效的沒有扣款，之後還可以再按。
  const back = [...unpaid, ...waiting].map(({videoId}) => videoId);
  if (back.length) await db.prepare("UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.gdrive.asked') WHERE sourceId = ? AND videoId IN (SELECT value FROM json_each(?))").bind(sourceId, JSON.stringify(back)).run();
  if (stopped && !found) throw stopped;
  return {found, missing: claimed.length - found};
}
