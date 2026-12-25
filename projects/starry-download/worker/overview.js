/**
 * 「總覽與重複影片」：所有視頻號帳號並排比較，並找出重複的影片。重複的只傳一支。只讀資料庫，不查 TikHub。
 *
 * 讀清單時的比對（repeats.js）只認得同一個檔案，或說明與長度一字不差的。實際上兩個帳號常常各剪一版：多兩三秒片頭，標題也改寫。
 * 2026-12-25 用正式資料（7,200 支）核對過的規則：不同帳號、30 天內發布、長度差 3 秒內，標題加說明有六成以上相同，幾乎都是同一支。
 * 同一個帳號的系列影片（例如每天一支的「定製營養餐」）說明也很像，所以同帳號要標題或開頭完全相同才算。
 */
import {simplify} from './simplified.js';
import {withDb} from './db.js';
import {HttpError, json, readJson} from './http.js';
import {linksOf} from './videos.js';
import {MEMBERS, plain, settingsOf} from './sync.js';

const DAY = 86400, NEAR = 30 * DAY; // 兩個帳號多半在幾天內各發一次
const CLOSE = 3, LOOSE = 8; // 長度最多差幾秒；差到 8 秒時，文字要更像才算
const LIKE = 0.6, ALMOST = 0.8, SURE = 0.8; // SURE 以上才自動決定只傳哪一支
const NAMELESS = /^微信(视频|影片)号影片$/; // 微信沒有給標題時用的名稱
const clean = text => plain(simplify(String(text ?? '').replace(/[#＃][^\s#＃]+/g, ' ')));

/** 每兩個字一組，用來算兩段文字有多像。 */
function pairsIn(words) {
  const found = new Set();
  for (let at = 0; at < words.length - 1; at++) found.add(words.slice(at, at + 2));
  return found;
}
/** inside 是較短的那一段有多少出現在另一段（標題對整段說明時才比得出來），dice 是兩段整體有多像。 */
function likeness(a, b) {
  const [less, more] = a.size < b.size ? [a, b] : [b, a];
  if (less.size < 5) return {inside: 0, dice: 0};
  let shared = 0;
  for (const pair of less) if (more.has(pair)) shared++;
  return {inside: shared / less.size, dice: 2 * shared / (less.size + more.size)};
}

/**
 * videos 是 {source, title, caption, duration, publishedAt}。回傳 [{kind, members: [第幾支], match, gap}]。
 * kind：both 兩個以上的帳號都有、again 同一個帳號重發、title 標題一樣但長度不同（可能是不同內容）。match 是文字有多像（0～1），gap 是長度差幾秒。
 */
export function findRepeats(videos) {
  const about = videos.map(({title, caption}) => { const name = clean(title), key = NAMELESS.test(name) ? '' : name; return {key, words: `${key}${clean(caption)}`.slice(0, 220)}; });
  const texts = new Map(), textOf = index => { if (!texts.has(index)) texts.set(index, pairsIn(about[index].words)); return texts.get(index); };
  const gapOf = (a, b) => Math.abs(videos[a].duration - videos[b].duration), across = (a, b) => videos[a].source !== videos[b].source;
  const usable = videos.map((_, index) => index).filter(index => videos[index].duration > 0).sort((a, b) => videos[a].publishedAt - videos[b].publishedAt);

  const grouped = keyOf => {
    const groups = new Map();
    for (const index of usable) { const key = keyOf(about[index]); if (key) groups.set(key, [...groups.get(key) || [], index]); }
    return [...groups.values()].filter(({length}) => length > 1);
  };
  const titled = grouped(({key}) => key.length >= 4 && key);

  const found = [];
  for (const [place, a] of usable.entries()) {
    for (let next = place + 1; next < usable.length && videos[usable[next]].publishedAt - videos[a].publishedAt <= NEAR; next++) {
      const b = usable[next], gap = gapOf(a, b);
      if (!across(a, b) || gap > LOOSE) continue;
      const {inside} = likeness(textOf(a), textOf(b));
      if (inside >= (gap <= CLOSE ? LIKE : ALMOST)) found.push({a, b, gap, match: inside});
    }
  }
  const each = (group, run) => group.forEach((a, place) => group.slice(place + 1).forEach(b => run(a, b)));
  for (const group of titled) each(group, (a, b) => { const gap = gapOf(a, b); if (across(a, b) && gap <= CLOSE) found.push({a, b, gap, match: 1}); });
  // 一支影片在另一個帳號最多對到一支：先配最像的。
  found.sort((x, y) => y.match - y.gap / 100 - (x.match - x.gap / 100));
  const taken = new Set(), links = [];
  for (const pair of found) {
    const keys = [`${pair.a}/${videos[pair.b].source}`, `${pair.b}/${videos[pair.a].source}`];
    if (keys.some(key => taken.has(key))) continue;
    keys.forEach(key => taken.add(key));
    links.push(pair);
  }
  const seen = new Set();
  for (const group of [...titled, ...grouped(({words}) => words.length >= 24 && words.slice(8, 48))]) each(group, (a, b) => {
    const gap = gapOf(a, b);
    if (across(a, b) || gap > CLOSE || seen.has(`${a}/${b}`)) return;
    seen.add(`${a}/${b}`);
    const {dice} = likeness(textOf(a), textOf(b));
    if (dice >= ALMOST) links.push({a, b, gap, match: dice});
  });

  // 互相重複的放在同一組。
  const home = videos.map((_, index) => index), rootOf = index => { while (home[index] !== index) index = home[index]; return index; };
  for (const {a, b} of links) home[rootOf(a)] = rootOf(b);
  const groups = new Map();
  for (const {a, b, gap, match} of links) {
    const root = rootOf(a), group = groups.get(root) || {members: new Set(), gap: 0, match: 1};
    group.members.add(a).add(b);
    groups.set(root, Object.assign(group, {gap: Math.max(group.gap, gap), match: Math.min(group.match, match)}));
  }
  const byDate = members => [...members].sort((a, b) => videos[a].publishedAt - videos[b].publishedAt);
  const same = [...groups.values()].map(({members, ...rest}) => ({kind: new Set([...members].map(index => videos[index].source)).size > 1 ? 'both' : 'again', members: byDate(members), ...rest}));
  // 標題一樣、長度不同：已經在同一組的只算一支。
  const named = titled.map(group => [...new Map(group.map(index => [rootOf(index), index])).values()]).filter(({length}) => length > 1)
    .map(members => ({kind: 'title', members: byDate(members), gap: Math.max(...members.map(index => videos[index].duration)) - Math.min(...members.map(index => videos[index].duration)), match: 1}));
  return [...same, ...named];
}

const sum = (list, pick) => list.reduce((total, item) => total + (pick(item) || 0), 0);
const keyOf = ({source, id}) => `${source}/${id}`;
const inBatch = ({done, status}) => status === 'working' || Object.entries(JSON.parse(done)).some(([name, state]) => name !== 'gdrive' && (state.id || state.before));

/**
 * 重複的只傳哪一支（擁有者 2026-12-25 指定）：自動傳檔案較大的，擁有者可以改。回傳 {choice, keep}，keep 是要傳的那幾支。
 * 文字相符八成以上才自動決定，其餘兩支都傳。已經傳到平台上的優先，否則會再傳一份重複的。都還沒存好、不知道大小時先不決定。
 */
export function chooseOne({kind, match, videos}, picks = new Map()) {
  const [mine] = videos.map(video => ({video, ...picks.get(keyOf(video))})).filter(({mode}) => mode).sort((a, b) => b.at - a.at);
  if (mine) return {choice: 'mine', keep: mine.mode === 'only' ? [mine.video] : videos};
  if (!['both', 'again'].includes(kind) || match < SURE) return {choice: 'all', keep: videos};
  const sent = videos.filter(inBatch), saved = videos.filter(({fileId, size}) => fileId && size > 0);
  if (sent.length || !saved.length) return {choice: sent.length ? 'auto' : 'all', keep: sent.length ? sent : videos};
  return {choice: 'auto', keep: [saved.sort((a, b) => b.size - a.size || b.lists.length - a.lists.length || a.publishedAt - b.publishedAt)[0]]};
}

/**
 * 重新比對，把不傳的那幾支記在 downloadstarry_sync_spares（worker/sync.js 的 spare 就是看這裡）。change 是擁有者剛改的 {source, id, keep}。
 * 要把全部影片讀一遍（7,200 支約 4 萬列），所以只在擁有者打開總覽、要開始傳之前，以及每 6 小時做一次。
 */
export async function settle(env, userId, change) {
  const {results: sources} = await withDb(env, db => db.prepare('SELECT id, name, settings FROM downloadstarry_sync_sources WHERE userId = ? ORDER BY createdAt').bind(userId).all());
  if (!sources.length) return {sources, videos: [], groups: [], spares: [], answers: []};
  const db = env.STARRY_ID_DB, parts = 4, owned = JSON.stringify(sources.map(({id}) => id));
  const answers = await db.batch([...sources.flatMap(({id}) => [
    db.prepare(`SELECT v.videoId AS id, v.title, v.publishedAt, v.duration, v.status, v.done, f.fileId, f.size, f.width, f.height, f.coverId, json_extract(f.draft, '$.fields.畫質') AS quality, json_extract(f.draft, '$.title') AS named, substr(json_extract(f.draft, '$.caption'), 1, 300) AS caption, s.url AS share,
        (SELECT json_group_array(l.name) FROM ${MEMBERS} CROSS JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId) AS lists
      FROM downloadstarry_sync_videos v LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId LEFT JOIN downloadstarry_sync_shares s ON s.sourceId = v.sourceId AND s.videoId = v.videoId
      WHERE v.sourceId = ?`).bind(id),
    db.prepare('SELECT videoId, ofSource, ofVideo FROM downloadstarry_sync_repeats WHERE sourceId = ? AND exact = 1').bind(id),
    db.prepare('SELECT COUNT(*) AS lists FROM downloadstarry_sync_lists WHERE sourceId = ?').bind(id),
    db.prepare('SELECT videoId, mode, at FROM downloadstarry_sync_picks WHERE sourceId = ?').bind(id),
  ]), db.prepare('SELECT sourceId, videoId FROM downloadstarry_sync_spares WHERE sourceId IN (SELECT value FROM json_each(?)) ORDER BY sourceId, videoId').bind(owned)]);
  const everything = sources.flatMap(({id}, index) => answers[index * parts].results.map(row => {
    const [, width = 0, height = 0] = /^(\d+)×(\d+)/.exec(row.quality || '') || []; // 存的時候 Google 還沒量好的，用整理好的畫質
    return {...row, source: id, lists: JSON.parse(row.lists), width: row.width || Number(width), height: row.height || Number(height)};
  }));
  // 同一個檔案沒有再存的那一支（skipped）另外列，不算在影片數裡。
  const videos = everything.filter(({status}) => status !== 'skipped'), known = new Map(everything.map(video => [keyOf(video), video]));
  const files = sources.flatMap(({id}, index) => answers[index * parts + 1].results.map(({videoId, ofSource, ofVideo}) => ({kind: 'file', match: 1, gap: 0, videos: [known.get(`${ofSource}/${ofVideo}`), known.get(`${id}/${videoId}`)].filter(Boolean)}))).filter(group => group.videos.length > 1);
  const picks = new Map(sources.flatMap(({id}, index) => answers[index * parts + 3].results.map(({videoId, mode, at}) => [`${id}/${videoId}`, {mode, at}])));
  // 上傳時標題會換成資料檔裡的（named），比對也用它，傳過以後才不會變得不像。
  const found = findRepeats(videos.map(video => ({...video, title: video.named || video.title}))).map(({members, ...rest}) => ({...rest, videos: members.map(index => videos[index])})), writes = [];

  if (change) {
    const group = found.find(one => one.videos.some(video => keyOf(video) === keyOf(change)));
    if (!group) throw new HttpError(404, '這支影片現在沒有和別的影片重複，請重新比對');
    for (const video of group.videos) if (picks.delete(keyOf(video))) writes.push(db.prepare('DELETE FROM downloadstarry_sync_picks WHERE sourceId = ? AND videoId = ?').bind(video.source, video.id));
    if (change.keep !== 'auto') {
      picks.set(keyOf(change), {mode: change.keep, at: Date.now()});
      writes.push(db.prepare('INSERT INTO downloadstarry_sync_picks (sourceId, videoId, mode, at) VALUES (?, ?, ?, ?)').bind(change.source, change.id, change.keep, Date.now()));
    }
  }
  const groups = [...found.map(group => ({...group, ...chooseOne(group, picks)})), ...files.map(group => ({...group, choice: 'file', keep: group.videos.slice(0, 1)}))];
  const spares = [...new Set(groups.filter(({kind}) => kind !== 'file').flatMap(({videos: some, keep}) => some.filter(video => !keep.includes(video))))];
  const names = spares.map(keyOf).sort(), before = answers.at(-1).results.map(({sourceId, videoId}) => `${sourceId}/${videoId}`).sort();
  // 沒有改變就不寫。
  if (names.join() !== before.join()) writes.push(
    db.prepare('DELETE FROM downloadstarry_sync_spares WHERE sourceId IN (SELECT value FROM json_each(?))').bind(owned),
    db.prepare("INSERT INTO downloadstarry_sync_spares (sourceId, videoId) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)").bind(JSON.stringify(spares.map(({source, id}) => [source, id]))));
  await db.batch([...writes, db.prepare("INSERT INTO downloadstarry_preferences (userId, name, value) VALUES (?, 'spares', ?) ON CONFLICT(userId, name) DO UPDATE SET value = excluded.value").bind(userId, String(Date.now()))]);
  return {sources, videos, groups, spares, lists: sources.map((_, index) => answers[index * parts + 2].results[0].lists)};
}

/** 太久沒有比對的才重新比對。within 是多久以內比對過就算新的。 */
export async function keepSettled(env, {userId = null, within = 6 * 3600000} = {}) {
  const {results} = await withDb(env, db => db.prepare(`SELECT s.userId, MAX(CAST(p.value AS INTEGER)) AS at FROM downloadstarry_sync_sources s LEFT JOIN downloadstarry_preferences p ON p.userId = s.userId AND p.name = 'spares'
    WHERE ?1 IS NULL OR s.userId = ?1 GROUP BY s.userId`).bind(userId).all());
  for (const {userId: owner, at} of results) if (!(at > Date.now() - within)) await settle(env, owner);
}

async function show(env, member, change) {
  const {sources, videos, groups, spares, lists} = await settle(env, member.id, change);
  const elsewhere = new Set(groups.filter(({kind}) => kind === 'both').flatMap(group => group.videos)), names = new Map(sources.map(({id, name}) => [id, name]));
  const accounts = sources.map(({id, name, settings}, index) => {
    const mine = videos.filter(({source}) => source === id), saved = mine.filter(({fileId}) => fileId), days = mine.map(({publishedAt}) => publishedAt).filter(Boolean), sent = {};
    for (const {done} of mine) for (const {platform} of linksOf(done)) if (platform !== 'gdrive') sent[platform] = (sent[platform] || 0) + 1;
    return {
      id, name, hidden: Boolean(settingsOf(settings).hidden), videos: mine.length, saved: saved.length, bytes: sum(saved, ({size}) => size), seconds: sum(mine, ({duration}) => duration),
      first: days.length ? days.reduce((least, day) => Math.min(least, day)) : 0, last: days.reduce((most, day) => Math.max(most, day), 0), lists: lists[index], unsorted: mine.filter(video => !video.lists.length).length,
      platforms: sent, shared: mine.filter(video => elsewhere.has(video)).length,
    };
  });
  const about = ({source, id, title, publishedAt, duration, done, fileId, size, width, height, coverId, share, lists: inside}, send) => {
    const {gdrive = '', ...platforms} = Object.fromEntries(linksOf(done).map(({platform, url}) => [platform, url]));
    return {source, account: names.get(source), id, title, publishedAt, duration, size: fileId ? size : 0, width: fileId ? width : 0, height: fileId ? height : 0, lists: inside, send, cover: Boolean(coverId), url: gdrive, share: share ?? null, platforms};
  };
  const newest = group => Math.max(...group.videos.map(({publishedAt}) => publishedAt));
  return json({
    accounts, spare: {videos: spares.length, bytes: sum(spares, ({fileId, size}) => fileId ? size : 0)},
    groups: [...groups].sort((a, b) => newest(b) - newest(a)).map(({kind, match, gap, choice, keep, videos: some}) => ({kind, match: Math.round(match * 100) / 100, gap, choice, videos: some.map(video => about(video, keep.includes(video)))})),
  });
}

export const readOverview = (env, member) => show(env, member);
/** 擁有者改要傳哪一支：only 只傳這支、all 這一組都傳、auto 恢復自動。 */
export async function changeOverview(request, env, member) {
  const {source, id, keep} = await readJson(request);
  if (typeof source !== 'string' || typeof id !== 'string' || !['only', 'all', 'auto'].includes(keep)) throw new HttpError(400, 'keep 只能是 only、all、auto，並附上影片的 source 與 id');
  return show(env, member, {source, id, keep});
}
