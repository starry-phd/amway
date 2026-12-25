/**
 * 逐支核對雲端硬碟裡的檔案是不是微信列出的最高畫質。看的是 Google 回報的實際大小與長寬，不是我們自己的紀錄。
 * 一次只查一批，網頁接著要下一批，才有真的進度。不查 TikHub、不下載影片，也不收費。
 */
import {withDb} from './db.js';
import {describeFile} from './drive.js';
import {HttpError, json, readJson} from './http.js';
import {owned} from './sources.js';
import {lower, unsure} from './sync.js';

const BATCH = 100, LANES = 10;

export async function checkQuality(request, env, member, id) {
  await owned(env, member, id);
  const after = String((await readJson(request)).after ?? '');
  if (!/^\d{0,32}$/.test(after)) throw new HttpError(400, 'after 要填上一批回傳的 next');
  const {results: files} = await withDb(env, db => db.prepare("SELECT videoId, fileId FROM downloadstarry_sync_files WHERE sourceId = ? AND videoId > ? AND fileId != '' ORDER BY videoId LIMIT ?").bind(id, after, BATCH).all());
  const waiting = [...files], seen = [];
  let missing = 0;
  const lane = async () => {
    for (let file; (file = waiting.shift());) {
      try {
        const {size, videoMediaMetadata: {width = 0, height = 0} = {}} = await describeFile(env, file.fileId);
        seen.push([file.videoId, file.fileId, Number(size) || 0, width, height]);
      } catch (error) {
        if (error.status !== 404) throw error;
        missing += 1; // 擁有者刪掉或丟進垃圾桶了
      }
    }
  };
  await Promise.all(Array.from({length: LANES}, lane)).catch(error => {
    console.error('quality not checked', error.message);
    throw new HttpError(503, 'Google 雲端硬碟暫時沒有回應，請再按一次「檢查畫質」');
  });
  const list = JSON.stringify(seen), found = "FROM json_each(?2) j CROSS JOIN downloadstarry_sync_files f ON f.sourceId = ?1 AND f.videoId = json_extract(j.value, '$[0]') JOIN downloadstarry_sync_videos v ON v.sourceId = f.sourceId AND v.videoId = f.videoId";
  const [, {results: [counts]}] = await withDb(env, db => db.batch([
    // 檢查的時候剛好換成更高畫質的，fileId 一樣，下一次存檔會再記；重新存過的不蓋掉。Google 還沒算出長寬時保留原本的。
    db.prepare(`UPDATE downloadstarry_sync_files SET size = json_extract(j.value, '$[2]'), width = COALESCE(NULLIF(json_extract(j.value, '$[3]'), 0), width), height = COALESCE(NULLIF(json_extract(j.value, '$[4]'), 0), height)
      FROM json_each(?2) j WHERE sourceId = ?1 AND videoId = json_extract(j.value, '$[0]') AND fileId = json_extract(j.value, '$[1]') AND json_extract(j.value, '$[2]') > 0`).bind(id, list),
    db.prepare(`SELECT COUNT(*) AS checked, SUM(${lower}) AS lower, SUM(${unsure}) AS unsure ${found}`).bind(id, list),
    // 不是最高的，下一輪馬上重抓，次數重新算起。
    db.prepare(`UPDATE downloadstarry_sync_files SET tries = 0, savedAt = 0 WHERE sourceId = ?1 AND videoId IN (SELECT f.videoId ${found} WHERE ${lower})`).bind(id, list),
  ]));
  return json({checked: files.length, lower: counts.lower || 0, unsure: counts.unsure || 0, missing, next: files.length === BATCH ? files.at(-1).videoId : ''});
}
