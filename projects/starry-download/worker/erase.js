/**
 * 永久刪除影片（擁有者 2026-12-27 指定）：雲端硬碟的影片、封面、資料檔，讀清單時留下的全部紀錄，以及已經傳到平台上的影片。刪了就拿不回來。
 *
 * YouTube 和 Odysee 可以自動刪；乾淨世界的官方 API 只有建立和更新（2026-12-27 查過），要擁有者自己刪，所以留著連結給他按。
 * 不是繁星捕手傳上去的，也不自動刪：那是用發布時間或標題認出來的，認錯了救不回來。
 *
 * 影響很大，所以只有擁有者本人登入網站才能刪，API 金鑰不行，而且要附上確認文字。
 * 擁有者按了就記進 downloadstarry_sync_erased，再由鎖定這個帳號的那一輪（sync.js）真的刪：同一時間才不會有別的步驟正在存或上傳同一支。
 * 刪完只留影片編號：下次檢查新影片時微信還是會列出它，要認得才不會又存一次、又花錢。
 */
import {withDb} from './db.js';
import {destroyFile, filesOf} from './drive.js';
import {HttpError, json, readJson} from './http.js';
import {odyseeErase} from './platforms.js';
import {pauseFor} from './privacy.js';
import {hurry, nextQuotaReset, settingsOf} from './sync.js';
import {ERASING, linksOf} from './videos.js';
import {wide} from './youtube-api.js';

const HOUR = 3600000, TRIES = 3, WAITS = 40, LANES = 3, CHUNK = 100;
// TRIES 是連不上時最多試幾次；WAITS 是等額度或授權時最多等幾次（YouTube 一天一次），到了就列給擁有者自己刪。
const MOST = 2000; // 一次最多刪幾支
export const CONFIRM = '永久刪除';
const ERASED = 'downloadstarry_sync_erased';
/** open 欄位：還有東西要自動刪、只剩擁有者要自己刪的、都刪完了。 */
const OPEN = 2, HAND = 1, OVER = 0;
/** 自己刪的時候要去的地方。YouTube 直接到工作室的那一支；沒有編號的到影片列表找。 */
const PAGES = {youtube: 'https://studio.youtube.com/', odysee: 'https://odysee.com/$/uploads', gjw: 'https://www.ganjingworld.com/'};

/** 這支影片在各平台要怎麼刪。why 是不能自動刪、要擁有者自己刪的原因。 */
function placesOf(done) {
  const states = JSON.parse(done), links = Object.fromEntries(linksOf(done).map(({platform, url}) => [platform, url])), places = {};
  for (const name of Object.keys(PAGES)) {
    const state = states[name];
    if (!state) continue;
    const {id = '', channel = '', before} = state, unsure = !id && (before || state.sending || /確認影片是否/.test(state.error));
    if (!id && !unsure) continue;
    const why = before ? '不是繁星捕手傳的，請先確認是不是同一支' : unsure ? '上傳時中斷過，請看看有沒有這支' : name === 'gjw' ? '沒有開放程式刪除影片' : '';
    places[name] = {id, ...(channel && {channel}), url: name === 'youtube' && id ? `${PAGES.youtube}video/${encodeURIComponent(id)}/edit` : links[name] || PAGES[name], ...(why && {why})};
  }
  return places;
}
const handsOf = work => Object.entries(work).filter(([, {why}]) => why).map(([platform, {url, why}]) => ({platform, url, why}));

// ---------- 給網頁用的 ----------

const ownedBy = async (env, member) => (await withDb(env, db => db.prepare('SELECT id, name, settings FROM downloadstarry_sync_sources WHERE userId = ?').bind(member.id).all())).results;

/** 還沒刪完的：正在刪的，以及要擁有者自己到平台刪的。 */
export async function readErased(env, member) {
  const sources = await ownedBy(env, member), names = new Map(sources.map(({id, name}) => [id, name]));
  const {results} = await withDb(env, db => db.prepare(`SELECT e.* FROM json_each(?) j CROSS JOIN ${ERASED} e ON e.sourceId = j.value AND e.open > 0 ORDER BY e.at DESC LIMIT 500`).bind(JSON.stringify([...names.keys()])).all());
  return json({videos: results.map(row => ({source: row.sourceId, account: names.get(row.sourceId), id: row.videoId, title: row.title, working: row.open === OPEN, hand: handsOf(JSON.parse(row.work || '{}'))}))});
}

/** 要刪的影片，照帳號分組。 */
function wanted(videos, sources) {
  if (!Array.isArray(videos) || !videos.length || videos.length > MOST) throw new HttpError(400, `videos 要有 1～${MOST} 支影片`);
  const groups = new Map();
  for (const {source, id} of videos.map(video => video || {})) {
    const found = sources.find(one => one.id === source);
    if (!found) throw new HttpError(404, '找不到這個同步帳號');
    if (settingsOf(found.settings).hidden) throw new HttpError(409, `「${found.name}」隱藏了，請先恢復顯示`);
    if (!/^\d{1,32}$/.test(String(id))) throw new HttpError(400, '影片編號不正確');
    groups.set(source, (groups.get(source) || new Set()).add(String(id)));
  }
  return [...groups].map(([source, ids]) => [source, JSON.stringify([...ids])]);
}

/**
 * 只有 videos：列出會刪掉什麼，什麼都不動。加上 confirm 才真的刪。
 * finished 是擁有者自己到平台刪好了的，從清單拿掉。
 */
export async function changeErased(request, env, ctx, member) {
  const {videos, confirm, finished} = await readJson(request), sources = await ownedBy(env, member), db = env.STARRY_ID_DB, now = Date.now();
  if (finished) {
    await withDb(env, () => db.batch(wanted(finished, sources).map(([source, ids]) => db.prepare(`UPDATE ${ERASED} SET open = ${OVER}, title = '', work = '{}' WHERE sourceId = ?1 AND videoId IN (SELECT value FROM json_each(?2)) AND open = ${HAND}`).bind(source, ids))));
    return readErased(env, member);
  }
  const groups = wanted(videos, sources);
  if (confirm === undefined) {
    const answers = await withDb(env, () => db.batch(groups.map(([source, ids]) => db.prepare(`
      SELECT v.title, v.done, COALESCE(f.fileId, '') != '' AS saved FROM json_each(?2) j CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value
        LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId`).bind(source, ids))));
    const rows = answers.flatMap(({results}) => results), auto = {youtube: 0, odysee: 0}, hand = {youtube: 0, odysee: 0, gjw: 0};
    for (const {done} of rows) for (const [name, {why}] of Object.entries(placesOf(done))) (why ? hand : auto)[name]++;
    return json({total: rows.length, titles: rows.slice(0, 5).map(({title}) => title), saved: rows.filter(({saved}) => saved).length, auto, hand});
  }
  if (confirm !== CONFIRM) throw new HttpError(400, `請確認後再執行：confirm 要填「${CONFIRM}」`);
  await withDb(env, () => db.batch(groups.flatMap(([source, ids]) => [
    db.prepare(`INSERT INTO ${ERASED} (sourceId, videoId, title, at) SELECT ?1, v.videoId, v.title, ?3 FROM json_each(?2) j CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value WHERE true
      ON CONFLICT DO UPDATE SET title = excluded.title, at = excluded.at, work = '', open = ${OPEN}`).bind(source, ids, now),
    // 先從所有清單消失，也不會再排進上傳；真的刪除在下面。
    db.prepare(`UPDATE downloadstarry_sync_videos SET status = 'skipped', error = '${ERASING}' WHERE sourceId = ?1 AND videoId IN (SELECT value FROM json_each(?2))`).bind(source, ids),
  ])));
  // 頁面關掉時請求會中斷，放進 waitUntil 才會做完；來不及的由排程接著做。
  for (const [source] of groups) ctx.waitUntil(hurry(env, ctx, source).catch(error => console.error('videos not erased', error)));
  return readErased(env, member);
}

// ---------- 由排程執行 ----------

/** 去掉已經刪除（或正在刪除）的影片：讀清單時不可以再存回來。 */
export async function unerased(env, id, videos) {
  if (!videos.length) return videos;
  const {results} = await withDb(env, db => db.prepare(`SELECT e.videoId FROM json_each(?2) j CROSS JOIN ${ERASED} e ON e.sourceId = ?1 AND e.videoId = j.value`).bind(id, JSON.stringify(videos.map(video => video.id))).all());
  const gone = new Set(results.map(({videoId}) => videoId));
  return gone.size ? videos.filter(video => !gone.has(video.id)) : videos;
}

/** 每支影片各有一列（或好幾列）的表。 */
const TABLES = ['videos', 'members', 'sorted', 'links', 'files', 'raw', 'shares', 'turns', 'rewrites', 'spares', 'picks', 'repeats', 'names'].map(name => `downloadstarry_sync_${name}`);

/** 先記下要去哪裡刪，再把資料庫裡的紀錄全部清掉，同一個 batch：中途中斷也不會忘記還有檔案沒刪。 */
async function forget(run, ids) {
  const {env, id} = run, db = env.STARRY_ID_DB, list = JSON.stringify(ids);
  const {results} = await db.prepare(`SELECT j.value AS videoId, COALESCE(v.done, '{}') AS done, f.fileId, f.coverId, f.dataId FROM json_each(?2) j
    LEFT JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value LEFT JOIN downloadstarry_sync_files f ON f.sourceId = ?1 AND f.videoId = j.value`).bind(id, list).all();
  const works = results.map(({videoId, done, fileId, coverId, dataId}) => {
    const places = placesOf(done), {gdrive} = JSON.parse(done);
    return [videoId, {gdrive: {ids: [...new Set([fileId, gdrive?.id, coverId, dataId].filter(Boolean))], url: gdrive?.url || ''}, ...places}];
  });
  await db.batch([
    db.prepare(`UPDATE ${ERASED} SET work = json_extract(j.value, '$[1]') FROM json_each(?2) j WHERE sourceId = ?1 AND videoId = json_extract(j.value, '$[0]')`).bind(id, JSON.stringify(works.map(([videoId, work]) => [videoId, JSON.stringify(work)]))),
    ...TABLES.map(table => db.prepare(`DELETE FROM ${table} WHERE sourceId = ?1 AND videoId IN (SELECT value FROM json_each(?2))`).bind(id, list)),
    // 這兩個沒有用影片編號的索引，一次讀一遍就好，所以一百支一起做。
    db.prepare('DELETE FROM downloadstarry_sync_repeats WHERE ofSource = ?1 AND ofVideo IN (SELECT value FROM json_each(?2))').bind(id, list),
    db.prepare('DELETE FROM downloadstarry_sync_marks WHERE userId = ?3 AND sourceId = ?1 AND videoId IN (SELECT value FROM json_each(?2))').bind(id, list, run.row.userId),
    db.prepare('DELETE FROM downloadstarry_gjw_records WHERE contentId IN (SELECT value FROM json_each(?))').bind(JSON.stringify(works.map(([, {gjw}]) => gjw?.id).filter(Boolean))),
  ]);
}

/** 回傳 {ok: true}；refused 是這一支不能自動刪的原因；其他是暫時不行（status, error）。 */
const steps = {
  async gdrive(env, {ids}, videoId) {
    // 除了記得的編號，再用影片編號找一次：以前重存過的也一起刪。
    for (const file of new Set([...ids, ...await filesOf(env, videoId)])) await destroyFile(env, file);
    return {ok: true};
  },
  youtube: (env, {id, channel = ''}) => env.YOUTUBE.deleteVideo({id, channel}),
  odysee: (env, {id, tries}) => odyseeErase(env, {claimId: id, again: Boolean(tries)}),
};

/** 刪一支。一個平台暫時不行時，其他的照樣刪。 */
async function one(run, {videoId, work: saved}, held) {
  const {env, id, state} = run, work = JSON.parse(saved);
  await Promise.all(Object.keys(steps).filter(name => work[name] && !work[name].why && !held(name)).map(async name => {
    const item = work[name];
    let result;
    try { result = await steps[name](env, item, videoId); } catch (error) {
      console.error('video not erased', name, videoId, error);
      result = {ok: false, status: error.status || 500, error: error.detail || ''};
    }
    if (result.ok) return void delete work[name];
    const reason = result.refused || (!wide(result) && [400, 403].includes(result.status) && '平台不讓程式刪這一支');
    if (reason) return void (item.why = reason);
    item.tries = (item.tries || 0) + 1;
    const pause = pauseFor(result.status, result.error, name === 'youtube' ? nextQuotaReset : () => Date.now() + HOUR);
    if (item.tries >= (pause.passing ? TRIES : WAITS)) item.why = `試了 ${item.tries} 次都沒有刪掉`;
    // 額度與授權的問題，上傳也一樣要停；雲端硬碟只是刪不快，不影響存影片。
    else if (pause.passing || name === 'gdrive') (state.rests ||= {})[name] = pause;
    else state.pauses[name] = pause;
  }));
  const hands = handsOf(work).length, open = Object.keys(work).length > hands ? OPEN : hands ? HAND : OVER;
  await env.STARRY_ID_DB.prepare(`UPDATE ${ERASED} SET work = ?, open = ?, title = CASE WHEN ? THEN title ELSE '' END WHERE sourceId = ? AND videoId = ?`).bind(JSON.stringify(work), open, open, id, videoId).run();
}

/** run 是 sync.js 正在處理這個帳號的那一輪。最多用掉一半的時間（alone 是只做這件事）；沒做完就把 run.unerased 設成 true，同一輪會再回來。 */
export async function erase(run, alone = false) {
  const {env, id, state} = run, db = env.STARRY_ID_DB, until = alone ? run.deadline : Date.now() + (run.deadline - Date.now()) / 2;
  const pending = async fresh => (await withDb(env, () => db.prepare(`SELECT videoId, work FROM ${ERASED} WHERE sourceId = ? AND open = ${OPEN} AND work ${fresh ? '=' : '!='} '' LIMIT ${fresh ? CHUNK : MOST}`).bind(id).all())).results;
  run.unerased = false;
  for (let fresh; (fresh = await pending(true)).length;) await forget(run, fresh.map(({videoId}) => videoId));
  const held = name => [state.rests?.[name], state.pauses?.[name]].some(rest => rest?.until > Date.now()), jobs = await pending(false);
  const lane = async () => {
    for (let job; (job = jobs.shift());) {
      if (Date.now() >= until) { run.unerased = true; return; }
      const work = JSON.parse(job.work);
      if (Object.keys(steps).some(name => work[name] && !work[name].why && !held(name))) await one(run, job, held);
    }
  };
  if (jobs.length) await run.show({kind: 'erase', title: ''});
  await Promise.all(Array.from({length: LANES}, lane));
}
