/**
 * 「總覽與重複影片」：所有視頻號帳號並排比較，並找出重複的影片。只讀資料庫，不查 TikHub，擁有者打開時才算一次。
 *
 * 讀清單時的比對（repeats.js）只認得同一個檔案，或說明與長度一字不差的。實際上兩個帳號常常各剪一版：多兩三秒片頭，標題也改寫。
 * 2026-12-25 用正式資料（7,200 支）核對過的規則：不同帳號、30 天內發布、長度差 3 秒內，標題加說明有六成以上相同，幾乎都是同一支。
 * 同一個帳號的系列影片（例如每天一支的「定製營養餐」）說明也很像，所以同帳號要標題或開頭完全相同才算。
 */
import {simplify} from './simplified.js';
import {withDb} from './db.js';
import {json} from './http.js';
import {linksOf} from './videos.js';
import {MEMBERS, plain, settingsOf} from './sync.js';

const DAY = 86400, NEAR = 30 * DAY; // 兩個帳號多半在幾天內各發一次
const CLOSE = 3, LOOSE = 8; // 長度最多差幾秒；差到 8 秒時，文字要更像才算
const LIKE = 0.6, ALMOST = 0.8;
const NAMELESS = plain(simplify('微信視頻號影片')); // 微信沒有給標題時用的名稱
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
  const about = videos.map(({title, caption}) => { const name = clean(title), key = name === NAMELESS ? '' : name; return {key, words: `${key}${clean(caption)}`.slice(0, 220)}; });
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

export async function readOverview(env, member) {
  const {results: sources} = await withDb(env, db => db.prepare('SELECT id, name, settings FROM downloadstarry_sync_sources WHERE userId = ? ORDER BY createdAt').bind(member.id).all());
  if (!sources.length) return json({accounts: [], groups: [], spare: {videos: 0, bytes: 0}});
  const db = env.STARRY_ID_DB, answers = await db.batch(sources.flatMap(({id}) => [
    db.prepare(`SELECT v.videoId AS id, v.title, v.publishedAt, v.duration, v.status, v.done, f.fileId, f.size, f.coverId, substr(json_extract(f.draft, '$.caption'), 1, 300) AS caption, s.url AS share,
        EXISTS (SELECT 1 FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId) AS sorted
      FROM downloadstarry_sync_videos v LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId LEFT JOIN downloadstarry_sync_shares s ON s.sourceId = v.sourceId AND s.videoId = v.videoId
      WHERE v.sourceId = ?`).bind(id),
    db.prepare('SELECT videoId, ofSource, ofVideo FROM downloadstarry_sync_repeats WHERE sourceId = ? AND exact = 1').bind(id),
    db.prepare('SELECT COUNT(*) AS lists FROM downloadstarry_sync_lists WHERE sourceId = ?').bind(id),
  ]));
  const rows = sources.map((_, index) => answers[index * 3].results), everything = sources.flatMap(({id}, index) => rows[index].map(row => ({...row, source: id})));
  // 同一個檔案沒有再存的那一支（skipped）另外列，不算在影片數裡。
  const videos = everything.filter(({status}) => status !== 'skipped'), groups = findRepeats(videos).map(({members, ...rest}) => ({...rest, videos: members.map(index => videos[index])}));
  const known = new Map(everything.map(video => [`${video.source}/${video.id}`, video]));
  const files = sources.flatMap(({id}, index) => answers[index * 3 + 1].results.map(({videoId, ofSource, ofVideo}) => ({kind: 'file', match: 1, gap: 0, videos: [known.get(`${ofSource}/${ofVideo}`), known.get(`${id}/${videoId}`)].filter(Boolean)}))).filter(group => group.videos.length > 1);
  const elsewhere = new Set(groups.filter(({kind}) => kind === 'both').flatMap(group => group.videos)), names = new Map(sources.map(({id, name}) => [id, name]));
  const kept = groups.filter(({kind}) => kind !== 'title').flatMap(group => [...group.videos].sort((a, b) => (b.size || 0) - (a.size || 0)).slice(1)); // 每組留最大的一份
  const accounts = sources.map(({id, name, settings}, index) => {
    const mine = videos.filter(({source}) => source === id), saved = mine.filter(({fileId}) => fileId), days = mine.map(({publishedAt}) => publishedAt).filter(Boolean);
    const sent = {};
    for (const {done} of mine) for (const {platform} of linksOf(done)) if (platform !== 'gdrive') sent[platform] = (sent[platform] || 0) + 1;
    return {
      id, name, hidden: Boolean(settingsOf(settings).hidden), videos: mine.length, saved: saved.length, bytes: sum(saved, ({size}) => size), seconds: sum(mine, ({duration}) => duration),
      first: days.reduce((least, day) => Math.min(least, day), Infinity) || 0, last: days.reduce((most, day) => Math.max(most, day), 0), lists: answers[index * 3 + 2].results[0].lists, unsorted: mine.filter(({sorted}) => !sorted).length,
      platforms: sent, shared: mine.filter(video => elsewhere.has(video)).length,
    };
  }).map(account => ({...account, first: Number.isFinite(account.first) ? account.first : 0}));
  const show = ({source, id, title, publishedAt, duration, done, fileId, size, coverId, share}) => {
    const {gdrive = '', ...platforms} = Object.fromEntries(linksOf(done).map(({platform, url}) => [platform, url]));
    return {source, account: names.get(source), id, title, publishedAt, duration, size: fileId ? size : 0, cover: Boolean(coverId), url: gdrive, share: share ?? null, platforms};
  };
  const newest = group => Math.max(...group.videos.map(({publishedAt}) => publishedAt));
  return json({
    accounts, spare: {videos: kept.length, bytes: sum(kept, ({fileId, size}) => fileId ? size : 0)},
    groups: [...groups, ...files].sort((a, b) => newest(b) - newest(a)).map(({kind, match, gap, videos: some}) => ({kind, match: Math.round(match * 100) / 100, gap, videos: some.map(show)})),
  });
}
