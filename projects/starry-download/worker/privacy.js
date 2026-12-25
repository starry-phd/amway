/**
 * 把一個同步帳號已經上傳的影片全部改成私人，之後也能恢復成原本的狀態。
 *
 * 影響很大，所以：只有擁有者本人登入網站才能開始，API 金鑰不行；開始時要附上確認文字；第二階段會先關掉，之後上傳的也是私人。
 * YouTube 改一支要 50 點額度，一天大約 200 支，因此由排程（sync.js 的 tick）分批做。每支影片原本的狀態記在 done 的 was。
 * 雲端硬碟的檔案本來就只有本人看得到，不必改。
 */
import {withDb} from './db.js';
import {HttpError, readJson} from './http.js';
import {odyseePrivacy, savedRecord} from './platforms.js';
import {notify} from './push.js';
import {failureCode} from './stream.js';
import {RemoteError} from './tus.js';

const MINUTE = 60000, HOUR = 60 * MINUTE;
const BATCH = 20; // YouTube 一次改幾支
export const CONFIRM = '全部改成私人';
const PLATFORMS = ['youtube', 'gjw', 'odysee'];
const at = (name, key) => `json_extract(v.done, '$.${name}.${key}')`;
/** 要改私人的：傳上去了，而且還沒改過。要恢復的：記得原本狀態的。平台拒絕過的先略過，重新開始時再試。 */
const LEFT = {
  hide: name => `(${at(name, 'id')} > '' AND IFNULL(${at(name, 'privacy')}, '') != 'private' AND ${at(name, 'refused')} IS NULL)`,
  restore: name => `(${at(name, 'was')} IS NOT NULL AND ${at(name, 'refused')} IS NULL)`,
};

const readChange = async (env, id) => {
  const row = await withDb(env, db => db.prepare('SELECT * FROM downloadstarry_sync_changes WHERE sourceId = ?').bind(id).first());
  return row && {...row, state: JSON.parse(row.state)};
};

/** 給設定頁看的進度。kind 是最近一次的動作，active 表示還在進行。 */
export async function describePrivacy(env, id, now = Date.now()) {
  const change = await readChange(env, id), left = LEFT[change?.kind || 'hide'];
  const row = await env.STARRY_ID_DB.prepare(`SELECT ${PLATFORMS.map(name => `
      SUM(${at(name, 'id')} > '') AS ${name}, SUM(${left(name)}) AS ${name}Left, SUM(${at(name, 'was')} IS NOT NULL) AS ${name}Was, SUM(${at(name, 'refused')} IS NOT NULL) AS ${name}Refused`).join()}, SUM(${PLATFORMS.map(name => `IFNULL(${at(name, 'id')}, '') > ''`).join(' OR ')}) AS videos
    FROM downloadstarry_sync_videos v WHERE v.sourceId = ?`).bind(id).first();
  const each = (suffix = '') => Object.fromEntries(PLATFORMS.map(name => [name, Number(row[name + suffix]) || 0]));
  const sum = counts => Object.values(counts).reduce((total, value) => total + value, 0);
  const active = Boolean(change && !change.doneAt);
  return {
    kind: change?.kind || '', active, doneAt: change?.doneAt || 0, videos: Number(row.videos) || 0, uploaded: each(), left: active ? each('Left') : {}, restorable: sum(each('Was')), was: each('Was'), refused: change ? sum(each('Refused')) : 0,
    pauses: active ? Object.entries(change.state.pauses || {}).filter(([, pause]) => pause.until > now).map(([platform, pause]) => ({platform, ...pause})) : [],
  };
}

/** 還在改的時候不能繼續同步：兩邊會搶同一份 YouTube 額度。 */
export async function requireSettled(env, id) {
  const change = await readChange(env, id);
  if (change && !change.doneAt) throw new HttpError(409, '正在更改影片的瀏覽權限，完成或停止後才能繼續同步');
}

export async function changePrivacy(request, env, member, id) {
  const {action, confirm} = await readJson(request);
  if (!['hide', 'restore', 'stop'].includes(action)) throw new HttpError(400, '不支援的操作');
  const row = await withDb(env, db => db.prepare('SELECT settings FROM downloadstarry_sync_sources WHERE id = ? AND userId = ?').bind(id, member.id).first());
  if (!row) throw new HttpError(404, '找不到這個同步帳號');
  const db = env.STARRY_ID_DB, now = Date.now(), change = await readChange(env, id);
  if (action === 'stop') {
    await db.prepare('UPDATE downloadstarry_sync_changes SET doneAt = ? WHERE sourceId = ? AND doneAt = 0').bind(now, id).run();
    return;
  }
  if (action === 'hide' && confirm !== CONFIRM) throw new HttpError(400, `請確認後再執行：confirm 要填「${CONFIRM}」`);
  const {uploaded, restorable} = await describePrivacy(env, id);
  if (action === 'hide' && !Object.values(uploaded).some(Boolean)) throw new HttpError(400, '這個帳號還沒有上傳過影片');
  if (action === 'restore' && !restorable) throw new HttpError(400, '沒有可以恢復的影片');
  const settings = JSON.parse(row.settings);
  // 之後同步的影片原本要用什麼權限，恢復時一起還原。
  const before = action === 'hide' && settings.privacy !== 'private' ? settings.privacy : change?.state.before || settings.privacy;
  Object.assign(settings, {privacy: action === 'hide' ? 'private' : before, publish: false, once: null});
  await db.batch([
    db.prepare("UPDATE downloadstarry_sync_sources SET settings = ? WHERE id = ?").bind(JSON.stringify(settings), id),
    db.prepare(`UPDATE downloadstarry_sync_videos AS v SET done = json_remove(done, ${PLATFORMS.map(name => `'$.${name}.refused'`).join()}) WHERE sourceId = ? AND (${PLATFORMS.map(name => `${at(name, 'refused')} IS NOT NULL`).join(' OR ')})`).bind(id),
    db.prepare(`INSERT INTO downloadstarry_sync_changes (sourceId, kind, state, createdAt, doneAt) VALUES (?, ?, ?, ?, 0)
      ON CONFLICT(sourceId) DO UPDATE SET kind = excluded.kind, state = excluded.state, createdAt = excluded.createdAt, doneAt = 0`).bind(id, action, JSON.stringify({before}), now),
  ]);
}

/** 平台暫時不讓我們改：記下原因和下次再試的時間，已經改好的不受影響。passing 是一時連不上，不是額度或授權的問題。 */
export function pauseFor(status, detail, reset) {
  const code = failureCode(status, detail);
  if (code === 'limit') return {until: reset(), reason: '今天的額度用完了，會自動繼續'};
  if (code === 'auth') return {until: Date.now() + 6 * HOUR, reason: '授權已失效，請重新連接'};
  if (code === 'funds') return {until: Date.now() + 6 * HOUR, reason: 'LBC 餘額不足，請先補充少量 LBC'};
  return {until: Date.now() + 20 * MINUTE, reason: '暫時連不上，會自動再試', passing: true};
}

/** 由 tick 呼叫，呼叫前已經鎖定這個帳號。reset 算出 YouTube 額度重新計算的時間。 */
export async function applyPrivacy(env, ctx, row, deadline, reset) {
  const change = await readChange(env, row.id), db = env.STARRY_ID_DB;
  if (!change || change.doneAt) return;
  const {kind} = change, pauses = Object.fromEntries(Object.entries(change.state.pauses || {}).filter(([, {until}]) => until > Date.now()));
  const stopped = async () => (await db.prepare('SELECT doneAt FROM downloadstarry_sync_changes WHERE sourceId = ?').bind(row.id).first())?.doneAt !== 0;

  /** old 是改之前的狀態；refused 是這支影片不能改的原因。 */
  const record = (name, video, {old, refused}) => {
    const path = `$.${name}`, set = (sql, ...values) => db.prepare(`UPDATE downloadstarry_sync_videos SET done = ${sql} WHERE sourceId = ? AND videoId = ?`).bind(...values, row.id, video.videoId);
    if (refused) return set("json_set(done, ? || '.refused', ?)", path, refused);
    if (kind === 'restore') return set("json_remove(json_set(done, ? || '.privacy', ?), ? || '.was')", path, video.was, path);
    // was 只記第一次的：改到一半停止再重新開始，也不會忘記原本的狀態。
    return old === 'private' ? set("json_set(done, ? || '.privacy', 'private')", path) : set("json_set(json_insert(done, ? || '.was', ?), ? || '.privacy', 'private')", path, old, path);
  };
  const wanted = video => kind === 'hide' ? 'private' : video.was;

  const steps = {
    async youtube(videos) {
      const [{channel}] = videos, group = videos.filter(video => video.channel === channel);
      const {changed, refused, stopped: problem} = await env.YOUTUBE.setPrivacy({channel, videos: group.map(video => ({id: video.id, privacy: wanted(video)}))});
      const updates = group.flatMap(video => Object.hasOwn(changed, video.id) ? [record('youtube', video, {old: changed[video.id]})] : Object.hasOwn(refused, video.id) ? [record('youtube', video, {refused: refused[video.id]})] : []);
      if (updates.length) await db.batch(updates);
      if (problem || !updates.length) return pauseFor(problem?.status, problem?.error, reset);
    },
    async gjw([video]) {
      const saved = await savedRecord(env, video.id);
      if (!saved) return void await record('gjw', video, {refused: '沒有保存當時的資料，請到乾淨世界後台改'}).run();
      const result = await env.PLATFORMS.setGjwPrivacy({id: video.id, record: saved, privacy: wanted(video)});
      // 403 可能只是這支影片屬於之前連接的帳號，別讓它擋住其他影片。
      const blocked = !result.ok && (result.status >= 500 || (failureCode(result.status, result.error) && (result.status !== 403 || /scope|token|active/i.test(result.error))));
      if (blocked) return pauseFor(result.status, result.error, () => Date.now() + HOUR);
      await record('gjw', video, result.ok ? {old: String(saved.visibility)} : {refused: `乾淨世界不接受：${result.error}`.slice(0, 200)}).run();
    },
    async odysee([video]) {
      try {
        await record('odysee', video, await odyseePrivacy(env, {claimId: video.id, privacy: wanted(video)})).run();
      } catch (error) {
        console.error('Odysee privacy not changed', error);
        return error instanceof RemoteError ? pauseFor(error.status, error.detail, () => Date.now() + HOUR) : pauseFor(500, '');
      }
    },
  };

  let finished = true;
  for (const name of PLATFORMS) {
    for (;;) {
      const {results} = await db.prepare(`SELECT v.videoId, ${at(name, 'id')} AS id, ${at(name, 'was')} AS was, IFNULL(${at(name, 'channel')}, '') AS channel
        FROM downloadstarry_sync_videos v WHERE v.sourceId = ? AND ${LEFT[kind](name)} ORDER BY channel, v.publishedAt DESC LIMIT ?`).bind(row.id, name === 'youtube' ? BATCH : 1).all();
      if (!results.length) break;
      if (Date.now() >= deadline || pauses[name] || await stopped()) {
        finished = false;
        break;
      }
      const pause = await steps[name](results);
      if (pause) pauses[name] = pause;
    }
  }
  await db.prepare('UPDATE downloadstarry_sync_changes SET state = ?, doneAt = CASE WHEN doneAt = 0 AND ? THEN ? ELSE doneAt END WHERE sourceId = ?')
    .bind(JSON.stringify({...change.state, pauses}), Number(finished), Date.now(), row.id).run();
  if (finished) {
    const {refused} = await describePrivacy(env, row.id);
    ctx.waitUntil(notify(env, 's.userId = ?', row.userId, {
      title: `繁星捕手｜「${row.name}」${kind === 'hide' ? '已全部改成私人' : '已恢復原本的瀏覽權限'}`, body: refused ? `有 ${refused} 支改不了，請到「微信帳號」頁查看。` : '所有影片都處理好了。', url: '/accounts',
    }).catch(error => console.error('privacy change not announced', error)));
  }
}
