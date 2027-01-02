/**
 * 把一個視頻號帳號的影片同步到擁有者的平台，分兩個階段，各有自己的開關：
 *   第一階段（backup，預設打開）：全部影片存進 Google 雲端硬碟，不篩選；也負責檢查有沒有新影片。
 *   第二階段（publish，預設關閉）：把雲端硬碟裡的影片傳到 YouTube 等平台。要傳哪些、先傳哪些都由條件決定，每支影片在每個平台的結果記在 done。
 *
 * 由排程（wrangler.jsonc 的 crons）每 5 分鐘呼叫 tick 一次：讀清單（合集 → 每個合集裡的影片 → 帳號的所有影片），同時把已經讀到的做第一階段；
 * 整份讀完以後先做第二階段，剩下的時間做第一階段。
 * 每讀一頁、每做完一支就存進度。兩個階段出問題時各自停下來，不影響另一個。
 *
 * TikHub 依查詢次數收費，只有擁有者看過金額並同意才查詢：加入帳號時讀完整份清單，之後是按下檢查，或開啟自動檢查（checkHours）。
 * 影片只從兩個地方取得：雲端硬碟，或讀清單時附上的下載網址。都沒有時也不能再付費查詢。
 * 影片可能已經傳上去卻沒收到回應時，不自動重傳：YouTube 會先查頻道，其他平台交給使用者確認。
 */
import {cleanExtras, cleanFields, cleanFixed, FACTORY, fill, fixedOf, needsShelf, NOTHING, shelfTags, shelved, UNFIXED} from '../web/js/fields.js';
import {NEARLY, enrich, foreign, readable, readRecord, recordOf} from './record.js';
import {forgetBackup, KEPT, measureSaved, missBackup, openBackup, openDetails, saveBackup, TRIES, renamed} from './backup.js';
import {callContainer} from './container.js';
import {withDb} from './db.js';
import {nextPaste} from './copies.js';
import {fileInDrive, HOME, openHome, pairCovers, readRecordFile, replaceVideo, saveRecord, takeOutOfDrive} from './drive.js';
import {erase, unerased} from './erase.js';
import {rename} from './rename.js';
import {endOnce, picked, sending} from './once.js';
import {addToPlaylist, publishFrom} from './platforms.js';
import {applyPrivacy} from './privacy.js';
import {notify} from './push.js';
import {keepSettled} from './overview.js';
import {compare, compareAll, shareLists} from './repeats.js';
import {heldBack, savedFor} from './quota.js';
import {rewrite} from './rewrite.js';
import {forms} from './simplified.js';
import {openDirect} from './direct.js';
import {openVideo, readCover, SourceError} from './stream.js';
import * as tikhub from './tikhub.js';
import {payer, reconcile} from './usage.js';
import {channelLabel, publishedIn, sendToYouTube} from './youtube.js';

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const ORIGIN = 'https://download.starry.phd'; // 只用來組成內部請求，不會真的連出去
/** 第二階段可以選的平台。雲端硬碟是第一階段，不在裡面。 */
/** 一次檢查最多付費查詢幾次。確認視窗的最高金額（web/js/pay.js 的 CHECK_LIMIT）照這個算，兩邊要一起改。 */
export const CHECK_LIMIT = 5;
export const ALL = ['youtube', 'gjw', 'odysee'];
const LABELS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee', gdrive: 'Google 雲端硬碟'};
const REFILE = ['youtube', 'gjw']; // 沒放進播放清單時可以再試的平台；Odysee 是規定不收
const ROOM = 300 * 1024 * 1024; // 雲端硬碟剩不到這麼多就先不傳，免得每支影片都白白下載一次
const LANES = 4; // 同時備份幾支
/**
 * 第一次讀清單：先讀 AHEAD 支，之後雲端硬碟存到讀到的影片的百分之 SAVED，才接著往下讀。
 * 每一頁都要付費，下載網址卻會過期，所以看儲存的進度，不是看時間。存不了的不會一直等，算處理過了。
 */
export const AHEAD = 600;
export const SAVED = 70;
const SIDE = 2; // 其他帳號還在存影片時，資料檔一次只寫幾個，連線留給影片
const RECORDS = 200; // 一次讀幾支的資料來寫資料檔，一支大約 12 KB
const STYLE = 1; // 雲端硬碟的說明與 .json 的寫法，改了就加一，全部會重寫
const SHELF = 100; // 一輪最多把幾個已經存好的檔案搬進合集的資料夾，免得耽誤還沒存的影片
export const LOOSE = '-'; // 沒有合集的影片放好以後，記在 done.gdrive.lists 的代號
export const UNSORTED = '未分類'; // 它們的資料夾，裡面再照發布月份分
export const monthOf = publishedAt => publishedAt ? new Date((publishedAt + 8 * 3600) * 1000).toISOString().slice(0, 7) : '日期不明';
const GONE = '下載網址已經過期，雲端硬碟也沒有備份（不會再付費重新查詢）';
export const DEFAULTS = {
  backup: true, driveFolder: '', checkHours: 0, // 第一階段。每次檢查新影片都要付費，0 是不自動檢查
  publish: false, targets: ALL, youtubeChannel: '', odyseeChannel: '', privacy: 'unlisted', perDay: 30, order: 'new',
  skipSeconds: 40, maxSeconds: 0, without: '', withoutTags: '', batches: [], rest: false, prefix: '', // maxSeconds 0 是不限；prefix 由 prefixOf 決定，不能自訂
  fields: FACTORY, extras: NOTHING, fixed: UNFIXED, // 每個平台要放哪些欄位、所有平台固定加上什麼，以及固定欄位，見 web/js/fields.js
  once: null, // 單次同步，見 once.js
  hidden: false, // 隱藏的帳號什麼都不做，紀錄全部留著
};
/** 資料庫裡的設定，補上預設值、去掉舊版的項目。舊版把雲端硬碟也算在平台裡。 */
export function settingsOf(saved) {
  const known = JSON.parse(saved);
  const settings = Object.fromEntries(Object.entries(DEFAULTS).map(([name, value]) => [name, known[name] ?? value]));
  return {...settings, fields: cleanFields(settings.fields, FACTORY), extras: cleanExtras(settings.extras, NOTHING), fixed: cleanFixed(settings.fixed), targets: settings.targets.filter(name => ALL.includes(name))};
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
/** 可以直接顯示給使用者的失敗原因。gone 是網址過期，restarting 是影音服務剛好重新啟動，和影片無關。 */
const failure = (message, kind = {}) => Object.assign(new Error(message), {expected: true, ...kind});
/** 比對名稱時忽略空白、符號與大小寫：「微信安利君 紐崔萊」和「微信安利君｜紐崔萊」是同一份。 */
export const plain = title => String(title ?? '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase();
/** 播放清單的前綴詞一定是「帳號名稱-」，沒有另外的設定（擁有者 2026-12-24 指定）。 */
export const prefixOf = name => `${name}-`;
/** 一個平台的欄位對應濃縮成幾個字，記在上傳好的影片上：和現在的不同，就知道是用舊的設定傳的。 */
export function formOf({fields, extras, privacy}, name) {
  let hash = 0x811c9dc5;
  for (const character of JSON.stringify([fields[name], extras.ending, extras.tags, extras.shelf, ...(needsShelf(name, privacy) ? ['shelf'] : [])])) hash = Math.imul(hash ^ character.codePointAt(0), 0x01000193) >>> 0;
  return hash.toString(36);
}
/** 影片的分類變成標籤要用的名稱，見 web/js/fields.js 的 shelfTags。name 是分類名稱。 */
export const topicOf = ({prefix}, name) => name ? {account: prefix.replace(/-$/, ''), list: name} : undefined;
/** 分類變成的標籤，記在上傳好的影片上：改了分類或名稱，就知道平台上的是舊的。 */
export const markOf = (settings, name) => shelfTags(settings.extras, topicOf(settings, name)).join();
/** 影片在雲端硬碟裡固定存放的資料夾。沒有取名就和帳號同名。 */
export const homeOf = settings => settings.driveFolder || settings.prefix.replace(/-$/, '') || HOME;
/** 開頭用符號結尾時（例如「微信安利君-」）直接接上名稱，不加空格。 */
export const listTitle = ({prefix}, list) => (list.title || `${prefix}${/[\p{L}\p{N}]$/u.test(prefix) ? ' ' : ''}${list.name}`).trim().slice(0, 150);

/** YouTube 的額度在美國太平洋時間午夜重新計算。 */
export function nextQuotaReset(now = Date.now()) {
  const [hour, minute, second] = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'})
    .format(now).split(':').map(Number);
  return now + DAY - (hour * 3600 + minute * 60 + second) * 1000 + 5 * MINUTE;
}

/** 下次自動檢查新影片的時間。沒有開自動檢查時不會用到。 */
export const nextCheck = ({checkHours}, checkedAt) => checkedAt + (checkHours || 1) * HOUR;

const quoted = value => `'${String(value).replaceAll("'", "''")}'`;
/** 有一個成立就算。寫成兩兩一組，條件很多時才不會超過 D1 的層數上限。 */
const any = found => found.length < 2 ? found[0] || '0' : `(${any(found.slice(0, found.length >> 1))} OR ${any(found.slice(found.length >> 1))})`;
const each = words => (words || '').toLowerCase().split(' ').filter(Boolean);
/** 標題有這個字的條件。標題可能是繁體或簡體，兩種都找。 */
const titled = words => each(words).map(word => any(forms(word).map(form => `instr(lower(v.title), ${quoted(form)})`)));
/** 標籤的條件：「中國」是任何一個標籤裡有這兩個字，「#中國」是剛好就是這個標籤。v.tags 是 JSON，前後都有引號。 */
const tagged = words => any(each(words).filter(word => word !== '#').map(word => any(forms(word.replace(/^#/, '')).map(form => {
  const text = JSON.stringify(form);
  return `instr(lower(v.tags), ${quoted(word.startsWith('#') ? text : text.slice(1, -1))})`;
}))));
/** 太短、太長（剛好等於設定值也算）、標題或標籤有不要的字。不知道長度的先留著，下載前量到了再決定。 */
export const short = ({skipSeconds}) => `(v.duration > 0 AND v.duration <= ${Number(skipSeconds) || 0})`;
export const long = ({maxSeconds}) => Number(maxSeconds) ? `(v.duration >= ${Number(maxSeconds)})` : '0';
export const unwanted = ({without}) => `(${any(titled(without))})`;
export const mistagged = ({withoutTags}) => `(${tagged(withoutTags)})`;
/** 重複的影片裡不傳的那一支（worker/overview.js）。先把名單整份讀一次再比，名單只有幾百支；一支一支去查，每個查詢都會多讀幾千列。 */
export const spare = "(v.sourceId || '/' || v.videoId IN (SELECT sourceId || '/' || videoId FROM downloadstarry_sync_spares))";
const fits = settings => `NOT ${spare} AND NOT ${short(settings)} AND NOT ${long(settings)} AND NOT ${unwanted(settings)} AND NOT ${mistagged(settings)}`;
/**
 * 一支影片屬於哪些合集。一定要指定索引與順序：資料庫自己選時，會為每一支影片把整個帳號的合集資料讀一遍，
 * 1,891 支影片查一次就讀 170 萬列，而 D1 是照讀到的列數收費的。
 */
export const MEMBERS = 'downloadstarry_sync_members m INDEXED BY downloadstarry_sync_members_video';
/** 還沒有任何分類。每支影片只能屬於一個播放清單（擁有者 2026-12-25 指定），所以寫進 downloadstarry_sync_members 之前一律要加這個條件：先放進去的留著。 */
export const unfiled = (source, video) => `NOT EXISTS (SELECT 1 FROM downloadstarry_sync_members o INDEXED BY downloadstarry_sync_members_video WHERE o.sourceId = ${source} AND o.videoId = ${video})`;
/** 存好的影片寫資料檔、上傳時要用的全部資料。aboutOf 把一列整理成 record.js 要的樣子。 */
export const ABOUT = `
  SELECT v.videoId, v.publishedAt, v.duration, v.best, f.fileId, f.coverId, f.dataId, f.draft, f.size, f.width, f.height, s.url AS share, r.data AS raw, (SELECT n.title FROM downloadstarry_sync_names n WHERE n.sourceId = f.sourceId AND n.videoId = f.videoId AND n.filed = 0) AS name,
    (SELECT json_group_array(l.name) FROM ${MEMBERS} CROSS JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId WHERE m.sourceId = f.sourceId AND m.videoId = f.videoId) AS lists
  FROM downloadstarry_sync_files f JOIN downloadstarry_sync_videos v ON v.sourceId = f.sourceId AND v.videoId = f.videoId
    LEFT JOIN downloadstarry_sync_shares s ON s.sourceId = f.sourceId AND s.videoId = f.videoId LEFT JOIN downloadstarry_sync_raw r ON r.sourceId = f.sourceId AND r.videoId = f.videoId`;
export const aboutOf = row => ({...row, id: row.videoId, raw: JSON.parse(row.raw || 'null'), lists: JSON.parse(row.lists), published: row.publishedAt});
/** 還沒有分類的影片。沒有明確的分類一律不同步到影音平台，也沒有設定可以略過（擁有者 2026-12-24 指定）。 */
export const unsorted = `NOT EXISTS (SELECT 1 FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId)`;
/** 要同步的影片：長度與標題符合，而且至少屬於一個有勾選的合集（on 是試算時改勾的合集）。 */
export const included = settings => `${fits(settings)} AND EXISTS (
    SELECT 1 FROM ${MEMBERS} CROSS JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId
    WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId AND ${settings.on ? `l.listId IN (${settings.on.map(quoted).join()})` : 'l.enabled = 1'})`;

/** 台灣時間那一天開始的秒數。 */
const dayStart = date => Date.parse(`${date}T00:00:00+08:00`) / 1000;
/** 一批影片的條件，空的不限。內容由 cleanSettings 檢查過。 */
const matches = ({list, seconds, most, from, to, words, tags}) => [
  seconds && `v.duration >= ${Number(seconds)}`,
  most && `(v.duration > 0 AND v.duration < ${Number(most)})`,
  from && `v.publishedAt >= ${dayStart(from)}`,
  to && `v.publishedAt < ${dayStart(to) + 86400}`,
  list && `EXISTS (SELECT 1 FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId AND m.listId = ${quoted(list)})`,
  ...titled(words),
  tags && tagged(tags),
].filter(Boolean).join(' AND ') || '1';
/** 影片排在第幾批（從 0 開始）：符合好幾批時算最前面的，都不符合的排最後。 */
export const batchOf = ({batches}) => `CASE ${batches.map((batch, index) => `WHEN ${matches(batch)} THEN ${index}`).join(' ')} ELSE ${batches.length} END`;
export const queue = settings => `${settings.batches.length ? `${batchOf(settings)}, ` : ''}v.publishedAt ${settings.order === 'old' ? 'ASC' : 'DESC'}, v.videoId`;
/** 第二階段要傳的影片。沒有分批就是全部；有分批時，都不符合的要不要傳看 rest。 */
const batched = settings => settings.batches.length && !settings.rest ? ` AND ${batchOf(settings)} < ${settings.batches.length}` : '';
export const chosen = settings => `(${included(settings)}${batched(settings)})`;
/** 和 chosen 相同，但不管合集有沒有勾選，用來算每個合集勾選後會傳幾支。 */
export const eligible = settings => `(${fits(settings)}${batched(settings)})`;

/** 已經傳完：連接中的平台（connected）全部都有了。只差放進播放清單的也算，不會再上傳一次。 */
export const sent = connected => `(v.status = 'done'${connected.length ? ` OR v.status = 'waiting' AND ${connected.map(name => `COALESCE(json_extract(v.done, '$.${name}.id'), json_extract(v.done, '$.${name}.before')) IS NOT NULL`).join(' AND ')}` : ''})`;

/** 存到的檔案和作者上傳的原檔一樣大（差不到 0.1%）：就是原檔，不可能有更高的（2026-12-25 核對的 42 支都是）。用影片編號的索引，條件寫在最後，只有需要的那幾支才查。 */
const whole = `EXISTS (SELECT 1 FROM downloadstarry_sync_raw r WHERE r.sourceId = v.sourceId AND r.videoId = v.videoId
  AND json_extract(r.data, '$.objectDesc.media[0].fileSize') > 0 AND f.size >= json_extract(r.data, '$.objectDesc.media[0].fileSize') * 0.999)`;

/** 存到的檔案比微信列出的最高畫質小：拿到的是較低的版本。同一個版本的大小幾乎完全相同，留一點誤差。微信偶爾把轉檔的大小寫得比原檔還大，存到原檔的不算。 */
const smaller = `f.fileId != '' AND f.size > 0 AND f.size < v.best * ${NEARLY}`;
export const lower = `(${smaller} AND f.tries != ${KEPT} AND NOT ${whole})`;
/** 較低的畫質，擁有者選擇留著、不再提醒。 */
export const kept = `(${smaller} AND f.tries = ${KEPT} AND NOT ${whole})`;

/** 無法核對是不是最高畫質：微信沒有列出各種畫質（多半是 2021 年以前的影片），存到的也不是作者上傳的原檔。 */
export const unsure = `(f.fileId != '' AND v.best = 0 AND NOT ${whole})`;

/** 第一階段還沒存、或存到的不是最高畫質，而且下載網址還在的影片，不篩選；試太多次的不算。 */
export const unsaved = `FROM downloadstarry_sync_videos v
    JOIN downloadstarry_sync_links l ON l.sourceId = v.sourceId AND l.videoId = v.videoId AND l.link != ''
    LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
  WHERE v.sourceId = ? AND v.status NOT IN ('skipped', 'working') AND (COALESCE(f.fileId, '') = '' OR ${lower}) AND COALESCE(f.tries, 0) < ${TRIES}`;

/**
 * 同一時間只有一個執行在處理這個帳號。處理期間每分鐘續一次；整輪被 Cloudflare 中止時不會再續，三分鐘內就換下一輪接手
 * （2026-12-24 用固定的 15 分鐘，被中止以後乾等了 13 分鐘）。
 */
const LEASE = 3 * MINUTE;
async function hold(env, id, work) {
  const lease = env.LEASE_MS || LEASE, now = Date.now(), db = env.STARRY_ID_DB;
  let until = now + lease;
  const {results: [row]} = await withDb(env, () => db.prepare('UPDATE downloadstarry_sync_sources SET leaseUntil = ? WHERE id = ? AND leaseUntil < ? RETURNING *').bind(until, id, now).all());
  if (!row) return false;
  const beat = setInterval(async () => {
    const next = Date.now() + lease;
    // 已經做完（改成 0）就不可以再鎖回去。
    try { if ((await db.prepare('UPDATE downloadstarry_sync_sources SET leaseUntil = ? WHERE id = ? AND leaseUntil = ?').bind(next, id, until).run()).meta.changes) until = next; } catch (error) { console.error('lease not extended', error.message); }
  }, lease / 3);
  try { await work(row); } finally { clearInterval(beat); }
  return true;
}

/** budget 是開始處理下一步的期限；正在上傳的那一支會做完。upload 為 false 時只讀清單。 */
export async function tick(env, ctx, {budget = 8 * MINUTE, only = '', upload = true} = {}) {
  const deadline = Date.now() + budget;
  const [,, {results}] = await withDb(env, db => db.batch([
    db.prepare("UPDATE downloadstarry_sync_links SET link = '' WHERE link != '' AND linkAt < ?").bind(Date.now() - tikhub.KEEP_LINKS),
    db.prepare('DELETE FROM downloadstarry_original_links WHERE savedAt < ?').bind(Date.now() - tikhub.KEEP_LINKS),
    // 影片都存好、第二階段沒開的帳號只要看一眼，放最前面，資料檔就能在旁邊慢慢寫。其餘的，還在讀清單的先做：它們的下載網址會過期。
    db.prepare("SELECT s.id, c.sourceId IS NOT NULL AS changing FROM downloadstarry_sync_sources s LEFT JOIN downloadstarry_sync_changes c ON c.sourceId = s.id AND c.doneAt = 0 WHERE json_extract(s.settings, '$.hidden') IS NOT 1 ORDER BY COALESCE(json_extract(s.state, '$.phase'), '') = '' AND json_extract(s.settings, '$.publish') IS NOT 1 AND (json_extract(s.settings, '$.once.at') IS NULL OR json_extract(s.settings, '$.once.over') IS NOT NULL) DESC, COALESCE(json_extract(s.state, '$.phase'), '') = '', s.createdAt"),
  ]));
  if (upload) await measureSaved(env).catch(error => console.error('saved videos not measured', error.message));
  if (upload) await keepSettled(env).catch(error => console.error('repeats not settled', error.message));
  if (upload) await savePastes(env, ctx, deadline).catch(error => console.error('pasted videos not saved', error));
  // 帳號平分時間，後加入的才不會等到下載網址過期；有人提早做完，剩下的時間再分給還沒做完的。
  let round = results.filter(({id}) => !only || id === only), saving = true;
  const describing = []; // 該存的影片都存完的帳號，馬上在旁邊補資料檔，不必等其他帳號
  const describe = id => hold(env, id, row => new Run(env, ctx, row, deadline).describe(() => saving ? SIDE : LANES)).catch(error => console.error('data files not written', error.message));
  do {
    const again = [];
    let idle = true;
    for (const [index, {id, changing}] of round.entries()) {
      const now = Date.now(), share = now + (deadline - now) / (round.length - index);
      let settled = false;
      const mine = await hold(env, id, async row => {
        if (changing) await applyPrivacy(env, ctx, row, share, nextQuotaReset).catch(error => console.error('privacy change failed', error));
        const run = new Run(env, ctx, row, share);
        await run.start(upload);
        // 影音服務剛好重新啟動時只停一分鐘：等一下就回來接著存，不要整輪空著。
        const rest = run.state.stuck?.backup?.until, resting = rest > now && rest < deadline - MINUTE / 2;
        if (run.late || resting || run.unwritten || run.unerased) again.push({id, changing}); else settled = true;
        if (!(resting && rest > Date.now())) idle = false;
      });
      if (!mine && !only) again.push({id, changing}); // 上一次排程還在做這個帳號：等它做完馬上接手，中間不會空著
      if (settled && upload) describing.push(describe(id));
    }
    round = again;
    if (idle && round.length) await pause(env.POLL_MS || 15000);
  } while (round.length && deadline - Date.now() > MINUTE / 2);
  saving = false;
  await Promise.all(describing);
}

/**
 * 擁有者正在等的「更新影片資訊」與「永久刪除」：馬上做，做到完或 budget 用完，不等五分鐘一次的排程。只做這兩件：不讀清單（不會付費）、不上傳。
 * 別的執行正在處理這個帳號時，隔兩秒再看一次。
 */
export async function hurry(env, ctx, id, budget = 20000) {
  const deadline = Date.now() + (env.HURRY_MS || budget), wait = env.POLL_MS || 2000;
  while (!await hold(env, id, row => new Run(env, ctx, row, deadline).renew()) && deadline - Date.now() > wait) await pause(wait);
}

/** 選的平台裡，現在真的能上傳的（targets），以及各平台的連接狀況。 */
async function usable(env, {targets, youtubeChannel, odyseeChannel}) {
  const [youtube, others] = await Promise.all([env.YOUTUBE.status({channel: youtubeChannel}), env.PLATFORMS.status()]);
  // 乾淨世界沒有播放清單權限時先不傳：傳上去卻進不了清單，之後還得一支一支手動加。
  // Odysee 一定要先指定頻道：發布會寫進區塊鏈，傳到別的頻道很難收拾。
  return {youtube, others, targets: targets.filter(name => name === 'youtube' ? youtube.connected : others[name]?.connected && others[name].playlists !== false && (name !== 'odysee' || odyseeChannel))};
}

/** 按了「馬上再試」：原本排到之後（例如 YouTube 額度恢復）才處理的影片，現在就輪。失敗過的照原本的間隔重試。 */
export const wakeVideos = (db, id) => db.prepare("UPDATE downloadstarry_sync_videos SET nextAt = 0 WHERE sourceId = ? AND status = 'waiting' AND nextAt > 0 AND tries = 0").bind(id);

/** 已經傳過、但這個平台還沒有的影片，重新排隊。 */
const requeue = (db, id, name) => db.prepare(`UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0
  WHERE sourceId = ? AND (status = 'done' OR status = 'waiting' AND nextAt > 0 AND tries = 0) AND (json_extract(done, '$.${name}') IS NULL OR json_extract(done, '$.${name}.bare'))`).bind(id);

/**
 * 擁有者換了平台，或按了單次同步：馬上認得新的平台，已經傳過的影片才會補傳過去，數量也才正確。
 * 第二階段打開時，排程（connect）自己會做；關著的時候只有這裡會做。
 */
export async function relink(env, {id, settings, state}) {
  const db = env.STARRY_ID_DB, {connected} = JSON.parse(state);
  if (!connected) return; // 還沒有傳過任何影片
  const {targets} = await usable(env, settingsOf(settings));
  await db.batch([
    ...targets.map(name => requeue(db, id, name)),
    db.prepare("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.connected', json(?)) WHERE id = ?").bind(JSON.stringify([...new Set([...connected, ...targets])]), id),
  ]);
}

/** 名稱轉成繁體；影音服務暫時連不上時先用原名。一次最多 500 個。 */
export async function toTraditional(env, texts) {
  if (texts.length > 500) return [...await toTraditional(env, texts.slice(0, 500)), ...await toTraditional(env, texts.slice(500))];
  try {
    const response = await callContainer(new Request(`${ORIGIN}/api/convert`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({texts})}), env);
    const {texts: converted} = await response.json();
    if (response.ok && converted.length === texts.length) return converted;
  } catch (error) { console.error('names not converted', error); }
  return texts;
}

/** 貼連結付費抓過的影片也存進雲端硬碟（資料夾「繁星捕手」）：以後再貼同一支，或要傳到其他平台，都不必再付費。 */
async function savePastes(env, ctx, deadline) {
  for (let paste; Date.now() < deadline && (paste = await nextPaste(env));) {
    const {sourceId, videoId, link, draft} = paste, run = new Run(env, ctx, {id: sourceId, settings: '{}', state: '{"pauses": {}}'}, deadline);
    if (!await run.driveReady()) return;
    try {
      const source = await run.download(await run.look(link)), result = await run.send('gdrive', {...run.request('gdrive', enrich(draft)), key: videoId}, source);
      if (result.type !== 'done') throw failure(result.error, {restarting: Boolean(result.code)}); // 空間、授權或額度的問題，不算這支影片失敗
      await saveBackup(env, sourceId, videoId, {fileId: result.id, cover: source.cover, draft, size: source.video.size});
    } catch (error) {
      if (!error.expected) console.error('pasted video not saved', videoId, error);
      if (!error.restarting) await missBackup(env, sourceId, videoId, error);
    }
  }
}

class Run {
  constructor(env, ctx, row, deadline) {
    // room：讀清單時還可以再讀幾支，見 AHEAD
    Object.assign(this, {env, ctx, row, deadline, room: Infinity, id: row.id, settings: settingsOf(row.settings), state: JSON.parse(row.state)});
    this.savedPauses = Object.keys(this.state.pauses || {}); // 資料庫裡記著的暫停，見 heedResume
  }

  sql(text, ...values) { return this.env.STARRY_ID_DB.prepare(text).bind(...values); }
  /** 整個帳號讀完以後，再讀清單都算是檢查有沒有新影片。 */
  pay(kind) {
    this.paid = true;
    this.state.spent = (this.state.spent || 0) + 1;
    return payer(this.env, this.key, this.state.listed ? 'check' : kind, this.id);
  }
  /** 目前選的 YouTube 頻道已經比對過有哪些影片。matched 是比對過的頻道；true 是主要頻道。 */
  get matched() { return this.state.matched === (this.settings.youtubeChannel || true); }
  /** 同步要用的 YouTube 頻道，沒有指定就是主要頻道。 */
  get channel() { return {channel: this.settings.youtubeChannel}; }
  /** 記下影片傳到哪個頻道：以後換了頻道，還是找得到原本的影片。主要頻道不記。 */
  get where() { return this.settings.youtubeChannel ? this.channel : {}; }
  get late() { return Date.now() >= this.deadline; }
  /** 出問題而停下來的階段：read 讀清單、backup 第一階段、upload 第二階段，互不影響。 */
  stuck(stage) { return this.state.stuck?.[stage]?.until > Date.now(); }
  stop(stage, wait, reason) { (this.state.stuck ||= {})[stage] = {until: Date.now() + wait, reason}; }

  /** 做一個階段。失敗時記下原因，過一陣子自動再試。 */
  async attempt(stage, run) {
    if (this.stuck(stage)) return;
    try { await run(); } catch (error) {
      const known = error instanceof tikhub.TikhubError || error.expected;
      if (!known) console.error('sync failed', stage, error);
      this.stop(stage, error.wait || (known && [401, 402, 403].includes(error.status) ? 6 * HOUR : 20 * MINUTE), known ? error.message : '同步時發生問題，稍後會自動再試');
    }
  }

  /** 第二階段打開了，或正在單次同步。 */
  get publishing() { return this.settings.publish || sending(this.settings); }

  /** 使用者可能在途中改設定、關掉這個階段，或隱藏帳號。 */
  async refresh(stage) {
    const row = await this.sql('SELECT settings FROM downloadstarry_sync_sources WHERE id = ?', this.id).first();
    if (row) this.settings = settingsOf(row.settings);
    return Boolean(row && !(this.resumed && stage === 'publish') && (stage === 'publish' ? this.publishing : this.settings[stage]) && !this.settings.hidden);
  }

  async start(upload) {
    const {publishing, settings: {backup}} = this;
    this.state.pauses = Object.fromEntries(Object.entries(this.state.pauses || {}).filter(([, {until}]) => until > Date.now()));
    if (!this.state.compared) {
      try {
        await compareAll(this.env, this.row.userId, this.id);
        this.state.compared = true;
      } catch (error) { console.error('repeats not compared', error); } // 下一輪再比對
    }
    await this.attempt('erase', () => erase(this)); // 最先做：之後的步驟才不會又存或又傳要刪的影片
    await this.attempt('rename', () => rename(this));
    let reading = Boolean(backup || publishing);
    const lists = reading && this.attempt('read', () => this.readLists()).finally(() => { reading = false; });
    // 清單可能要讀一個多小時，下載網址卻會過期：一邊讀，一邊把已經讀到的存進雲端硬碟，不等整份讀完。
    if (upload && backup && this.state.phase) await this.attempt('backup', () => this.backUp(() => reading));
    await lists;
    // 擁有者按的「更新影片資訊」，和第二階段有沒有打開無關。
    await this.attempt('rewrite', () => rewrite(this));
    // 改了分類的檔案先搬：上傳可能連續好幾個小時，等它做完就太久了。
    if (upload && backup && this.state.indexed && !this.state.phase) await this.refile(() => LANES).catch(error => console.error('files not moved', error.message));
    // 讀清單出問題時（例如 TikHub 餘額不足），已經讀到的影片照樣處理。第二階段要等整份清單，才知道先傳哪些。
    if (upload && this.state.indexed && (!this.state.phase || this.stuck('read'))) {
      await this.attempt('upload', async () => {
        await this.recover();
        if (!publishing) return;
        await this.publishAll();
        await endOnce(this.env, this.id, this.settings);
      });
    }
    if (upload && backup && !this.late) await this.attempt('backup', () => this.backUp());
    await this.finish();
    if (this.paid) await reconcile(this.env, this.key).catch(problem => console.error('usage not reconciled', problem));
  }

  /** 只做擁有者正在等的：永久刪除、改名、更新影片資訊，見 hurry。 */
  async renew() {
    this.state.pauses = Object.fromEntries(Object.entries(this.state.pauses || {}).filter(([, {until}]) => until > Date.now()));
    await this.attempt('erase', () => erase(this, true));
    await this.attempt('rename', () => rename(this));
    await this.attempt('rewrite', () => rewrite(this, true));
    await this.finish();
  }

  async finish() {
    await this.heedResume();
    delete this.state.now;
    return this.sql('UPDATE downloadstarry_sync_sources SET state = ?, leaseUntil = 0 WHERE id = ?', JSON.stringify(this.state), this.id).run();
  }

  /** 補資料檔。lanes() 是現在可以同時寫幾個。 */
  async describe(lanes) {
    if (this.settings.backup) await this.refile(lanes).catch(error => console.error('files not moved', error.message));
    if (this.settings.backup) await this.record('', lanes).catch(error => console.error('data files not written', error.message));
    await this.finish();
  }

  /** 擁有者在途中按了「馬上再試」：存狀態時不能把暫停蓋回去。上傳到這裡先停，下一輪重新連線（例如重讀播放清單）再傳。 */
  async heedResume() {
    const row = await this.sql("SELECT json_extract(state, '$.pauses') AS pauses FROM downloadstarry_sync_sources WHERE id = ?", this.id).first(), now = JSON.parse(row?.pauses || '{}');
    const lifted = this.savedPauses.filter(name => !now[name]);
    for (const name of lifted) delete this.state.pauses[name];
    if (lifted.length) {
      this.resumed = true;
      await wakeVideos(this.env.STARRY_ID_DB, this.id).run(); // 這一輪剛處理的也要
    }
    this.savedPauses = Object.keys(this.state.pauses || {});
  }

  async saveState() { await this.heedResume(); return this.sql('UPDATE downloadstarry_sync_sources SET state = ? WHERE id = ?', JSON.stringify(this.state), this.id).run(); }

  /** 設定頁顯示的「現在在做什麼」。 */
  show(now) {
    this.state.now = now;
    return this.sql("UPDATE downloadstarry_sync_sources SET state = json_set(state, '$.now', json(?)) WHERE id = ?", JSON.stringify(now), this.id).run();
  }

  // ---------- 1. 讀清單 ----------

  /** 讀清單要付費：第一次在加入帳號時同意過，之後要擁有者按下檢查（nextAt 是 0）或開啟自動檢查。 */
  async readLists() {
    const {state, settings, row} = this;
    if (!state.phase) {
      const unfinished = !state.indexed || !state.listed; // 還沒有從頭到尾讀過一次
      if (!unfinished && row.nextAt && !(settings.backup && settings.checkHours && row.nextAt <= Date.now())) return;
      // 之後的檢查先看帳號最新的影片：先讀合集的話，會分不出帳號裡還有哪些是新的。上次查到上限的，從那裡接著讀。
      Object.assign(state, state.rest || {phase: state.indexed ? 'all' : 'collections', buffer: '', pages: 0}, {spent: 0, limit: unfinished ? 0 : CHECK_LIMIT});
    }
    this.key = await this.env.PLATFORMS.tikhubKey();
    if (!this.key) throw new tikhub.TikhubError(401, '還沒有設定 TikHub 金鑰');
    const steps = {collections: this.readCollections, walk: this.readCollectionPage, all: this.readAccountPage};
    if (settings.backup && !state.indexed) {
      const [{results: [{known}]}, {results: [{rest}]}] = await this.env.STARRY_ID_DB.batch([
        this.sql("SELECT COUNT(*) AS known FROM downloadstarry_sync_videos WHERE sourceId = ? AND status != 'skipped'", this.id), this.sql(`SELECT COUNT(*) AS rest ${unsaved}`, this.id)]);
      const first = (this.env.AHEAD || AHEAD) - known;
      this.room = first > 0 ? first : Math.floor((known - rest) * 100 / SAVED) - known + 1; // 剛好存到 SAVED 就再讀一頁
    }
    // 每一頁都要付費，所以兩個階段都關掉時馬上停。
    while (state.phase && this.room > 0 && !this.late && (await this.refresh('backup') || this.publishing)) {
      if (state.limit && state.spent >= state.limit) { // 擁有者同意的金額到這裡為止，其餘的下次檢查再讀
        const {phase, buffer, pages, queue, pass, found} = state;
        Object.assign(state, {rest: {phase, buffer, pages, queue, pass, found}, phase: '', buffer: '', pages: 0, queue: undefined, pass: undefined, found: undefined});
        break;
      }
      await steps[state.phase].call(this);
      if (!state.phase && state.rest) Object.assign(state, {rest: undefined, phase: 'all', buffer: '', pages: 0}); // 接著讀完了，再看有沒有更新的影片
      await this.saveState();
    }
    if (state.phase) return;
    state.indexed = true;
    const now = Date.now();
    await this.sql('UPDATE downloadstarry_sync_sources SET state = ?, checkedAt = ?, nextAt = ? WHERE id = ?', JSON.stringify(state), now, nextCheck(this.settings, now), this.id).run();
  }

  async readCollections() {
    Object.assign(this.state, {listedAt: Date.now(), relist: undefined});
    const found = await tikhub.collections(this.pay('lists'), this.row.username);
    const {results} = await this.sql('SELECT listId, name, seen, cursor FROM downloadstarry_sync_lists WHERE sourceId = ?', this.id).all();
    const known = new Map(results.map(list => [list.listId, list]));
    if (found.length) {
      const names = await toTraditional(this.env, found.map(({topic}) => topic)); // 暫時轉不了的，下次檢查會更新
      await this.env.STARRY_ID_DB.batch(found.map(({id, topic, type, total}, position) => this.sql(`
        INSERT INTO downloadstarry_sync_lists (sourceId, listId, topic, topicType, name, total, position) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(sourceId, listId) DO UPDATE SET topic = excluded.topic, name = excluded.name, total = excluded.total, position = excluded.position
      `, this.id, id, topic, type, names[position], total, position)));
      // 對方改了合集的名稱：資料檔裡的分類與標籤要更新。
      const retitled = found.filter(({id}, position) => known.has(id) && known.get(id).name !== names[position]).map(({id}) => id);
      if (retitled.length) await this.sql('UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE sourceId = ?1 AND videoId IN (SELECT m.videoId FROM json_each(?2) j CROSS JOIN downloadstarry_sync_members m ON m.sourceId = ?1 AND m.listId = j.value)', this.id, JSON.stringify(retitled)).run();
      // 第一次讀清單不算新的；之後對方多開了合集就通知使用者。
      const added = known.size ? names.filter((_name, position) => !known.has(found[position].id)).map(name => listTitle(this.settings, {name})) : [];
      if (added.length) {
        this.state.news = [...this.state.news || [], ...added.map(title => ({title, at: Date.now()}))].slice(-10);
        this.ctx.waitUntil(notify(this.env, 's.userId = ?', this.row.userId, {
          title: `繁星捕手｜「${this.row.name}」有新的播放清單`, body: `${added.join('、')}。影片會自動放進去，不必設定。`.slice(0, 700), url: '/accounts',
        }).catch(error => console.error('new list not announced', error)));
      }
    }
    // 只重讀數量有變的合集；seen 是上次讀完時的數量。
    this.state.queue = found.filter(({id, total}) => total !== (known.get(id)?.seen || 0))
      .map(list => ({...list, buffer: '', tail: known.get(list.id)?.cursor || '', mode: known.get(list.id)?.seen ? 'check' : 'full', pages: 0}));
    this.state.phase = 'walk';
  }

  async readCollectionPage() {
    const item = this.state.queue[0];
    if (!item) {
      Object.assign(this.state, {phase: this.state.indexed ? '' : 'all', buffer: '', pages: 0, queue: undefined, arranged: undefined});
      return;
    }
    let page;
    try { page = await tikhub.collectionPage(this.pay('lists'), this.row, item, item.buffer); } catch (error) {
      item.fails = (item.fails || 0) + 1;
      if (tikhub.isAccountError(error) || item.fails < TRIES) throw error;
      this.state.queue.shift(); // 這個合集一直讀不到，先讀其他的，下次檢查再試
      return;
    }
    const {videos, next} = page, wanted = await unerased(this.env, this.id, videos);
    await this.keepLinks(wanted);
    const added = (await this.addVideos(wanted, item.id)).length;
    const last = item.buffer;
    let more = next && next !== last && ++item.pages < 200 ? next : '';
    if (item.mode === 'check') {
      // 新影片排在最前面：讀到沒有新的為止。排在最後面：從上次讀到的地方接著讀。
      if (added) item.mode = 'head';
      else {
        item.mode = 'full';
        more = item.tail || more;
      }
    }
    if (item.mode === 'head' && added < videos.length) more = '';
    if (more) {
      item.buffer = more;
      return;
    }
    await this.sql('UPDATE downloadstarry_sync_lists SET seen = ?, cursor = CASE WHEN ? THEN ? ELSE cursor END WHERE sourceId = ? AND listId = ?',
      item.total, Number(item.mode === 'full'), last, this.id, item.id).run();
    this.state.queue.shift();
  }

  async readAccountPage() {
    const {state} = this, buffer = state.buffer || '', whole = !state.listed;
    const {videos, next, total} = await tikhub.accountPage(this.pay('videos'), this.row, buffer);
    if (!videos.length && !buffer) throw new tikhub.TikhubError(0, 'TikHub 沒有回傳任何影片，稍後會自動再試', 3 * HOUR);
    if (!buffer) state.pass = {read: 0, total, empty: 0, top: videos.map(({id}) => id), last: []};
    const pass = state.pass ||= {read: 0, total, empty: 0, top: [], last: []};
    // 讀到一半偶爾會拿到空的回應，再試幾次才當作讀完。
    if (!videos.length && whole && !(pass.total && pass.read >= pass.total) && ++pass.empty < TRIES) {
      // 還差很多時，最後一次隔一陣子再試：當作讀完的話，後面的影片就永遠不會存。
      if (pass.empty > 1 && pass.read < pass.total * 0.9) throw new tikhub.TikhubError(0, `清單讀到 ${pass.read}／${pass.total} 支就中斷了，稍後會自動再試`, 20 * MINUTE);
      return;
    }
    const wanted = await unerased(this.env, this.id, videos); // 永久刪除的不要再存回來
    await this.keepLinks(wanted);
    const added = await this.addVideos(wanted);
    if (added.length) this.state.found = true;
    // 每一頁都要付費：整頁都是上一頁或第一頁的影片，表示翻頁在原地打轉。
    const again = buffer && videos.every(({id}) => pass.last.includes(id) || pass.top.includes(id));
    // 置頂的舊影片會排在新影片前面，所以看最後一支：它已經認得，後面就都是舊的。
    if (videos.length && next && next !== buffer && !again && ++state.pages < 1000 && (whole || added.includes(videos.at(-1).id))) {
      Object.assign(pass, {read: pass.read + videos.length, empty: 0, last: videos.map(({id}) => id)});
      state.buffer = next;
      return;
    }
    state.listed = true;
    // 沒有新影片時不重讀合集，省下查詢費；舊影片改放合集的情況很少，每週看一次就好。
    const lists = this.state.found || this.state.relist || !(this.state.listedAt > Date.now() - 7 * DAY);
    Object.assign(state, {phase: !whole && lists ? 'collections' : '', buffer: '', pages: 0, found: undefined, pass: undefined});
  }

  /** 回傳這一頁第一次看到的影片編號（listId 有值時，指第一次出現在這個合集）。 */
  async addVideos(videos, listId = '') {
    if (!videos.length) return [];
    const db = this.env.STARRY_ID_DB, now = Date.now();
    const added = (await withDb(this.env, () => db.batch([...videos.map(video => this.sql(`
      INSERT INTO downloadstarry_sync_videos (sourceId, videoId, nonce, title, tags, best, publishedAt, duration, fresh, status, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sourceId, videoId) DO NOTHING RETURNING videoId
    `, this.id, video.id, video.nonce, video.title, JSON.stringify(video.tags), video.best, video.publishedAt, video.duration, Number(Boolean(this.state.listed)), video.isVideo ? 'waiting' : 'skipped', now)), ...compare(db, this.row.userId, this.id, videos.filter(video => video.isVideo).map(({id, raw, duration}) => (
      {id, duration, md5: raw.objectDesc?.media?.[0]?.md5Sum, text: raw.objectDesc?.description})))]))).slice(0, videos.length);
    this.room -= added.filter(({results}) => results.length).length;
    // 讀到創作者填的標題就換上；已經上傳的保留當時用的標題。
    const named = videos.filter(video => video.name);
    if (named.length) await db.batch(named.map(video => this.sql("UPDATE downloadstarry_sync_videos SET title = ? WHERE sourceId = ? AND videoId = ? AND status = 'waiting' AND title <> ? AND NOT EXISTS (SELECT 1 FROM downloadstarry_sync_names n WHERE n.sourceId = downloadstarry_sync_videos.sourceId AND n.videoId = downloadstarry_sync_videos.videoId)", video.name, this.id, video.id, video.name)));
    if (!listId) return added.flatMap(({results}) => results.map(row => row.videoId));
    const joined = await db.batch(videos.map(video => this.sql(`
      INSERT INTO downloadstarry_sync_members (sourceId, listId, videoId) SELECT ?1, ?2, ?3 WHERE ${unfiled('?1', '?3')} ON CONFLICT DO NOTHING RETURNING videoId
    `, this.id, listId, video.id)));
    const fresh = joined.flatMap(({results}) => results.map(row => row.videoId));
    await shareLists(db, this.id, videos.map(({id}) => id)).run();
    // 已經上傳的影片後來才放進合集：重新排入，只補播放清單。
    if (fresh.length && this.state.indexed) {
      await db.batch(fresh.map(id => this.sql("UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0 WHERE sourceId = ? AND videoId = ? AND status = 'done'", this.id, id)));
    }
    return fresh;
  }

  /** 排程在同一秒發布的影片不只一支：這些時間不能單獨用來認影片，還要比對標題。 */
  async sharedTimes() {
    this.shared ||= new Set((await this.sql('SELECT publishedAt FROM downloadstarry_sync_videos WHERE sourceId = ? GROUP BY publishedAt HAVING COUNT(*) > 1', this.id).all()).results.map(row => row.publishedAt));
    return this.shared;
  }

  // ---------- 2. 第二階段：傳到各平台 ----------

  /** 認出之前手動上傳過的影片，避免重複上傳。換了頻道就重新比對，中途換也一樣。 */
  async matchYouTube() {
    const channel = this.settings.youtubeChannel;
    if (!this.matched && this.state.matching?.channel !== channel) {
      // 在原本的頻道認出來的影片，新頻道不一定有。
      await this.sql(`UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.youtube'), nextAt = 0, status = CASE status WHEN 'done' THEN 'waiting' ELSE status END
        WHERE sourceId = ? AND json_extract(done, '$.youtube.before')`, this.id).run();
      Object.assign(this.state, {matching: {channel, page: '', pages: 0}, titles: {}, matched: undefined});
    }
    while (!this.matched && !this.late) {
      const {matching} = this.state;
      const {items, next} = await this.env.YOUTUBE.listUploads({pageToken: matching.page, channel});
      const found = items.map(item => ({...item, time: publishedIn(item.description)}));
      const shared = await this.sharedTimes();
      const timed = found.filter(({time}) => time && !shared.has(time));
      if (timed.length) {
        await this.env.STARRY_ID_DB.batch(timed.map(({id, time}) => this.sql(`
          UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.youtube', json(?)) WHERE sourceId = ? AND publishedAt = ? AND json_extract(done, '$.youtube') IS NULL
        `, JSON.stringify({id, lists: [], before: true, ...(channel && {channel})}), this.id, time)));
      }
      // 更早以前上傳的說明裡沒有發布時間，處理到同名影片時再比對。
      Object.assign(this.state.titles, Object.fromEntries(found.filter(({time, title}) => (!time || shared.has(time)) && plain(title).length > 3).map(({id, title}) => [plain(title), id])));
      Object.assign(matching, {page: next, pages: matching.pages + 1});
      if (!next || matching.pages >= 100 || Object.keys(this.state.titles).length > 1000) Object.assign(this.state, {matched: channel || true, matching: undefined});
      await this.saveState();
    }
  }

  async publishAll() {
    if (this.state.connectedAt > Date.now() - HOUR && !await this.next()) return;
    await this.connect();
    await keepSettled(this.env, {userId: this.row.userId, within: HOUR}); // 新的影片可能和已經傳過的重複
    const youtube = this.targets.includes('youtube');
    if (youtube) await this.matchYouTube();
    while (!this.late && !this.stuck('upload') && await this.refresh('publish') && (this.matched || !youtube)) {
      await this.attempt('erase', () => erase(this));
      const video = await this.next();
      if (!video) break;
      await this.process(video);
      await this.saveState();
    }
  }

  /** 上一次執行到一半被中斷的影片。 */
  async recover() {
    const {results} = await this.sql("SELECT videoId, done FROM downloadstarry_sync_videos WHERE sourceId = ? AND status = 'working'", this.id).all();
    for (const {videoId, done} of results) {
      const states = JSON.parse(done);
      for (const [name, state] of Object.entries(states)) {
        if (state.sending && name !== 'youtube') states[name] = {error: `上傳到${LABELS[name]}時中斷了，請先確認影片是否已出現，沒有再按重試`, final: true};
      }
      await this.sql("UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0, done = ? WHERE sourceId = ? AND videoId = ?", JSON.stringify(states), this.id, videoId).run();
    }
  }

  async connect() {
    const {youtube, others, targets} = await usable(this.env, this.settings);
    // 讀不到清單時不能當成沒有清單，否則會重複建立。額度用完時本來就讀不到，但那段時間不會動 YouTube（見 file），其他平台照樣傳。
    if (youtube.connected && !youtube.complete && !this.state.pauses.youtube) throw new Error('playlists unavailable');
    this.playlists = this.withNew(youtube.playlists);
    this.channelName = youtube.channelName;
    this.mainChannel = others.odysee?.channel;
    this.targets = targets;
    // 之後才連接的平台，補傳已經處理過的影片。
    const added = this.targets.filter(name => this.state.connected && !this.state.connected.includes(name));
    for (const name of added) await requeue(this.env.STARRY_ID_DB, this.id, name).run();
    Object.assign(this.state, {connected: this.targets, connectedAt: Date.now()});
    if (!this.targets.length) throw failure('選擇的平台都還不能上傳，請先連接平台、選好 Odysee 頻道');
  }

  /** 第二階段自動上傳每天只用 YouTube 額度的一部分，其餘留給擁有者（quota.js）。單次同步是擁有者自己按的，不受限。 */
  async leaveQuota() {
    const {pauses} = this.state;
    if (pauses.youtube && !pauses.youtube.saved) return;
    const pause = this.settings.publish && this.targets?.includes('youtube') && heldBack(await savedFor(this.env, this.row.userId, ['uploads', 'units']), this.settings.youtubeChannel);
    if (pause) pauses.youtube = {...pause, saved: true}; else delete pauses.youtube; // 擁有者可能剛把比例調高
  }

  /** 新發布的影片優先，而且不受每天上限限制。已經傳過的影片只是補傳到其他平台，也不受限制。YouTube 休息時，其他平台還沒有的照樣先傳，YouTube 之後再補。 */
  async next(now = Date.now()) {
    await this.leaveQuota();
    const {perDay, targets} = this.settings, youtube = targets.includes('youtube');
    const {used} = await this.sql('SELECT COUNT(*) AS used FROM downloadstarry_sync_videos WHERE sourceId = ? AND fresh = 0 AND uploadedAt > ?', this.id, now - DAY).first();
    const again = `(v.uploadedAt > 0${youtube ? " AND json_extract(v.done, '$.youtube.id') IS NOT NULL" : ''})`;
    // YouTube 在休息：只挑別的平台還能傳的，不然整支都要等到明天。
    const others = (this.targets || targets).filter(name => name !== 'youtube' && !this.state.pauses[name]).map(name => `json_extract(v.done, '$.${name}.id') IS NULL AND json_extract(v.done, '$.${name}.final') IS NOT 1`);
    // 硬碟裡的還不是最高畫質時，等第一階段重抓完再傳。
    // 沒有備份、網址也可能過期的排最後，才不會一直擋住其他影片。
    return withDb(this.env, db => db.prepare(`
      SELECT v.* FROM downloadstarry_sync_videos v
        LEFT JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId
        LEFT JOIN downloadstarry_sync_links l ON l.sourceId = v.sourceId AND l.videoId = v.videoId
      WHERE v.sourceId = ? AND v.status = 'waiting' AND v.nextAt <= ? AND ${chosen(this.settings)} ${this.settings.publish ? '' : `AND ${picked}`}
        ${this.settings.backup ? `AND NOT (COALESCE(${lower}, 0) AND f.tries < ${TRIES} AND COALESCE(l.link, '') != '')` : ''}
        ${perDay && used >= perDay ? `AND (v.fresh = 1 OR ${again})` : ''} ${youtube && this.state.pauses.youtube ? `AND (${again}${others.map(open => ` OR ${open}`).join('')})` : ''}
      ORDER BY v.fresh DESC, COALESCE(f.fileId, '') = '' AND COALESCE(l.linkAt, 0) < ?, ${queue(this.settings)} LIMIT 1
    `).bind(this.id, now, now - DAY).first());
  }

  // ---------- 3. 第一階段：存到雲端硬碟 ----------

  /** 雲端硬碟現在能不能存。空間太少時先停下來，免得每支影片都白白下載一次。 */
  async driveReady() {
    if (!this.settings.backup || this.state.pauses.gdrive) return false;
    this.drive ||= await this.env.PLATFORMS.driveStatus();
    if (this.drive.connected && this.drive.free !== null && this.drive.free < ROOM) {
      this.state.pauses.gdrive = {until: Date.now() + 6 * HOUR, reason: '空間不夠了，請清出空間或升級容量'};
      return false;
    }
    return this.drive.connected;
  }

  /** 先存最早讀到的，它們的下載網址最早過期。剛失敗的隔一小時再試。 */
  /** 重複的先存，擁有者才能早點打開來比對。 */
  async unsaved(limit, now = Date.now()) {
    return (await withDb(this.env, db => db.prepare(`SELECT v.*, COALESCE(f.size, 0) AS size, COALESCE(f.tries, 0) AS missed ${unsaved} AND COALESCE(f.savedAt, 0) < ? ORDER BY v.fresh DESC,
      v.videoId IN (SELECT videoId FROM downloadstarry_sync_repeats WHERE sourceId = ? UNION SELECT ofVideo FROM downloadstarry_sync_repeats WHERE sourceId = ?) DESC,
      l.linkAt / ${HOUR}, v.publishedAt DESC, v.videoId LIMIT ?`).bind(this.id, now - HOUR, this.id, this.id, limit).all())).results;
  }

  /** 雲端硬碟照視頻號的合集分資料夾。搬動不必重新上傳。 */
  get home() { return {title: homeOf(this.settings), key: `source/${this.id}`}; }
  /** 用到雲端硬碟之前先準備好這個帳號的資料夾；換了名稱就跟著改。好幾支同時存時一個一個來。 */
  openHome() {
    const open = async () => {
      const {home} = this, saved = this.state.folder;
      if (saved?.key === home.key && saved.home === home.title) return;
      this.state.folder = await openHome(this.env, home, saved);
    };
    this.opening = (this.opening || Promise.resolve()).catch(() => {}).then(open);
    return this.opening;
  }
  /** 以前存的封面搬到影片旁邊，檔名也改成一樣。一輪只做兩分鐘，免得耽誤其他帳號。 */
  async pair() {
    const {results} = await this.sql(`SELECT f.fileId, f.coverId, v.publishedAt AS published FROM downloadstarry_sync_files f
      JOIN downloadstarry_sync_videos v ON v.sourceId = f.sourceId AND v.videoId = f.videoId WHERE f.sourceId = ? AND f.fileId != ''`, this.id).all();
    if (results.length) await this.show({kind: 'tidy', title: ''});
    const until = Date.now() + 2 * MINUTE;
    if (await pairCovers(this.env, results, () => this.late || Date.now() > until)) this.state.paired = true;
  }

  /** 影片要放在哪些資料夾。沒有合集的照發布月份放進「未分類」：一個資料夾有上千個檔案時，雲端硬碟會很難捲動。 */
  async placesOf({videoId, publishedAt}) {
    const {results} = await this.sql(`
      SELECT l.listId, l.name AS title FROM downloadstarry_sync_lists l JOIN downloadstarry_sync_members m ON m.sourceId = l.sourceId AND m.listId = l.listId
      WHERE m.sourceId = ? AND m.videoId = ? ORDER BY l.position, l.name
    `, this.id, videoId).all();
    return results.length ? results : [{listId: LOOSE, title: monthOf(publishedAt), inside: UNSORTED}];
  }

  /** 影片與封面一起放進合集的資料夾。 */
  async shelve(video, done, coverId, dataId = '', places = null) {
    places ||= await this.placesOf(video);
    const left = places.filter(({listId}) => !done.gdrive.lists?.includes(listId));
    if (left.length) await this.openHome();
    for (const place of left) {
      const filed = done.gdrive.lists || [], target = {...place, move: filed.includes(LOOSE)}; // 後來才加進合集的，從「未分類」搬過去
      await fileInDrive(this.env, done.gdrive.id, target, this.home);
      for (const id of [coverId, dataId].filter(Boolean)) await fileInDrive(this.env, id, target, this.home).catch(error => { if (error.status !== 404) throw error; }); // 被擁有者刪掉了
      done.gdrive.lists = [...filed.filter(id => id !== LOOSE), place.listId];
    }
    if (!left.length) return;
    await this.update(video, {done: JSON.stringify(done)});
    await this.sql('UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE sourceId = ? AND videoId = ?', this.id, video.videoId).run(); // 資料檔裡的合集要更新
  }

  /**
   * 幫存好的影片寫說明與資料檔。以前存的、換了更高畫質的、後來才取得連結或加進合集的，都從這裡補，不必重新下載。
   * 只用資料庫裡的資料，不查微信也不付費。only 是只寫這一支：要傳到平台了，不等前面的寫完。
   */
  async record(only = '', lanes = () => LANES) {
    const keep = (video, dataId, draft) => this.sql('UPDATE downloadstarry_sync_files SET dataId = ?, draft = ?, recordedAt = ? WHERE sourceId = ? AND videoId = ?', dataId, JSON.stringify(draft), Date.now(), this.id, video.videoId).run();
    const write = async (video, say) => {
      const about = {...aboutOf(video), account: this.row.name, say, extras: this.settings.extras, topic: topicOf(this.settings, JSON.parse(video.lists)[0])};
      // 擁有者可能改過資料檔裡的標題或說明，更新時要保留。
      const edited = video.dataId && readRecord(await readRecordFile(this.env, video.dataId)), before = JSON.parse(video.draft), draft = enrich(renamed(edited || before, video.name, before.guessed_title), about, before);
      try {
        await keep(video, await saveRecord(this.env, {fileId: video.fileId, dataId: video.dataId, key: video.videoId, description: readable(draft, about), text: recordOf(draft, about), published: video.publishedAt}), draft);
      } catch (error) {
        if (error.status === 404) return forgetBackup(this.env, this.id, video.videoId); // 擁有者刪掉了
        if (![400, 403].includes(error.status) || /[lL]imit|[qQ]uota/.test(error.detail)) throw error;
        console.error('data file refused', video.videoId, error.message);
        await keep(video, video.dataId, draft); // 只有這個檔案不能改，不要擋住其他的
      }
    };
    // 標籤的設定或帳號名稱改了，全部重寫一次。分類的名稱改了只重寫那個分類的，見 readCollections 與 sort.js。
    const {extras: {shelf, tags}, prefix} = this.settings, style = JSON.stringify([STYLE, shelf, tags, shelf === 'both' ? prefix : '']);
    if (!only && this.state.style !== style) {
      await this.sql('UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE sourceId = ? AND recordedAt > 0', this.id).run();
      this.state.style = style;
      await this.saveState();
    }
    for (let more = true; more && !this.late;) {
      const {results: videos} = await this.sql(`
        ${ABOUT}
        WHERE f.sourceId = ?1 AND f.videoId IN (
          SELECT videoId FROM downloadstarry_sync_files WHERE sourceId = ?1 AND (?2 = '' OR videoId = ?2) AND recordedAt = 0 AND fileId != '' ORDER BY videoId DESC LIMIT ${RECORDS})
      `, this.id, only).all();
      if (!videos.length || !await this.driveReady() || !await this.refresh('backup')) return;
      more = videos.length === RECORDS;
      if (!only) await this.show({kind: 'record', title: ''});
      // 活動、音樂這些名稱很多支都一樣，整批只轉一次。
      const names = [...new Set(videos.flatMap(({raw}) => foreign(JSON.parse(raw || 'null'))))], local = names.length ? await toTraditional(this.env, names) : [], say = new Map(names.map((name, index) => [name, local[index]]));
      const lane = async () => {
        for (let video; !this.late && (video = videos.shift());) {
          try { await write(video, say); } catch (error) {
            console.error('data file not written', video.videoId, error.message);
            videos.length = 0; // 多半是 Google 忙不過來，下一輪再繼續
            more = false;
          }
        }
      };
      await Promise.all(Array.from({length: lanes()}, lane));
    }
  }

  /** 還沒放好的檔案：以前存在最外層的，或後來才加進合集的。全部放好後，下次讀完合集才再看一次。 */
  async arrange() {
    const {results: videos} = await this.sql(`
      SELECT v.*, f.coverId, f.dataId FROM downloadstarry_sync_videos v JOIN downloadstarry_sync_files f ON f.sourceId = v.sourceId AND f.videoId = v.videoId AND f.fileId != ''
      WHERE v.sourceId = ? AND json_extract(v.done, '$.gdrive.id') IS NOT NULL AND (COALESCE(json_array_length(v.done, '$.gdrive.lists'), 0) = 0 OR EXISTS (
        SELECT 1 FROM ${MEMBERS} WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId
          AND NOT EXISTS (SELECT 1 FROM json_each(v.done, '$.gdrive.lists') WHERE value = m.listId)))
      ORDER BY v.publishedAt DESC LIMIT ${SHELF}
    `, this.id).all();
    if (!videos.length) this.state.arranged = true;
    const lane = async () => {
      for (let video; !this.late && (video = videos.shift());) {
        try { await this.shelve(video, JSON.parse(video.done), video.coverId, video.dataId); } catch (error) {
          if (error.status === 404) await forgetBackup(this.env, this.id, video.videoId); // 擁有者刪掉了
          else {
            console.error('not filed in its folder', video.videoId, error.message);
            videos.length = 0; // 多半是 Google 忙不過來，下一輪再繼續
          }
        }
      }
    };
    await Promise.all(Array.from({length: LANES}, lane));
  }

  /** 擁有者自己分類或移出分類以後（worker/sort.js），雲端硬碟的檔案跟著搬。還在存影片的帳號等存完才做；一次最多搬 SHELF 支，其餘的下一輪。 */
  async refile(lanes) {
    const started = Date.now();
    const {results: videos} = await withDb(this.env, () => this.sql(`
      SELECT v.*, w.coverId, w.dataId, w.gone FROM (
        SELECT s.videoId, f.coverId, f.dataId, json_group_array(CASE WHEN s.gone THEN s.listId END) AS gone FROM downloadstarry_sync_sorted s INDEXED BY downloadstarry_sync_sorted_filed
          CROSS JOIN downloadstarry_sync_files f ON f.sourceId = s.sourceId AND f.videoId = s.videoId AND f.fileId != ''
        WHERE s.sourceId = ?1 AND s.filed = 0 GROUP BY s.videoId LIMIT ${SHELF}) w
      CROSS JOIN downloadstarry_sync_videos v ON v.sourceId = ?1 AND v.videoId = w.videoId
    `, this.id).all());
    if (!videos.length || !await this.driveReady() || !await this.refresh('backup')) return;
    await this.openHome();
    await this.show({kind: 'tidy', title: ''});
    const move = async video => {
      const done = JSON.parse(video.done), files = done.gdrive, places = await this.placesOf(video), stay = places[0];
      const gone = JSON.parse(video.gone).filter(id => id && files?.lists?.includes(id) && !places.some(({listId}) => listId === id));
      if (!files?.id) return;
      if (gone.length) {
        for (const id of [files.id, video.coverId, video.dataId].filter(Boolean)) {
          await takeOutOfDrive(this.env, id, gone, stay, this.home).catch(error => { if (error.status !== 404 || id === files.id) throw error; }); // 封面或資料檔被擁有者刪掉了
        }
        files.lists = [...files.lists.filter(id => !gone.includes(id) && id !== stay.listId), stay.listId];
        await this.update(video, {done: JSON.stringify(done)});
        await this.sql('UPDATE downloadstarry_sync_files SET recordedAt = 0 WHERE sourceId = ? AND videoId = ?', this.id, video.videoId).run();
      }
      await this.shelve(video, done, video.coverId, video.dataId, places);
    };
    const lane = async () => {
      for (let video; !this.late && (video = videos.shift());) {
        try { await move(video); } catch (error) {
          if (error.status !== 404) {
            console.error('not moved after sorting', video.videoId, error.message);
            videos.length = 0; // 多半是 Google 忙不過來，下一輪再繼續
            return;
          }
          await forgetBackup(this.env, this.id, video.videoId); // 擁有者刪掉了
        }
        // 搬的時候又改了分類的（at 比較晚），下一輪再搬。
        await this.env.STARRY_ID_DB.batch([
          this.sql('DELETE FROM downloadstarry_sync_sorted WHERE sourceId = ? AND videoId = ? AND gone = 1 AND at < ?', this.id, video.videoId, started),
          this.sql('UPDATE downloadstarry_sync_sorted SET filed = 1 WHERE sourceId = ? AND videoId = ? AND gone = 0 AND at < ?', this.id, video.videoId, started),
        ]);
      }
    };
    await Promise.all(Array.from({length: lanes()}, lane));
  }

  /** 趁下載網址還能用，把全部影片存進雲端硬碟。不算在每天的上傳數量裡，也不影響影片的狀態。more 變成 false 就停在這裡，讓後面的步驟先做。 */
  async backUp(more = () => true) {
    const taken = new Set();
    if (this.state.folder && await this.driveReady()) {
      await this.openHome();
      if (!this.state.paired) await this.pair().catch(error => console.error('covers not paired', error.message)); // 下一輪再繼續
    }
    if (this.state.paired && !this.state.arranged && !['collections', 'walk'].includes(this.state.phase) && await this.driveReady()) await this.arrange(); // 合集還沒讀完時先不排
    const rest = this.env.REST_MS || MINUTE;
    let videos = await this.unsaved(200), fails = 0;
    if (!videos.length || !await this.driveReady()) return;
    await this.openHome();
    const pick = async () => {
      if (!videos.length) videos = (await this.unsaved(200)).filter(({videoId}) => !taken.has(videoId)); // 另一邊可能正在處理
      const video = videos.shift();
      if (video) taken.add(video.videoId);
      return video;
    };
    const lane = async () => {
      while (more() && !this.late && !this.stuck('backup') && !this.state.pauses.gdrive && await this.refresh('backup')) {
        const video = await pick();
        if (!video) return;
        try {
          await this.backUpOne(video);
          fails = 0;
        } catch (error) {
          if (error.restarting) return this.stop('backup', rest, error.message);
          if (error instanceof SourceError) { // 傳到一半影音服務重新啟動。算試過一次，免得真的有問題的影片一直重來，但不算連續失敗
            await missBackup(this.env, this.id, video.videoId, error);
            return this.stop('backup', rest, '影音服務重新啟動，一分鐘後自動接著存');
          }
          if (!error.expected) console.error('backup failed', video.videoId, error);
          await missBackup(this.env, this.id, video.videoId, error);
          if (error.gone || error.low) continue; // 網址過期、畫質較低是那支影片自己的問題，不必停下來
          fails += 1;
          if (fails >= TRIES) this.stop('backup', 30 * MINUTE, `連續 ${TRIES} 支影片失敗，先停下來等一下：${error.expected ? error.message : '儲存時發生問題'}`);
        }
      }
    };
    await Promise.all(Array.from({length: LANES}, lane));
  }

  async backUpOne(video) {
    const found = await this.readLink(video), done = JSON.parse(video.done);
    await this.show({kind: 'backup', title: found.draft.title || video.title});
    const coverOnly = Boolean(done.gdrive?.id) && !video.size, source = await this.downloadBest(video, found, video.missed, {coverOnly, direct: !video.missed});
    try {
      await this.store(video, found.draft, source, done);
    } catch (error) {
      if (!source.video?.direct || !(error instanceof SourceError)) throw error;
      // 直接從微信傳到一半讀不到了：同一支馬上改由容器下載，不算失敗。
      await this.store(video, found.draft, await this.downloadBest(video, found, video.missed), done);
    }
  }

  /** 把下載好的影片與封面存進雲端硬碟，並記下上傳到其他平台時要用的資料。空間、授權或額度的問題會暫停第一階段，不算這支影片失敗。 */
  async store(video, draft, source, done) {
    await this.openHome();
    const before = Boolean(done.gdrive?.id); // 以前就存過；剛存好的不可以再換一次內容，否則每支影片都會傳兩遍（2026-12-24 實際發生）
    if (!before) {
      const body = {...this.request('gdrive', enrich(draft, {published: video.publishedAt})), home: this.home, key: video.videoId}, result = await this.send('gdrive', body, source);
      this.settle('gdrive', result, done, body, []);
      if (!done.gdrive) return;
      if (!done.gdrive.id) throw result.lost ? new SourceError(result.error) : failure(result.error);
      await this.update(video, {title: draft.title || video.title, tags: JSON.stringify(draft.tags || []), done: JSON.stringify(done)});
    }
    const file = source.video, larger = before && file?.size > video.size; // 之前存的是較低的版本
    if (larger) await replaceVideo(this.env, done.gdrive.id, file, video.publishedAt);
    // 試到最後還是只有較低的版本：先留著，不再試，網頁會標出來。
    const coverId = await saveBackup(this.env, this.id, video.videoId, {fileId: done.gdrive.id, cover: source.cover, draft, size: !before || larger || !video.size ? file?.size : video.size, tries: this.isLow(video, file) ? TRIES : 0});
    await this.shelve(video, done, coverId).catch(error => {
      console.error('not filed in its folder', video.videoId, error.message);
      this.state.arranged = undefined; // 已經存好了，下一輪再放進資料夾
    });
  }

  // ---------- 共用 ----------

  container(path, body, method = 'POST') {
    return callContainer(new Request(ORIGIN + path, method === 'GET' ? {} : {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}), this.env);
  }

  update(video, fields) {
    Object.assign(video, fields);
    const names = Object.keys(fields);
    return this.sql(`UPDATE downloadstarry_sync_videos SET ${names.map(name => `${name} = ?`).join(', ')}, updatedAt = ? WHERE sourceId = ? AND videoId = ?`,
      ...names.map(name => fields[name]), Date.now(), this.id, video.videoId).run();
  }

  /** 這支影片要放進哪些播放清單。all 是連沒有勾選的分類也算。 */
  async listsOf(video, all = false) {
    return (await this.sql(`
      SELECT l.* FROM downloadstarry_sync_lists l JOIN downloadstarry_sync_members m ON m.sourceId = l.sourceId AND m.listId = l.listId
      WHERE m.sourceId = ? AND m.videoId = ? ${all ? '' : 'AND l.enabled = 1'} ORDER BY l.position
    `, this.id, video.videoId).all()).results;
  }

  async process(video) {
    const done = JSON.parse(video.done), lists = await this.listsOf(video);
    if (!lists.length) return; // 選出來以後才被移出分類

    if (done.youtube?.sending) {
      const id = await this.findUpload(video), tries = (done.youtube.tries || 0) + 1;
      done.youtube = id ? {id, url: `https://youtu.be/${id}`, lists: [], ...this.where} : {error: '上傳一直中斷', tries, final: tries >= TRIES};
    }
    const open = name => !done[name] || done[name].sending || (done[name].error && !done[name].final);
    const wanted = this.targets.filter(name => open(name) && !this.state.pauses[name]);
    try {
      if (wanted.length) {
        await this.upload(video, done, wanted, lists);
        if (wanted.some(name => done[name] && !done[name].error && !done[name].sending)) this.stumbles = 0;
      }
      if (this.unfit(video)) return;
      await this.file(video, done, lists);
      await this.dress(video, done.youtube);
    } catch (error) {
      if (error.restarting) {
        await this.update(video, {status: 'waiting', done: JSON.stringify(done)});
        return this.stop('upload', MINUTE, error.message);
      }
      const tries = video.tries + 1;
      if (!error.expected) console.error('sync video failed', video.videoId, error);
      await this.update(video, {
        status: tries >= TRIES ? 'failed' : 'waiting', tries, error: error.expected ? error.message : '處理時發生問題', done: JSON.stringify(done), nextAt: Date.now() + 30 * MINUTE * 2 ** tries,
      });
      return this.stumble(video.error);
    }

    const left = this.targets.filter(open);
    const problems = Object.entries(done).filter(([name, state]) => state.error && this.targets.includes(name)).map(([name, state]) => `${LABELS[name]}：${state.error}`);
    // 影片傳好了，但額度剛好用完或暫時出錯，還沒放進清單或換上封面。
    const unfiled = REFILE.filter(name => this.targets.includes(name) && done[name]?.id && (this.state.pauses[name] || (done[name].filing || 0) < TRIES)
      && (name === 'youtube' && (done[name].bare || this.strays(done[name], lists).length) || lists.some(({listId}) => !done[name].lists?.includes(listId))));
    // 每個平台各等各的：YouTube 要等到明天時，其他平台照樣先傳、先重試。
    const waits = [...left, ...unfiled].map(name => Math.max(this.state.pauses[name]?.until || 0, name === 'youtube' && done.youtube?.bare && this.state.coversAt > Date.now() ? this.state.coversAt : 0)
      || Date.now() + (name === 'youtube' && done.youtube?.sending ? 10 : 30) * MINUTE);
    const again = waits.length > 0;
    await this.update(video, {
      status: again ? 'waiting' : problems.length ? 'failed' : 'done', error: problems.join('；'), done: JSON.stringify(done),
      nextAt: again ? Math.min(...waits) : 0,
    });
    // 每個平台都失敗，而且不是額度或授權的問題（那些會另外暫停）。
    if (wanted.length && wanted.every(name => done[name]?.error || done[name]?.sending)) this.stumble(video.error || '上傳中斷');
  }

  /** 連續失敗通常是哪裡壞了，不是影片的問題：停下來等。 */
  stumble(message) {
    this.stumbles = (this.stumbles || 0) + 1;
    if (this.stumbles >= TRIES) this.stop('upload', 3 * HOUR, `連續 ${TRIES} 支影片失敗，先停下來等一下：${message}`);
  }

  async keepLinks(videos) {
    const kept = videos.map(({id, raw}) => ({id, data: JSON.stringify(raw)})).filter(({data}) => data.length < 500000);
    if (kept.length) {
      await withDb(this.env, db => db.batch(kept.map(({id, data}) => db.prepare(`
        INSERT INTO downloadstarry_sync_raw (sourceId, videoId, data, savedAt) VALUES (?, ?, ?, ?)
        ON CONFLICT(sourceId, videoId) DO UPDATE SET data = excluded.data, savedAt = excluded.savedAt
      `).bind(this.id, id, data, Date.now()))));
    }
    const found = videos.filter(({link}) => link);
    if (!found.length) return;
    await this.env.STARRY_ID_DB.batch(found.map(({id, link}) => this.sql(`
      INSERT INTO downloadstarry_sync_links (sourceId, videoId, link, linkAt) VALUES (?, ?, ?, ?)
      ON CONFLICT(sourceId, videoId) DO UPDATE SET link = excluded.link, linkAt = excluded.linkAt
    `, this.id, id, link, Date.now())));
  }

  /** 影片資料與下載網址，來自讀清單時附上的網址。失效了就是失效了，不再付費查詢。 */
  async readLink(video) {
    const {link, name} = await this.sql('SELECT l.link, n.title AS name FROM downloadstarry_sync_links l LEFT JOIN downloadstarry_sync_names n ON n.sourceId = l.sourceId AND n.videoId = l.videoId WHERE l.sourceId = ? AND l.videoId = ?', this.id, video.videoId).first() || {};
    const {duration, ...found} = await this.look(link);
    found.draft = renamed(found.draft, name); // 擁有者改過名稱的，不用微信的標題
    if (!video.duration && duration) await this.update(video, {duration: Math.round(duration)});
    return found;
  }

  async look(link) {
    if (!link) throw failure(GONE, {gone: true});
    const response = await this.container('/api/info', {url: link}), info = await response.json();
    if (!response.ok) throw /過期/.test(info.error) ? failure(GONE, {gone: true, detail: info.error}) : failure(info.error || '無法解析影片', {restarting: info.code === 'STARTING'});
    return {link, draft: info.youtube, thumbnail: info.thumbnail, duration: info.duration};
  }

  /** 清單沒有寫長度的影片，下載前才量得到。 */
  unfit({duration}) { return duration > 0 && (duration <= this.settings.skipSeconds || this.settings.maxSeconds > 0 && duration >= this.settings.maxSeconds); }

  isLow({best}, file) { return Boolean(file) && file.size < best * NEARLY; }
  /** 下載後核對是不是微信列出的最高畫質。不是就當作失敗，晚點再試；tries 是試過幾次，最後一次才收下較低的。 */
  async downloadBest(video, found, tries, options) {
    const source = await this.download(found, options);
    if (this.isLow(video, source.video) && tries < TRIES - 1) throw failure('微信暫時只給較低的畫質，稍後會自動再試', {low: true});
    return source;
  }

  /**
   * 從微信下載到容器，再由各平台分段讀取。coverOnly 是硬碟裡已經有影片，只差封面。
   * direct 是直接從微信轉送、不經過容器，省下容器傳出的流量費；失敗過的影片一律由容器下載。
   */
  async download({link, thumbnail}, {coverOnly = false, direct = false} = {}) {
    let video = direct && !coverOnly ? await openDirect(this.env, link) : null;
    if (!coverOnly && !video) {
      const job = await this.job({url: link, kind: 'video', wait_minutes: 3});
      if (job.status !== 'finished') throw failure(job.error || '下載失敗', {restarting: job.restarting});
      video = await openVideo(this.env, job.id);
      if (video.response) throw failure('下載的影片不見了，稍後會自動再試', {restarting: true});
    }
    const image = thumbnail && await this.job({url: link, kind: 'youtube-cover'}).catch(() => null);
    return {video, cover: image?.status === 'finished' ? await readCover(this.env, image.id) : null};
  }

  /** 以前存的沒有整理成欄位，先補齊。 */
  draftOf({videoId, publishedAt}, draft) { return draft.fields?.原發布時間 ? draft : enrich(draft, {id: videoId, published: publishedAt}); }

  /** 上傳到一個平台時要填的資料，欄位和 POST /api/publish 相同。雲端硬碟只給自己看，照原廠設定。cover 是要不要放封面圖。 */
  request(name, draft, lists = [], privacy = this.settings.privacy) {
    const {fields, extras, fixed, youtubeChannel, odyseeChannel} = this.settings, shelf = needsShelf(name, privacy), {published, cut, ...filled} = name === 'gdrive' ? fill('youtube', FACTORY.youtube, draft) : fill(name, fields[name], {...draft, topic: topicOf(this.settings, lists[0]?.name)}, extras);
    return {
      ...filled, publishedAt: published ? Date.parse(`${published.replace(' ', 'T')}+08:00`) / 1000 : 0, privacy, patience: 5 * MINUTE,
      // 不公開的影片進不了 Odysee 的清單，名稱寫在標題最前面；網址還是只用原本的標題。
      ...(shelf && {title: shelved(filled.title, lists.map(list => listTitle(this.settings, list))), slug: filled.title}),
      playlists: shelf ? [] : lists.map(list => ({title: listTitle(this.settings, list), privacy})),
      ...(name === 'youtube' && {channelId: youtubeChannel}), ...(name === 'odysee' && {channelId: odyseeChannel}), ...(fixedOf(fixed, name) && {fixed}),
    };
  }

  /** 把一個平台的結果記進 done；額度或授權的問題改成暫停那個平台。 */
  settle(name, result, done, {privacy}, lists, tries = 0) {
    if (result.type === 'done') {
      done[name] = {id: result.videoId || result.id || '', url: name === 'youtube' ? `https://youtu.be/${result.videoId}` : result.url || '',
        lists: result.playlist ? lists.map(({listId}) => listId) : [], privacy: name === 'gdrive' ? 'private' : privacy, ...(name !== 'gdrive' && {form: formOf(this.settings, name), mark: markOf(this.settings, lists[0]?.name)}), ...(needsShelf(name, privacy) && {shelf: lists[0]?.listId || ''}), ...(name === 'youtube' && this.where), ...(fixedOf(this.settings.fixed, name) && {fixed: fixedOf(this.settings.fixed, name)}), ...(result.playlistNote && {note: result.playlistNote}),
        ...(name === 'youtube' && result.cover === false && {bare: true})}; // 影片傳好了，封面沒有換上（多半是額度剛好用完），見 dress
    } else if (result.code === 'check') {
      // YouTube 可以自己查有沒有傳上去，下次再確認；其他平台交給使用者。雲端硬碟上傳前會先找有沒有同一支，直接再試就好。
      done[name] = name === 'youtube' ? {sending: Date.now(), tries} : {error: result.error, final: true};
    } else if (result.code) {
      const until = result.code === 'limit' ? name === 'youtube' ? nextQuotaReset() : Date.now() + 3 * HOUR : Date.now() + 6 * HOUR;
      this.state.pauses[name] = {until, reason: result.error};
      delete done[name];
    } else {
      done[name] = {error: result.error, tries: tries + 1, ...(tries + 1 >= TRIES && {final: true})};
    }
  }

  async upload(video, done, wanted, lists) {
    await this.record(video.videoId).catch(error => console.error('data file not written', video.videoId, error.message)); // 說明要帶的資料先補齊
    const copy = await openBackup(this.env, this.id, video.videoId), found = copy || await this.readLink(video);
    if (this.unfit(video)) return;
    const draft = this.draftOf(video, found.draft);
    await this.update(video, {title: draft.title || video.title, tags: JSON.stringify(draft.tags || []), status: 'working'});
    // 以前上傳的影片用的是從說明判斷的標題，兩種都要比對。
    const names = [draft.title, draft.guessed_title].filter(Boolean);
    const same = wanted.includes('youtube') && names.map(plain).find(name => this.state.titles?.[name]);
    if (same) {
      const id = this.state.titles[same];
      done.youtube = {id, url: `https://youtu.be/${id}`, lists: [], before: true, ...this.where};
      delete this.state.titles[same]; // 同名的影片可能有好幾支，一個只對應一次
    }
    for (const name of await this.uploadedByHand(video.publishedAt, names)) done[name] ||= {before: true};
    wanted = wanted.filter(name => !done[name] || done[name].error);
    if (!wanted.length) return;

    const source = copy || await this.downloadBest(video, found, video.tries);
    if (copy === false) delete done.gdrive; // 擁有者從硬碟刪掉了，不再存一次
    // 還沒存到雲端硬碟的，趁這次下載先存。存不成不影響上傳，第一階段之後會再試。
    else if (!copy && await this.driveReady()) await this.store(video, draft, source, done).catch(error => console.error('backup failed', video.videoId, error));
    const tries = Object.fromEntries(wanted.map(name => [name, done[name]?.tries || 0]));
    for (const name of wanted) done[name] = {sending: Date.now(), tries: tries[name]};
    await this.update(video, {done: JSON.stringify(done)});
    const now = {kind: 'upload', title: video.title, platforms: Object.fromEntries(wanted.map(name => [name, 'working']))};
    await this.show(now);
    await Promise.all(wanted.map(async name => {
      const {cover, ...body} = this.request(name, draft, lists), result = await this.send(name, body, cover ? source : {...source, cover: null});
      this.settle(name, result, done, body, lists, tries[name]);
      now.platforms[name] = result.type === 'done' ? 'done' : 'failed';
      await this.show(now);
    }));
    if (wanted.some(name => done[name]?.id)) await this.update(video, {uploadedAt: video.uploadedAt || Date.now(), done: JSON.stringify(done)});
  }

  async job(request) {
    let response = await this.container('/api/jobs', request);
    let job = await response.json();
    for (const until = Date.now() + 6 * MINUTE; response.ok && !['finished', 'error', 'cancelled'].includes(job.status); job = await response.json()) {
      if (Date.now() > until) return {status: 'error', error: '下載太久，稍後會自動再試'};
      await pause(this.env.POLL_MS || 2000);
      response = await this.container(`/api/jobs/${job.id}`, null, 'GET');
    }
    // 找不到剛剛的工作，也是因為重新啟動。
    return response.ok ? job : {status: 'error', error: job.error, restarting: job.code === 'STARTING' || response.status === 404};
  }

  /** 使用和網頁「一鍵上傳」相同的上傳程式，讀到最後一行就是結果。source 是 {video, cover}。 */
  async send(name, body, {video, cover}) {
    let lost = false; // 是影片讀不到，不是平台的問題
    const source = {cover, video: {...video, quiet: true, read: async (...range) => {
      try { return await video.read(...range); } catch (error) {
        lost = error instanceof SourceError;
        throw error;
      }
    }}};
    try {
      const response = name === 'youtube' ? await sendToYouTube(this.env, this.ctx, body, source) : await publishFrom(this.env, this.ctx, name, body, source);
      const text = await response.text();
      const last = JSON.parse(text.trim().split('\n').at(-1));
      return {...last.type ? last : {type: 'error', error: last.error || `${LABELS[name]}上傳失敗`}, lost};
    } catch (error) {
      if (error.status) return {type: 'error', error: error.message, code: error.code};
      console.error('sync upload failed', name, error);
      return {type: 'error', error: `上傳到${LABELS[name]}時中斷了，請先確認影片是否已出現`, code: 'check'};
    }
  }

  async findUpload({publishedAt, title}) {
    const shared = (await this.sharedTimes()).has(publishedAt);
    for (let page = 0, pageToken = ''; page < 2; page++) {
      const {items, next} = await this.env.YOUTUBE.listUploads({pageToken, ...this.channel});
      const found = items.find(item => publishedIn(item.description) === publishedAt && (!shared || plain(item.title) === plain(title)));
      if (found || !next) return found?.id;
      pageToken = next;
    }
  }

  /** 使用者用「一鍵上傳」傳過同一支影片的平台。同名的影片不少，所以用發布時間比對。 */
  async uploadedByHand(publishedAt, titles) {
    if (!publishedAt) return [];
    this.byHand ||= (await this.sql(`
      SELECT h.quality, d.publishedAt, d.title FROM downloadstarry_history h JOIN downloadstarry_video_details d ON d.userId = h.userId AND d.url = h.url
      WHERE h.userId = ? AND h.type = 'upload'
    `, this.row.userId).all()).results;
    const shared = (await this.sharedTimes()).has(publishedAt);
    const names = this.byHand.filter(item => Date.parse(item.publishedAt) / 1000 === publishedAt && (!shared || titles.some(title => plain(item.title).includes(plain(title))))).flatMap(({quality}) => quality.split('、'));
    // 一鍵上傳用的是另一個頻道時，同步專用的頻道還是要有這支影片。
    const labels = {...LABELS, youtube: channelLabel(this.settings.youtubeChannel, this.channelName)};
    return ALL.filter(name => names.includes(labels[name]) && (name !== 'odysee' || this.settings.odyseeChannel === this.mainChannel));
  }

  /** 補上傳時沒有換成功的 YouTube 封面，圖從雲端硬碟讀。YouTube 嫌封面換得太頻繁（uploadRateLimitExceeded）時只是暫時的，和每天的額度無關：影片照傳，封面隔一小時再補。 */
  async dress(video, state) {
    if (!state?.id || !state.bare || !this.targets.includes('youtube') || this.state.pauses.youtube || this.state.coversAt > Date.now()) return;
    const {cover} = await openDetails(this.env, this.id, video.videoId).catch(error => { console.error('cover not read', video.videoId, error); return {}; });
    const result = cover ? await this.env.YOUTUBE.setThumbnail({videoId: state.id, ...cover, ...this.channel}).catch(error => ({ok: false, error: String(error?.message)})) : {ok: cover === null, error: '讀不到封面'};
    if (result.ok) return void delete state.bare;
    console.error('cover not set', video.videoId, result.status, result.error);
    if (/uploadRateLimit|too many thumbnails/i.test(result.error)) this.state.coversAt = Date.now() + HOUR;
    else if (/quota|rateLimit/i.test(result.error)) this.state.pauses.youtube = {until: nextQuotaReset(), reason: 'YouTube API 今天的額度已用完，明天自動繼續'};
    else state.filing = (state.filing || 0) + 1;
  }

  // ---------- 播放清單 ----------

  async file(video, done, lists) {
    for (const list of lists) {
      const playlist = {title: listTitle(this.settings, list), privacy: this.settings.privacy};
      for (const name of this.targets) {
        const state = done[name];
        if (!state?.id || state.lists?.includes(list.listId) || this.state.pauses[name]) continue;
        try {
          if (name === 'youtube') await this.fileYouTube(list, playlist, state, video);
          else if (state.note && !REFILE.includes(name)) continue; // 上傳時已經試過，平台不接受
          else await addToPlaylist(this.env, name, state.id, playlist, this.settings.privacy, {channelId: this.settings.odyseeChannel});
          state.lists = [...state.lists || [], list.listId];
          if (REFILE.includes(name)) delete state.note;
        } catch (error) {
          console.error('sync playlist failed', name, error);
          if (REFILE.includes(name) && !this.state.pauses[name]) state.filing = (state.filing || 0) + 1;
          state.note = `沒有加入播放清單「${playlist.title}」`;
        }
      }
    }
    const {youtube} = done;
    if (!youtube?.id || !this.targets.includes('youtube') || this.state.pauses.youtube || !lists.every(({listId}) => youtube.lists?.includes(listId))) return;
    try {
      if (await this.leaveYouTube(youtube, lists)) delete youtube.note;
    } catch (error) {
      console.error('old playlist not left', video.videoId, error);
      if (!this.state.pauses.youtube) youtube.filing = (youtube.filing || 0) + 1;
      youtube.note = error.stuck;
    }
  }

  /** 改了分類以後，還留在哪些原本的播放清單裡。只看程式自己放進去的，擁有者手動放的不管。 */
  strays = (state, lists) => (state.lists || []).filter(id => !lists.some(({listId}) => listId === id));

  /** 每支影片只能屬於一個播放清單：放進新的以後，從原本的拿掉，影片不會刪。回傳有沒有拿掉。shelf 見 fileYouTube。 */
  async leaveYouTube(state, lists, {channel, playlists} = {channel: this.settings.youtubeChannel, playlists: this.playlists}) {
    const strays = this.strays(state, lists);
    if (!strays.length || !lists.length) return false;
    const {results} = await this.sql('SELECT * FROM downloadstarry_sync_lists WHERE sourceId = ? AND listId IN (SELECT value FROM json_each(?))', this.id, JSON.stringify([...strays, ...lists.map(({listId}) => listId)])).all();
    const find = list => playlists.find(({id}) => id === list.youtubeId) || playlists.find(({title}) => plain(title) === plain(listTitle(this.settings, list)));
    const stay = new Set(results.filter(({listId}) => !strays.includes(listId)).map(list => find(list)?.id));
    for (const list of results.filter(({listId}) => strays.includes(listId))) {
      const playlist = find(list);
      if (playlist && !stay.has(playlist.id)) {
        const result = await this.env.YOUTUBE.removeFromPlaylist({playlistId: playlist.id, videoId: state.id, channel});
        if (!result.ok) this.refused(result, `還留在原本的播放清單「${playlist.title}」`);
      }
    }
    state.lists = lists.map(({listId}) => listId);
    return true;
  }

  /** YouTube 不接受播放清單的操作：額度用完就先停，其餘交給呼叫端。 */
  refused(result, stuck = '') {
    if (/quota|rateLimit/i.test(result.error)) this.state.pauses.youtube = {until: nextQuotaReset(), reason: 'YouTube API 今天的額度已用完，明天自動繼續'};
    throw Object.assign(new Error(result.error), {status: result.status, stuck});
  }

  /** 剛建立的播放清單，YouTube 可能過一會兒才列出來，先補上，才不會再建一份。 */
  withNew(playlists, channel = this.settings.youtubeChannel) {
    this.state.made = (this.state.made || []).filter(({at}) => at > Date.now() - 30 * MINUTE);
    return [...playlists, ...this.state.made.filter(item => item.channel === channel && !playlists.some(({id}) => id === item.id))];
  }

  /** shelf 是影片所在的頻道和那個頻道的播放清單；again 是已經傳過的影片重新放，先查在不在裡面。 */
  async fileYouTube(list, playlist, state, video, {channel, playlists} = {channel: this.settings.youtubeChannel, playlists: this.playlists}, again = false) {
    const here = channel === this.settings.youtubeChannel;
    let id = here && playlists.some(item => item.id === list.youtubeId) ? list.youtubeId : '', fresh = false;
    // 原本的清單在 YouTube 上被刪掉了：重建時用現在的帳號名稱，不沿用當時的。
    const title = !id && list.youtubeId && list.title.endsWith(list.name) ? listTitle(this.settings, {...list, title: ''}) : playlist.title;
    id ||= playlists.find(item => plain(item.title) === plain(title))?.id;
    if (!id) {
      const made = await this.env.YOUTUBE.createPlaylist({...playlist, title, channel});
      if (!made.ok) this.refused(made);
      id = made.playlist.id;
      fresh = true;
      playlists.push(made.playlist);
      (this.state.made ||= []).push({...made.playlist, channel, at: Date.now()});
    }
    // 名稱在建立後固定下來：之後改前綴，不會再多建一份。
    if (here && id !== list.youtubeId) await this.sql('UPDATE downloadstarry_sync_lists SET youtubeId = ?, title = ? WHERE sourceId = ? AND listId = ?', id, title, this.id, list.listId).run();
    // 從新到舊補傳時放到最前面，清單裡就會是由舊到新，和微信的合集一樣。
    const result = await this.env.YOUTUBE.addToPlaylist({playlistId: id, videoId: state.id, first: again || this.settings.order === 'new' && !video.fresh, once: !fresh && (again || Boolean(state.before || state.filing)), channel});
    if (!result.ok) {
      if (/playlistNotFound/i.test(result.error)) this.state.made = this.state.made?.filter(item => item.id !== id);
      this.refused(result);
    }
    return playlists.find(item => item.id === id).title; // 擁有者可能在 YouTube 改過名稱
  }
}
