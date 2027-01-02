/**
 * 把已經上傳的影片換成現在的「欄位對應」：標題、說明、標籤、封面、日期，整份用最新的設定重寫。
 *
 * 影片不重新上傳，所以網址、觀看次數、誰看得到都不變。內容全部來自雲端硬碟的資料檔與封面，不查 TikHub、不花錢。
 * 也可以一起（或只）把影片放回現在的播放清單：清單在平台上被刪掉就重建，影片已經在裡面就不動；不會把影片從任何清單移出來。
 * 也可以一起（或只）填 YouTube 和 Odysee 的固定欄位（settings.fixed，微信沒有的資料，每支都一樣）：只動指定的那幾項，標題、說明、標籤都不變。
 * 擁有者選好影片就記進 downloadstarry_sync_rewrites，由排程（sync.js 的 start）一支一支改，doneAt 是 0 表示還沒改。
 * YouTube 改一支要 50 點額度，換封面再加 50 點，和上傳共用一天 10,000 點；用完就停到額度重新計算，再接著改。
 * 排進去時選「慢慢更新」（slow）的，YouTube 每天只用自動作業的那一份額度（quota.js 的 savedFor），而且排在擁有者正在等的後面。
 * Odysee 改一支會從帳號裡扣一點 LBC 手續費（2026-12-25 實測約 0.0007 LBC），不夠時也是先停下來。
 */
import {isVague} from '../web/js/category.js';
import {fixedOf, needsShelf, TARGETS} from '../web/js/fields.js';
import {openDetails} from './backup.js';
import {withDb} from './db.js';
import {HttpError, json, readJson} from './http.js';
import {addToPlaylist, odyseeRewrite, Refused, savedRecord, saveRecord} from './platforms.js';
import {pauseFor} from './privacy.js';
import {notify} from './push.js';
import {heldBack, savedFor} from './quota.js';
import {linksOf, taipei} from './videos.js';
import {formOf, listTitle, markOf, MEMBERS, nextQuotaReset, settingsOf} from './sync.js';
import {GONE, wide} from './youtube-api.js';
import {cleanMetadata} from './youtube.js';

const MINUTE = 60000, HOUR = 60 * MINUTE;
const TRIES = 3, MOST = 10000;
const WORK = 'downloadstarry_sync_rewrites';
/** 記在 cover 欄位，可以相加：換封面、放進播放清單、標題等資訊與封面都不動（只做其他選的）、填固定欄位、慢慢更新。 */
const COVER = 1, LISTS = 2, BARE = 4, FIXED = 8, SLOW = 16;
const NAMES = Object.keys(TARGETS);
/** 只填固定欄位時，要改哪些平台：有指定的才改。 */
const pinnedOn = (settings, platforms) => platforms.filter(name => fixedOf(settings.fixed, name));

// ---------- 給網頁和其他 App 用的 ----------

/** 進度：共幾項、改好幾項、失敗幾項（一支影片在一個平台算一項）。沒有排過，或做完超過一天，就是 null。 */
export async function describeRewrites(env, id, state, now = Date.now()) {
  const {results} = await withDb(env, db => db.prepare(`
    SELECT platform, COUNT(*) AS total, SUM(doneAt > 0 AND error = '') AS done, SUM(error != '') AS failed, MAX(doneAt) AS last, SUM(doneAt = 0 AND NOT cover & ${SLOW}) AS urgent FROM ${WORK} WHERE sourceId = ? GROUP BY platform`).bind(id).all());
  const sum = name => results.reduce((total, row) => total + row[name], 0), left = sum('total') - sum('done') - sum('failed');
  if (!results.length || (!left && Math.max(...results.map(({last}) => last)) < now - 24 * HOUR)) return null;
  const waiting = new Set(results.filter(({total, done, failed}) => total > done + failed).map(({platform}) => platform)), stuck = state.stuck?.rewrite;
  // 留給擁有者的額度只擋慢慢更新的；自動上傳因此暫停，也不影響這裡。
  const resting = {...(state.slow && !results.find(({platform}) => platform === 'youtube')?.urgent && {youtube: state.slow}), ...state.rests, ...Object.fromEntries(Object.entries(state.pauses || {}).filter(([, {saved}]) => !saved))};
  return {
    total: sum('total'), done: sum('done'), failed: sum('failed'), left, platforms: Object.fromEntries(results.map(({platform, total, done, failed}) => [platform, {total, done, failed}])),
    pauses: [...Object.entries(resting).filter(([name]) => waiting.has(name)), ...(left && stuck ? [['', stuck]] : [])].filter(([, {until}]) => until > now).map(([platform, pause]) => ({platform, ...pause})),
  };
}

/** 已經上傳的每一支影片，以及在各平台是不是最新的欄位設定。只問進度（?progress=1）時不讀影片。 */
export async function readRewrites(env, row, brief = false) {
  if (brief) return json({progress: await describeRewrites(env, row.id, JSON.parse(row.state))});
  const settings = settingsOf(row.settings), {results} = await withDb(env, db => db.prepare(`
    SELECT v.videoId, v.title, v.publishedAt, v.duration, v.done,
      (SELECT json_group_object(r.platform, json_array(r.doneAt, r.error, r.note)) FROM ${WORK} r WHERE r.sourceId = v.sourceId AND r.videoId = v.videoId) AS work,
      (SELECT json_group_array(m.listId) FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId) AS lists,
      (SELECT l.name FROM ${MEMBERS} CROSS JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId ORDER BY l.enabled DESC, l.position LIMIT 1) AS shelf
    FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND (${NAMES.map(name => `json_extract(v.done, '$.${name}.id') > ''`).join(' OR ')}) ORDER BY v.publishedAt DESC, v.videoId DESC`).bind(row.id).all());
  const forms = Object.fromEntries(NAMES.map(name => [name, formOf(settings, name)])), pins = Object.fromEntries(NAMES.map(name => [name, fixedOf(settings.fixed, name)]));
  return json({
    progress: await describeRewrites(env, row.id, JSON.parse(row.state)),
    videos: results.map(video => {
      const done = JSON.parse(video.done), work = JSON.parse(video.work), links = Object.fromEntries(linksOf(video.done).map(({platform, url}) => [platform, url])), mark = markOf(settings, video.shelf), lists = JSON.parse(video.lists);
      return {id: video.videoId, title: video.title, publishedAt: taipei(video.publishedAt), duration: video.duration || null, lists, platforms: Object.fromEntries(NAMES.filter(name => done[name]?.id).map(name => {
        const [doneAt, error, note] = work[name] || [1, '', ''], dated = done[name].form !== forms[name] || (done[name].mark ?? mark) !== mark || Boolean(done[name].shelf) && !lists.includes(done[name].shelf), unfixed = Boolean(pins[name]) && done[name].fixed !== pins[name]; // 指定的固定欄位還沒填上
        return [name, {url: links[name] || '', covered: Boolean(done[name].form && !done[name].bare), filed: lists.every(list => done[name].lists?.includes(list)), state: !doneAt ? 'waiting' : error ? 'failed' : dated || unfixed ? 'old' : 'fresh', ...(dated && {dated}), ...(unfixed && {unfixed}), ...(done[name].renewed && {at: done[name].renewed}), ...(error && {error}), ...(note && {note}), ...(name === 'youtube' && (done.youtube.channel || '') !== settings.youtubeChannel && {elsewhere: true})}];
      }))};
    }),
  });
}

/** 上一次的都做完了，進度就重新算；還沒做完的，新選的接在後面。 */
const restart = (db, id) => db.prepare(`DELETE FROM ${WORK} WHERE sourceId = ?1 AND NOT EXISTS (SELECT 1 FROM ${WORK} WHERE sourceId = ?1 AND doneAt = 0)`).bind(id);
/** 排進去，只排已經傳到那個平台的。ids 是 null 時是全部。還在排隊的，兩次選的都要做。ours 是 true 只排資訊由我們寫的，false 只排擁有者以前自己上傳的。 */
const enlist = (db, id, ids, platforms, parts, now, ours) => db.prepare(`INSERT INTO ${WORK} (sourceId, videoId, platform, cover, at)
  SELECT v.sourceId, v.videoId, p.value, ?4, ?5 FROM ${ids ? 'json_each(?2) j CROSS JOIN downloadstarry_sync_videos v ON v.videoId = j.value' : 'downloadstarry_sync_videos v'} CROSS JOIN json_each(?3) p
  WHERE v.sourceId = ?1 AND ?2 > '' AND json_extract(v.done, '$.' || p.value || '.id') > ''${ours === undefined ? '' : ` AND json_extract(v.done, '$.' || p.value || '.form') IS ${ours ? 'NOT ' : ''}NULL`}
  ON CONFLICT DO UPDATE SET at = excluded.at, tries = 0, doneAt = 0, error = '', note = '', cover = CASE
    WHEN doneAt > 0 THEN excluded.cover ELSE (cover | excluded.cover) & (~${BARE | SLOW} | (cover & excluded.cover)) END
  RETURNING videoId`).bind(id, JSON.stringify(ids || []), JSON.stringify(platforms), parts, now);
const wake = (db, id) => db.prepare("UPDATE downloadstarry_sync_sources SET state = json_remove(state, '$.rests', '$.stuck.rewrite') WHERE id = ?").bind(id);

/** 改了影片名稱以後，平台的標題跟著換；封面和播放清單不動。 */
export const followTitle = (db, id, videos, platforms, now) => [restart(db, id), enlist(db, id, videos, platforms, 0, now), wake(db, id)];
/** 分類改名以後，Odysee 標題上的名稱跟著換。 */
export const followName = (db, id, videos, now) => [restart(db, id), enlist(db, id, videos, ['odysee'], LISTS, now), wake(db, id)];
/**
 * 改了分類以後，已經上傳的跟著換：播放清單、由分類變成的標籤，以及 Odysee 標題上的清單名稱。其他內容照現在的設定，封面不動。
 * 播放清單不當標籤時（tagged 是 false），以及擁有者以前自己上傳的，YouTube 與乾淨世界只換播放清單。
 */
export const followMoves = (db, id, videos, now, tagged) => [restart(db, id), ...tagged ? [enlist(db, id, videos, ['youtube', 'gjw'], LISTS, now, true), enlist(db, id, videos, ['youtube', 'gjw'], BARE | LISTS, now, false)] : [enlist(db, id, videos, ['youtube', 'gjw'], BARE | LISTS, now)], enlist(db, id, videos, ['odysee'], LISTS, now), wake(db, id)];

/** 排進去（start）、停止，或重試失敗的；go 是不改排隊的內容，請伺服器馬上接著做。回傳做了哪一種。videos 是影片編號，或 'all' 是傳過的全部；platforms 省略就是傳過的都改。info 是標題等資訊，cover 是封面，lists 是播放清單，fixed 是固定欄位（省略時和 info 相同）。slow 是慢慢更新。 */
export async function changeRewrites(request, env, {id, settings}) {
  const {action = 'start', videos, platforms = NAMES, info = true, cover = true, lists = false, fixed = info, slow = false} = await readJson(request), db = env.STARRY_ID_DB, now = Date.now();
  if (!['start', 'stop', 'retry', 'go'].includes(action)) throw new HttpError(400, '不支援的操作');
  if (action === 'go') return action;
  if (action === 'stop') {
    await withDb(env, () => db.prepare(`DELETE FROM ${WORK} WHERE sourceId = ? AND doneAt = 0`).bind(id).run());
    return action;
  }
  if (action === 'retry') await withDb(env, () => db.prepare(`UPDATE ${WORK} SET doneAt = 0, tries = 0, error = '' WHERE sourceId = ? AND error != ''`).bind(id).run());
  else {
    const every = videos === 'all', ids = [...new Set(Array.isArray(videos) ? videos.map(String) : [])].filter(item => /^\d{1,32}$/.test(item));
    if (!every && (!ids.length || ids.length > MOST)) throw new HttpError(400, `videos 要有 1～${MOST} 個影片編號，或是 "all"`);
    if (!Array.isArray(platforms) || !platforms.length || platforms.some(name => !NAMES.includes(name))) throw new HttpError(400, `platforms 只能是 ${NAMES.join('、')}`);
    const filling = fixed ? pinnedOn(settingsOf(settings), platforms) : [];
    if (info === false && !lists && !filling.length) throw new HttpError(400, fixed ? '這些平台還沒有指定固定欄位' : '至少選一項要更新的內容');
    const parts = (info === false ? BARE : cover === false ? 0 : COVER) | (lists ? LISTS : 0) | (filling.length ? FIXED : 0) | (slow === true ? SLOW : 0);
    const where = info === false && !lists ? filling : platforms;
    const [, {results}] = await withDb(env, () => db.batch([restart(db, id), enlist(db, id, every ? null : ids, where, parts, now)]));
    if (!results.length) throw new HttpError(400, '選的影片還沒有上傳到這些平台');
  }
  await wake(db, id).run();
  return action;
}

// ---------- 由排程執行 ----------

const steps = {
  async youtube(env, {id, channel = ''}, {title, description, tags, recordingDate, containsSyntheticMedia, fixed}, cover) {
    return env.YOUTUBE.rewrite({id, channel, title, description, tags, recordingDate, containsSyntheticMedia, fixed, cover});
  },
  async gjw(env, {id, privacy}, {title, description}, cover) {
    const record = await savedRecord(env, id), result = await env.PLATFORMS.rewriteGjw({id, record, privacy: privacy || record?.visibility || 'private', title, description, cover});
    if (result.ok) await saveRecord(env, id, result.record);
    // 403 可能只是這支影片屬於之前連接的帳號，別讓它擋住其他影片。
    return result.status === 403 && !/scope|token|active/i.test(result.error) ? {ok: false, refused: '這支影片不屬於現在連接的乾淨世界帳號'} : result;
  },
  async odysee(env, {id}, {title, description, tags, fixed}, cover, publishedAt) {
    try {
      const {refused} = await odyseeRewrite(env, {claimId: id, title, description, tags, publishedAt, cover, fixed});
      return refused ? {ok: false, refused} : {ok: true};
    } catch (error) {
      console.error('Odysee video not rewritten', id, error.message);
      return {ok: false, status: error.status || 500, error: error.detail || ''};
    }
  },
};

/**
 * run 是 sync.js 正在處理這個帳號的那一輪。最多用掉一半的時間，其餘留給存影片和上傳（alone 是這一輪只做這件事，時間全部給它）；沒做完就把 run.unwritten 設成 true，同一輪會再回來。
 * 一個平台暫時不能改（額度、授權、連不上）時只停那個平台，其他平台照樣改。
 */
export async function rewrite(run, alone = false) {
  const {env, id, state} = run, db = env.STARRY_ID_DB, until = alone ? run.deadline : Date.now() + (run.deadline - Date.now()) / 2;
  run.unwritten = false;
  state.rests = Object.fromEntries(Object.entries(state.rests || {}).filter(([, rest]) => rest.until > Date.now()));
  const held = name => Boolean(state.rests[name] || state.pauses[name] && !state.pauses[name].saved), free = NAMES.filter(name => !held(name));
  if (!free.length) return;
  // 今天留給擁有者的額度，慢慢更新的不可以用。每支影片看它傳在哪個頻道。
  let budget;
  const later = ({platform, cover}, channel) => platform === 'youtube' && Boolean(cover & SLOW && heldBack(budget, channel || ''));
  const save = async () => { budget = await savedFor(env, run.row.userId); state.slow = heldBack(budget, run.settings.youtubeChannel) || undefined; };
  await save();
  const full = budget.all ? '1' : `COALESCE(json_extract(v.done, '$.youtube.channel'), '') IN (SELECT value FROM json_each(?2))`;
  // 先看有哪些要改，只讀一次；擁有者正在等的先做，剛試過失敗的排後面。
  const {results: jobs} = await withDb(env, () => db.prepare(`
    SELECT r.videoId, r.platform, r.cover, json_extract(v.done, '$.youtube.channel') AS channel FROM ${WORK} r CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = r.sourceId AND v.videoId = r.videoId
    WHERE r.sourceId = ?1 AND ?2 > '' AND r.doneAt = 0 AND r.platform IN (${free.map(name => `'${name}'`).join()}) AND NOT (r.platform = 'youtube' AND r.cover & ${SLOW} AND ${full}) ORDER BY r.cover & ${SLOW}, r.tries, v.publishedAt DESC, v.videoId DESC, r.platform LIMIT 2000`).bind(id, JSON.stringify(Object.keys(budget.channels))).all());
  if (!jobs.length) return;
  const groups = new Map();
  for (const job of jobs) groups.set(job.videoId, [...groups.get(job.videoId) || [], job]);

  for (const [videoId, chosen] of groups) {
    const platforms = chosen.map(({platform}) => platform);
    if (Date.now() >= until) { run.unwritten = true; break; }
    if (chosen.some(job => job.platform === 'youtube' && job.cover & SLOW && !later(job, job.channel))) await save();
    if (!chosen.some(job => !held(job.platform) && !later(job, job.channel))) continue;
    await run.refresh('publish'); // 拿最新的欄位對應
    if (run.settings.hidden) return;
    const video = await db.prepare('SELECT * FROM downloadstarry_sync_videos WHERE sourceId = ? AND videoId = ?').bind(id, videoId).first();
    // 可能剛按了停止。
    const {results: wanted} = await db.prepare(`SELECT * FROM ${WORK} WHERE sourceId = ? AND videoId = ? AND doneAt = 0`).bind(id, videoId).all(), mine = wanted.filter(job => platforms.includes(job.platform) && !held(job.platform) && !later(job, chosen[0].channel));
    if (!video || !mine.length) continue;
    await run.show({kind: 'rewrite', title: video.title});
    let found = null;
    if (mine.some(({platform, cover}) => !(cover & BARE) || platform === 'youtube' && cover & FIXED && remarks(run.settings.fixed))) {
      await run.record(videoId).catch(error => console.error('data file not written', videoId, error.message)); // 說明要帶的資料先補齊
      found = await openDetails(env, id, videoId).catch(error => { console.error('details unavailable', videoId, error.message); return null; });
    }
    await Promise.all(mine.map(job => one(run, video, job, found)));
  }

  const {results: [count]} = await db.prepare(`SELECT SUM(doneAt = 0) AS left, SUM(doneAt > 0 AND error = '') AS done, SUM(error != '') AS failed FROM ${WORK} WHERE sourceId = ?`).bind(id).all();
  if (!count.left && count.done + count.failed) {
    run.ctx.waitUntil(notify(env, 's.userId = ?', run.row.userId, {
      title: `繁星捕手｜「${run.row.name}」的影片資訊更新好了`, body: count.failed ? `改好 ${count.done} 項，${count.failed} 項沒有成功，請到「更新影片資訊」查看。` : `${count.done} 項都改好了。`, url: `/rewrite?source=${id}`,
    }).catch(error => console.error('rewrites not announced', error)));
  }
}

/**
 * 把一支影片放進現在的播放清單：勾選的分類，都沒有勾選時是它的全部分類。
 * 每支影片只能屬於一個播放清單，所以 YouTube 會順便從原本的拿掉；其他平台沒有拿掉的功能，stay 是還留在哪些裡面。
 * 回傳 {ids, stay, names}；skip 是本來就不用放，不算失敗；problem 是這支放不進去的原因；ok 是 false 表示暫時不能做，和改資訊時一樣處理。
 */
async function place(run, platform, state, video) {
  const {env, settings} = run, all = (await run.listsOf(video, true)).filter(({name}) => !isVague(name)), ticked = all.filter(({enabled}) => enabled), lists = ticked.length ? ticked : all;
  const loose = '還沒有分類，沒有放進播放清單';
  if (!lists.length) return {skip: loose, problem: loose};
  if (platform === 'odysee' && state.privacy !== 'public') return {skip: 'Odysee 只有公開的影片能放進播放清單'};
  const channel = state.channel || '', names = [];
  if (platform === 'youtube' && !run.shelves?.[channel]) {
    const {connected, complete, playlists} = await env.YOUTUBE.status({channel});
    if (!connected) return {ok: false, status: 401, error: ''};
    if (!complete) return {ok: false, status: 500, error: '', reason: '暫時讀不到 YouTube 的播放清單'};
    (run.shelves ||= {})[channel] = {channel, playlists: run.withNew(playlists, channel)};
  }
  for (const list of lists) {
    const playlist = {title: listTitle(settings, list), privacy: state.privacy || settings.privacy};
    try {
      if (platform === 'youtube') names.push(await run.fileYouTube(list, playlist, state, video, run.shelves[channel], true));
      else {
        await addToPlaylist(env, platform, state.id, playlist, playlist.privacy, {channelId: settings.odyseeChannel});
        names.push(playlist.title);
      }
    } catch (error) {
      console.error('video not put back into its playlist', platform, video.videoId, error);
      const result = {ok: false, status: error.status || 500, error: error.message};
      if (platform !== 'youtube') return {problem: error instanceof Refused ? error.message : `沒有加入播放清單「${playlist.title}」`};
      if (/videoNotFound/i.test(result.error)) return {problem: GONE};
      if (!/playlistNotFound/i.test(result.error)) return wide(result) ? result : {problem: `沒有加入播放清單「${playlist.title}」：YouTube 不接受（${result.status}）`};
      delete run.shelves[channel]; // 剛剛才被刪掉：下次重讀清單，再重建一份
      return {...result, reason: `播放清單「${playlist.title}」剛被刪掉`};
    }
  }
  const ids = lists.map(({listId}) => listId), before = state.lists || [];
  if (platform !== 'youtube') return {ids, stay: before, names};
  try {
    await run.leaveYouTube(state, lists, run.shelves[channel]);
    return {ids, stay: [], names};
  } catch (error) {
    console.error('video not taken out of its old playlist', video.videoId, error);
    return wide({status: error.status || 500, error: error.message}) ? {ok: false, status: error.status || 500, error: error.message} : {ids, stay: before, names, problem: error.stuck || '還留在原本的播放清單'};
  }
}

const UNREAD = {ok: false, status: 500, error: '', reason: '暫時讀不到雲端硬碟裡的資料'};
/** 授權和允許嵌入，YouTube 要連同 AI 聲明一起送，沒送會被清掉，所以要先知道這支影片有沒有。 */
const remarks = ({license, embed}) => Boolean(license || embed);
/** 只填固定欄位，標題、說明、標籤都不動。 */
function pin(run, platform, shown, video, found) {
  const {fixed} = run.settings;
  if (platform !== 'youtube' || !remarks(fixed)) return steps[platform](run.env, shown, {fixed}, null);
  if (!found) return UNREAD;
  const {containsSyntheticMedia = false} = found.draft.title ? run.request('youtube', run.draftOf(video, found.draft)) : {};
  return steps.youtube(run.env, shown, {fixed, containsSyntheticMedia}, null);
}

/** 把一支影片的標題等資訊換成現在的欄位對應。found 是雲端硬碟裡的資料與封面；讀不到就不改，免得用不完整的資料蓋掉平台上的。 */
async function renew(run, platform, shown, video, {cover, pinned}, found) {
  if (!found) return UNREAD;
  if (!found.draft.title) return {refused: '雲端硬碟裡沒有這支影片的資料'};
  const lists = await run.listsOf(video), shelves = lists.length ? lists : await run.listsOf(video, true);
  const draft = run.draftOf(video, found.draft), {cover: wanted, publishedAt, fixed, ...body} = run.request(platform, draft, shelves, shown.privacy || run.settings.privacy), image = cover && wanted ? found.cover : null;
  const result = await steps[platform](run.env, shown, cleanMetadata({...body, ...(pinned && {fixed})}), image, publishedAt);
  return {...result, draft, mark: markOf(run.settings, shelves[0]?.name), shelf: shelves[0]?.listId || '', ...(result.ok && cover && wanted && !image && {note: '雲端硬碟裡沒有封面，沿用原本的封面'})};
}

/** 改一支影片在一個平台上的資訊、固定欄位與播放清單，並記下結果。parts 見 COVER、LISTS、BARE、FIXED。 */
async function one(run, video, {platform, cover: parts, tries}, found) {
  const {env, id, state} = run, db = env.STARRY_ID_DB, {videoId} = video, shown = JSON.parse(video.done)[platform], bare = Boolean(parts & BARE);
  const pinned = parts & FIXED ? fixedOf(run.settings.fixed, platform) : ''; // 這次要填的固定欄位
  const set = (sql, ...values) => db.prepare(`UPDATE ${WORK} SET ${sql} WHERE sourceId = ? AND videoId = ? AND platform = ? AND doneAt = 0`).bind(...values, id, videoId, platform);
  const give = reason => set('doneAt = ?, error = ?', Date.now(), reason.slice(0, 200)).run();
  const rest = pause => { state.rests[platform] = pause; };
  let result, placed = {};
  try {
    if (parts & LISTS) placed = await place(run, platform, shown, video);
    if (placed.ids) {
      const done = /^(沒有加入|還留在原本的)播放清單/.test(shown.note) ? `json_remove(done, '$.${platform}.note')` : 'done';
      await db.prepare(`UPDATE downloadstarry_sync_videos SET done = json_set(${done}, '$.${platform}.lists', json(?)) WHERE sourceId = ? AND videoId = ?`)
        .bind(JSON.stringify([...new Set([...placed.stay, ...placed.ids])]), id, videoId).run();
    }
    if (placed.ok === false) result = placed;
    else if (bare) result = pinned ? await pin(run, platform, shown, video, found) : {ok: true};
    else result = await renew(run, platform, shown, video, {cover: Boolean(parts & COVER), pinned}, found);
  } catch (error) {
    console.error('video not rewritten', platform, videoId, error);
    result = {ok: false, status: 500, error: ''};
  }
  if (result.ok && pinned) await db.prepare(`UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.${platform}.fixed', ?) WHERE sourceId = ? AND videoId = ?`).bind(pinned, id, videoId).run();
  if (result.ok && bare) {
    if (placed.problem && !placed.skip) return void await give(placed.problem);
    return void await set("doneAt = ?, error = '', note = ?", Date.now(), [placed.skip, placed.names && `已放進「${placed.names.join('」「')}」`, pinned && '固定欄位填好了'].filter(Boolean).join('；')).run();
  }
  if (result.ok) {
    const [form, now] = [formOf(run.settings, platform), Date.now()], shelf = needsShelf(platform, shown.privacy || run.settings.privacy) ? result.shelf : null;
    await db.batch([
      set("doneAt = ?, error = '', note = ?", now, [result.note, placed.problem].filter(Boolean).join('；')),
      db.prepare(`UPDATE downloadstarry_sync_videos SET title = ?, tags = ?, done = json_set(done, '$.${platform}.form', ?, '$.${platform}.renewed', ?, '$.${platform}.mark', ?${shelf === null ? '' : `, '$.${platform}.shelf', ?`}) WHERE sourceId = ? AND videoId = ?`)
        .bind(result.draft.title, JSON.stringify(result.draft.tags || []), form, now, result.mark, ...(shelf === null ? [] : [shelf]), id, videoId),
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
