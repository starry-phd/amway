/**
 * 把已經上傳的影片換成現在的「欄位對應」：標題、說明、標籤、封面、日期，整份用最新的設定重寫。
 *
 * 影片不重新上傳，所以網址、觀看次數、誰看得到、播放清單都不變。內容全部來自雲端硬碟的資料檔與封面，不查 TikHub、不花錢。
 * 擁有者選好影片就記進 downloadstarry_sync_rewrites，由排程（sync.js 的 start）一支一支改，doneAt 是 0 表示還沒改。
 * YouTube 改一支要 50 點額度，換封面再加 50 點，和上傳共用一天 10,000 點；用完就停到額度重新計算，再接著改。
 */
import {TARGETS} from '../web/js/fields.js';
import {openDetails} from './backup.js';
import {withDb} from './db.js';
import {HttpError, json, readJson} from './http.js';
import {odyseeRewrite, savedRecord, saveRecord} from './platforms.js';
import {pauseFor} from './privacy.js';
import {notify} from './push.js';
import {linksOf, taipei} from './videos.js';
import {formOf, MEMBERS, nextQuotaReset, settingsOf} from './sync.js';
import {cleanMetadata} from './youtube.js';

const MINUTE = 60000, HOUR = 60 * MINUTE;
const TRIES = 3, MOST = 10000;
const WORK = 'downloadstarry_sync_rewrites';
const NAMES = Object.keys(TARGETS);

// ---------- 給網頁和其他 App 用的 ----------

/** 進度：共幾項、改好幾項、失敗幾項（一支影片在一個平台算一項）。沒有排過，或做完超過一天，就是 null。 */
export async function describeRewrites(env, id, state, now = Date.now()) {
  const {results} = await withDb(env, db => db.prepare(`
    SELECT platform, COUNT(*) AS total, SUM(doneAt > 0 AND error = '') AS done, SUM(error != '') AS failed, MAX(doneAt) AS last FROM ${WORK} WHERE sourceId = ? GROUP BY platform`).bind(id).all());
  const sum = name => results.reduce((total, row) => total + row[name], 0), left = sum('total') - sum('done') - sum('failed');
  if (!results.length || (!left && Math.max(...results.map(({last}) => last)) < now - 24 * HOUR)) return null;
  const waiting = new Set(results.filter(({total, done, failed}) => total > done + failed).map(({platform}) => platform)), stuck = state.stuck?.rewrite;
  return {
    total: sum('total'), done: sum('done'), failed: sum('failed'), left, platforms: Object.fromEntries(results.map(({platform, total, done, failed}) => [platform, {total, done, failed}])),
    pauses: [...Object.entries({...state.rests, ...state.pauses}).filter(([name]) => waiting.has(name)), ...(left && stuck ? [['', stuck]] : [])].filter(([, {until}]) => until > now).map(([platform, pause]) => ({platform, ...pause})),
  };
}

/** 已經上傳的每一支影片，以及在各平台是不是最新的欄位設定。只問進度（?progress=1）時不讀影片。 */
export async function readRewrites(env, row, brief = false) {
  if (brief) return json({progress: await describeRewrites(env, row.id, JSON.parse(row.state))});
  const settings = settingsOf(row.settings), {results} = await withDb(env, db => db.prepare(`
    SELECT v.videoId, v.title, v.publishedAt, v.duration, v.done,
      (SELECT json_group_object(r.platform, json_array(r.doneAt, r.error, r.note)) FROM ${WORK} r WHERE r.sourceId = v.sourceId AND r.videoId = v.videoId) AS work,
      (SELECT json_group_array(m.listId) FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId) AS lists
    FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND (${NAMES.map(name => `json_extract(v.done, '$.${name}.id') > ''`).join(' OR ')}) ORDER BY v.publishedAt DESC, v.videoId DESC`).bind(row.id).all());
  const forms = Object.fromEntries(NAMES.map(name => [name, formOf(settings, name)]));
  return json({
    progress: await describeRewrites(env, row.id, JSON.parse(row.state)),
    videos: results.map(video => {
      const done = JSON.parse(video.done), work = JSON.parse(video.work), links = Object.fromEntries(linksOf(video.done).map(({platform, url}) => [platform, url]));
      return {id: video.videoId, title: video.title, publishedAt: taipei(video.publishedAt), duration: video.duration || null, lists: JSON.parse(video.lists), platforms: Object.fromEntries(NAMES.filter(name => done[name]?.id).map(name => {
        const [doneAt, error, note] = work[name] || [1, '', ''];
        return [name, {url: links[name] || '', state: !doneAt ? 'waiting' : error ? 'failed' : done[name].form === forms[name] ? 'fresh' : 'old', ...(done[name].renewed && {at: done[name].renewed}), ...(error && {error}), ...(note && {note})}];
      }))};
    }),
  });
}

/** 排進去、停止，或重試失敗的。videos 是影片編號，platforms 省略就是傳過的都改，cover 是 false 就不換封面。 */
export async function changeRewrites(request, env, id) {
  const {action = 'start', videos, platforms = NAMES, cover = true} = await readJson(request), db = env.STARRY_ID_DB, now = Date.now();
  if (!['start', 'stop', 'retry'].includes(action)) throw new HttpError(400, '不支援的操作');
  if (action === 'stop') return void await withDb(env, () => db.prepare(`DELETE FROM ${WORK} WHERE sourceId = ? AND doneAt = 0`).bind(id).run());
  if (action === 'retry') await withDb(env, () => db.prepare(`UPDATE ${WORK} SET doneAt = 0, tries = 0, error = '' WHERE sourceId = ? AND error != ''`).bind(id).run());
  else {
    const ids = [...new Set(Array.isArray(videos) ? videos.map(String) : [])].filter(item => /^\d{1,32}$/.test(item));
    if (!ids.length || ids.length > MOST) throw new HttpError(400, `videos 要有 1～${MOST} 個影片編號`);
    if (!Array.isArray(platforms) || !platforms.length || platforms.some(name => !NAMES.includes(name))) throw new HttpError(400, `platforms 只能是 ${NAMES.join('、')}`);
    // 上一次的都做完了，進度就重新算；還沒做完的，新選的接在後面。
    const [, {results}] = await withDb(env, () => db.batch([
      db.prepare(`DELETE FROM ${WORK} WHERE sourceId = ?1 AND NOT EXISTS (SELECT 1 FROM ${WORK} WHERE sourceId = ?1 AND doneAt = 0)`).bind(id),
      db.prepare(`INSERT OR REPLACE INTO ${WORK} (sourceId, videoId, platform, cover, at)
        SELECT v.sourceId, v.videoId, p.value, ?4, ?5 FROM json_each(?2) j CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = j.value CROSS JOIN json_each(?3) p
        WHERE json_extract(v.done, '$.' || p.value || '.id') > '' RETURNING videoId`).bind(id, JSON.stringify(ids), JSON.stringify(platforms), Number(cover !== false), now),
    ]));
    if (!results.length) throw new HttpError(400, '選的影片還沒有上傳到這些平台');
  }
  await db.prepare("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.rests', '$.stuck.rewrite') WHERE id = ?").bind(id).run();
}

// ---------- 由排程執行 ----------

const steps = {
  async youtube(env, {id, channel = ''}, {title, description, tags, recordingDate, containsSyntheticMedia}, cover) {
    return env.YOUTUBE.rewrite({id, channel, title, description, tags, recordingDate, containsSyntheticMedia, cover});
  },
  async gjw(env, {id, privacy}, {title, description}, cover) {
    const record = await savedRecord(env, id), result = await env.PLATFORMS.rewriteGjw({id, record, privacy: privacy || record?.visibility || 'private', title, description, cover});
    if (result.ok) await saveRecord(env, id, result.record);
    // 403 可能只是這支影片屬於之前連接的帳號，別讓它擋住其他影片。
    return result.status === 403 && !/scope|token|active/i.test(result.error) ? {ok: false, refused: '這支影片不屬於現在連接的乾淨世界帳號'} : result;
  },
  async odysee(env, {id}, {title, description, tags}, cover, publishedAt) {
    try {
      const {refused} = await odyseeRewrite(env, {claimId: id, title, description, tags, publishedAt, cover});
      return refused ? {ok: false, refused} : {ok: true};
    } catch (error) {
      console.error('Odysee video not rewritten', id, error.message);
      return {ok: false, status: error.status || 500, error: error.detail || ''};
    }
  },
};

/**
 * run 是 sync.js 正在處理這個帳號的那一輪。最多用掉一半的時間，其餘留給存影片和上傳；沒做完就把 run.unwritten 設成 true，同一輪會再回來。
 * 一個平台暫時不能改（額度、授權、連不上）時只停那個平台，其他平台照樣改。
 */
export async function rewrite(run) {
  const {env, id, state} = run, db = env.STARRY_ID_DB, until = Date.now() + (run.deadline - Date.now()) / 2;
  run.unwritten = false;
  state.rests = Object.fromEntries(Object.entries(state.rests || {}).filter(([, rest]) => rest.until > Date.now()));
  const held = name => Boolean(state.rests[name] || state.pauses[name]), free = NAMES.filter(name => !held(name));
  if (!free.length) return;
  // 先看有哪些要改，只讀一次；剛試過失敗的排後面。
  const {results: jobs} = await withDb(env, () => db.prepare(`
    SELECT r.videoId, r.platform FROM ${WORK} r CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = r.sourceId AND v.videoId = r.videoId
    WHERE r.sourceId = ? AND r.doneAt = 0 AND r.platform IN (${free.map(name => `'${name}'`).join()}) ORDER BY r.tries, v.publishedAt DESC, v.videoId DESC, r.platform LIMIT 2000`).bind(id).all());
  if (!jobs.length) return;
  const groups = new Map();
  for (const {videoId, platform} of jobs) groups.set(videoId, [...groups.get(videoId) || [], platform]);

  for (const [videoId, platforms] of groups) {
    if (Date.now() >= until) { run.unwritten = true; break; }
    if (!platforms.some(name => !held(name))) continue;
    await run.refresh('publish'); // 拿最新的欄位對應
    if (run.settings.hidden) return;
    const video = await db.prepare('SELECT * FROM downloadstarry_sync_videos WHERE sourceId = ? AND videoId = ?').bind(id, videoId).first();
    // 可能剛按了停止。
    const {results: wanted} = await db.prepare(`SELECT * FROM ${WORK} WHERE sourceId = ? AND videoId = ? AND doneAt = 0`).bind(id, videoId).all(), mine = wanted.filter(({platform}) => platforms.includes(platform) && !held(platform));
    if (!video || !mine.length) continue;
    await run.show({kind: 'rewrite', title: video.title});
    await run.record(videoId).catch(error => console.error('data file not written', videoId, error.message)); // 說明要帶的資料先補齊
    const found = await openDetails(env, id, videoId).catch(error => { console.error('details unavailable', videoId, error.message); return null; });
    await Promise.all(mine.map(job => one(run, video, job, found)));
  }

  const {results: [count]} = await db.prepare(`SELECT SUM(doneAt = 0) AS left, SUM(doneAt > 0 AND error = '') AS done, SUM(error != '') AS failed FROM ${WORK} WHERE sourceId = ?`).bind(id).all();
  if (!count.left && count.done + count.failed) {
    run.ctx.waitUntil(notify(env, 's.userId = ?', run.row.userId, {
      title: `繁星捕手｜「${run.row.name}」的影片資訊更新好了`, body: count.failed ? `改好 ${count.done} 項，${count.failed} 項沒有成功，請到「更新影片資訊」查看。` : `${count.done} 項都改好了。`, url: `/rewrite?source=${id}`,
    }).catch(error => console.error('rewrites not announced', error)));
  }
}

/** 改一支影片在一個平台上的資訊，並記下結果。 */
async function one(run, video, {platform, cover, tries}, found) {
  const {env, id, state} = run, db = env.STARRY_ID_DB, {videoId} = video, set = (sql, ...values) => db.prepare(`UPDATE ${WORK} SET ${sql} WHERE sourceId = ? AND videoId = ? AND platform = ? AND doneAt = 0`).bind(...values, id, videoId, platform);
  const give = reason => set('doneAt = ?, error = ?', Date.now(), reason.slice(0, 200)).run();
  const rest = pause => { state.rests[platform] = pause; };
  let result, draft;
  try {
    if (!found) throw Object.assign(new Error('details unavailable'), {reason: '暫時讀不到雲端硬碟裡的資料'});
    if (!found.draft.title) return await give('雲端硬碟裡沒有這支影片的資料');
    draft = run.draftOf(video, found.draft);
    const {cover: wanted, publishedAt, ...body} = run.request(platform, draft), image = cover && wanted ? found.cover : null;
    result = await steps[platform](env, JSON.parse(video.done)[platform], cleanMetadata(body), image, publishedAt);
    if (result.ok && cover && wanted && !image) result.note = '雲端硬碟裡沒有封面，沿用原本的封面';
  } catch (error) {
    console.error('video not rewritten', platform, videoId, error);
    result = {ok: false, status: 500, error: '', reason: error.reason};
  }
  if (result.ok) {
    const [form, now] = [formOf(run.settings, platform), Date.now()];
    await db.batch([
      set("doneAt = ?, error = '', note = ?", now, result.note || ''),
      db.prepare(`UPDATE downloadstarry_sync_videos SET title = ?, tags = ?, done = json_set(done, '$.${platform}.form', ?, '$.${platform}.renewed', ?) WHERE sourceId = ? AND videoId = ?`)
        .bind(draft.title, JSON.stringify(draft.tags || []), form, now, id, videoId),
    ]);
    return;
  }
  if (result.refused) return void await give(result.refused);
  if (result.busy) return rest({until: Date.now() + HOUR, reason: 'YouTube 說短時間換太多封面，休息一下再繼續'});
  const pause = pauseFor(result.status, result.error, platform === 'youtube' ? nextQuotaReset : () => Date.now() + HOUR);
  if (!pause.passing) { state.pauses[platform] = pause; return; } // 額度與授權的問題，上傳也一樣要停
  rest({...pause, ...(result.reason && {reason: `${result.reason}，會自動再試`})});
  if (tries + 1 >= TRIES) await give(`試了 ${TRIES} 次都沒有成功：${result.reason || result.error || '平台沒有回應'}`);
  else await set('tries = tries + 1').run();
}
