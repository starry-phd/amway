/**
 * 把一個視頻號帳號的影片全部同步到擁有者的平台，之後有新影片也自動上傳。
 *
 * 由排程（wrangler.jsonc 的 crons）每 5 分鐘呼叫 tick 一次，分兩段：
 *   1. 讀清單：合集 → 每個合集裡的影片 → 帳號的所有影片 → 比對 YouTube 已經上傳過的。每讀一頁就存進度。
 *   2. 上傳：一次一支，下載一次後同時傳到各平台，再放進對應的播放清單。
 * TikHub 依查詢次數收費，而清單每一頁都附上那一頁所有影片的下載網址，所以先用清單的網址，不夠新才重讀那一頁。
 * 影片可能已經傳上去卻沒收到回應時，不自動重傳：YouTube 會先查頻道，其他平台交給使用者確認。
 */
import {callContainer} from './container.js';
import {withDb} from './db.js';
import {addToPlaylist, publish} from './platforms.js';
import {applyPrivacy} from './privacy.js';
import {notify} from './push.js';
import {payer, reconcile} from './usage.js';
import * as tikhub from './tikhub.js';
import {channelLabel, publishedIn, uploadToYouTube} from './youtube.js';

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const ORIGIN = 'https://download.starry.phd'; // 只用來組成內部請求，不會真的連出去
export const ALL = ['youtube', 'gjw', 'odysee', 'gdrive'];
const LABELS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee', gdrive: 'Google 雲端硬碟'};
const REFILE = ['youtube', 'gjw', 'gdrive']; // 沒放進播放清單時可以再試的平台；Odysee 是規定不收
const FINDABLE = ['youtube', 'gdrive']; // 上傳中斷時，可以自己查有沒有傳上去的平台
const ROOM = 300 * 1024 * 1024; // 雲端硬碟剩不到這麼多就先不傳，免得每支影片都白白下載一次
const TRIES = 3;
export const DEFAULTS = {prefix: '微信安利君', privacy: 'unlisted', targets: ALL, youtubeChannel: '', odyseeChannel: '', perDay: 30, order: 'new', hours: 12, lists: true, loose: true, skipSeconds: 40};

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
/** 比對名稱時忽略空白、符號與大小寫：「微信安利君 紐崔萊」和「微信安利君｜紐崔萊」是同一份。 */
export const plain = title => String(title ?? '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '').toLowerCase();
export const listTitle = (settings, list) => (list.title || `${settings.prefix} ${list.name}`).trim().slice(0, 150);

/** YouTube 的額度在美國太平洋時間午夜重新計算。 */
export function nextQuotaReset(now = Date.now()) {
  const [hour, minute, second] = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit'})
    .format(now).split(':').map(Number);
  return now + DAY - (hour * 3600 + minute * 60 + second) * 1000 + 5 * MINUTE;
}

/** 太短的影片，長度剛好等於設定值也算；不知道長度的先留著，下載前量到了再決定。 */
export const short = ({skipSeconds}) => `(v.duration > 0 AND v.duration <= ${Number(skipSeconds) || 0})`;
/** 要同步的影片：夠長，而且至少屬於一個有勾選的合集；沒有合集的影片依設定。不分播放清單時就是全部。 */
export const included = settings => !settings.lists ? `NOT ${short(settings)}` : `NOT ${short(settings)} AND (EXISTS (
    SELECT 1 FROM downloadstarry_sync_members m JOIN downloadstarry_sync_lists l ON l.sourceId = m.sourceId AND l.listId = m.listId
    WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId AND l.enabled = 1)${settings.loose
    ? ' OR NOT EXISTS (SELECT 1 FROM downloadstarry_sync_members m WHERE m.sourceId = v.sourceId AND m.videoId = v.videoId)' : ''})`;

/** 同一時間只有一個執行在處理這個帳號。waiting 為 false 時，不管同步是不是正在等待（例如 TikHub 餘額不足）。 */
async function claim(env, id, lease, waiting = true, now = Date.now()) {
  const {results} = await withDb(env, db => db.prepare(`
    UPDATE downloadstarry_sync_sources SET leaseUntil = ? WHERE id = ? AND leaseUntil < ? AND holdUntil < ? RETURNING *
  `).bind(now + lease, id, now, waiting ? now : Number.MAX_SAFE_INTEGER).all());
  return results[0];
}

/** budget 是開始處理下一步的期限；正在上傳的那一支會做完。 */
export async function tick(env, ctx, {budget = 7 * MINUTE, lease = 15 * MINUTE, only = '', upload = true} = {}) {
  const deadline = Date.now() + budget;
  const [,, {results}] = await withDb(env, db => db.batch([
    db.prepare("UPDATE downloadstarry_sync_links SET link = '' WHERE link != '' AND linkAt < ?").bind(Date.now() - tikhub.KEEP_LINKS),
    db.prepare('DELETE FROM downloadstarry_original_links WHERE savedAt < ?').bind(Date.now() - tikhub.KEEP_LINKS),
    db.prepare(`SELECT s.id, s.status, c.sourceId IS NOT NULL AS changing FROM downloadstarry_sync_sources s LEFT JOIN downloadstarry_sync_changes c ON c.sourceId = s.id AND c.doneAt = 0
      WHERE s.status != 'paused' OR c.sourceId IS NOT NULL ORDER BY s.createdAt`),
  ]));
  for (const {id, status, changing} of results) {
    if (only && id !== only) continue;
    const locked = changing && await claim(env, id, lease, false);
    if (locked) {
      await applyPrivacy(env, ctx, locked, deadline, nextQuotaReset).catch(error => console.error('privacy change failed', error));
      await env.STARRY_ID_DB.prepare('UPDATE downloadstarry_sync_sources SET leaseUntil = 0 WHERE id = ?').bind(id).run();
    }
    if (status === 'paused') continue;
    const row = await claim(env, id, lease);
    if (row) await new Run(env, ctx, row, deadline).start(upload);
  }
}

class Run {
  constructor(env, ctx, row, deadline) {
    Object.assign(this, {env, ctx, row, deadline, id: row.id, settings: {...DEFAULTS, ...JSON.parse(row.settings)}, state: JSON.parse(row.state)});
  }

  sql(text, ...values) { return this.env.STARRY_ID_DB.prepare(text).bind(...values); }
  /** 整個帳號讀完以後，再讀清單都算是檢查有沒有新影片。 */
  pay(kind) {
    this.paid = true;
    return payer(this.env, this.key, kind !== 'links' && this.state.listed ? 'check' : kind, this.id);
  }
  /** 目前選的 YouTube 頻道已經比對過有哪些影片。matched 是比對過的頻道；true 是主要頻道。 */
  get matched() { return this.state.matched === (this.settings.youtubeChannel || true); }
  /** 同步要用的 YouTube 頻道，沒有指定就是主要頻道。 */
  get channel() { return {channel: this.settings.youtubeChannel}; }
  /** 記下影片傳到哪個頻道：以後換了頻道，還是找得到原本的影片。主要頻道不記。 */
  get where() { return this.settings.youtubeChannel ? this.channel : {}; }
  get late() { return Date.now() >= this.deadline; }

  /** 使用者可能在同步途中暫停、刪除或改了設定。 */
  async refresh() {
    const row = await this.sql('SELECT status, settings FROM downloadstarry_sync_sources WHERE id = ?', this.id).first();
    if (row) this.settings = {...DEFAULTS, ...JSON.parse(row.settings)};
    return row?.status === 'active';
  }

  async start(upload) {
    let error = '', hold = 0;
    try {
      this.key = await this.env.PLATFORMS.tikhubKey();
      if (!this.key) throw new tikhub.TikhubError(401, '還沒有設定 TikHub 金鑰');
      await this.readLists();
      if (upload) await this.uploadAll();
    } catch (problem) {
      const known = problem instanceof tikhub.TikhubError;
      if (!known) console.error('sync failed', problem);
      error = known ? problem.message : '同步時發生問題，稍後會自動再試';
      hold = Date.now() + (problem.wait || (known && [401, 402, 403].includes(problem.status) ? 6 * HOUR : 20 * MINUTE));
    }
    await this.sql('UPDATE downloadstarry_sync_sources SET state = ?, error = ?, holdUntil = ?, leaseUntil = 0 WHERE id = ?', JSON.stringify(this.state), error, hold, this.id).run();
    if (this.paid) await reconcile(this.env, this.key).catch(problem => console.error('usage not reconciled', problem));
  }

  saveState() { return this.sql('UPDATE downloadstarry_sync_sources SET state = ? WHERE id = ?', JSON.stringify(this.state), this.id).run(); }

  // ---------- 1. 讀清單 ----------

  async readLists() {
    if (!this.state.phase) {
      // 剛加入（new）的帳號只先讀一次清單，等使用者按開始。
      const unfinished = this.state.indexed && !this.state.listed; // 帳號的影片還沒有從頭到尾讀過一次
      if (!unfinished && (this.row.nextAt > Date.now() || (this.row.status === 'new' && this.state.indexed))) return;
      // 之後的檢查先看帳號最新的影片：先讀合集的話，會分不出帳號裡還有哪些是新的。
      Object.assign(this.state, {phase: this.state.indexed || !this.settings.lists ? 'all' : 'collections', buffer: '', pages: 0});
    }
    const steps = {collections: this.readCollections, walk: this.readCollectionPage, all: this.readAccountPage, match: this.matchYouTube};
    while (this.state.phase && !this.late) {
      await steps[this.state.phase].call(this);
      await this.saveState();
    }
    if (this.state.phase) return;
    this.state.indexed = true;
    const now = Date.now();
    await this.sql('UPDATE downloadstarry_sync_sources SET state = ?, checkedAt = ?, nextAt = ? WHERE id = ?', JSON.stringify(this.state), now, now + this.settings.hours * HOUR, this.id).run();
  }

  async readCollections() {
    this.state.listedAt = Date.now();
    const found = await tikhub.collections(this.pay('lists'), this.row.username);
    const {results} = await this.sql('SELECT listId, seen, cursor FROM downloadstarry_sync_lists WHERE sourceId = ?', this.id).all();
    const known = new Map(results.map(list => [list.listId, list]));
    if (found.length) {
      const names = await this.convert(found.map(({topic}) => topic));
      await this.env.STARRY_ID_DB.batch(found.map(({id, topic, type, total}, position) => this.sql(`
        INSERT INTO downloadstarry_sync_lists (sourceId, listId, topic, topicType, name, total, position) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(sourceId, listId) DO UPDATE SET topic = excluded.topic, name = excluded.name, total = excluded.total, position = excluded.position
      `, this.id, id, topic, type, names[position], total, position)));
      // 第一次讀清單不算新的；之後對方多開了合集就通知使用者。
      const added = known.size ? names.filter((_name, position) => !known.has(found[position].id)).map(name => listTitle(this.settings, {name})) : [];
      if (added.length) {
        this.state.news = [...this.state.news || [], ...added.map(title => ({title, at: Date.now()}))].slice(-10);
        this.ctx.waitUntil(notify(this.env, 's.userId = ?', this.row.userId, {
          title: `繁星捕手｜「${this.row.name}」有新的播放清單`, body: `${added.join('、')}。影片會自動放進去，不必設定。`.slice(0, 700), url: '/settings#sync',
        }).catch(error => console.error('new list not announced', error)));
      }
    }
    // 只重讀數量有變的合集；seen 是上次讀完時的數量。
    this.state.queue = found.filter(({id, total}) => total !== (known.get(id)?.seen || 0))
      .map(list => ({...list, buffer: '', tail: known.get(list.id)?.cursor || '', mode: known.get(list.id)?.seen ? 'check' : 'full', pages: 0}));
    this.state.phase = 'walk';
  }

  /** 合集名稱轉成繁體；影音服務暫時連不上時先用原名，下次檢查會更新。 */
  async convert(texts) {
    try {
      const response = await this.container('/api/convert', {texts});
      const {texts: converted} = await response.json();
      if (response.ok && converted.length === texts.length) return converted;
    } catch (error) { console.error('names not converted', error); }
    return texts;
  }

  async readCollectionPage() {
    const item = this.state.queue[0];
    if (!item) {
      Object.assign(this.state, {phase: this.state.indexed ? '' : 'all', buffer: '', pages: 0, queue: undefined});
      return;
    }
    let page;
    try { page = await tikhub.collectionPage(this.pay('lists'), this.row, item, item.buffer); } catch (error) {
      item.fails = (item.fails || 0) + 1;
      if (tikhub.isAccountError(error) || item.fails < TRIES) throw error;
      this.state.queue.shift(); // 這個合集一直讀不到，先讀其他的，下次檢查再試
      return;
    }
    const {videos, next} = page;
    await this.keepLinks(videos);
    const added = (await this.addVideos(videos, item.id)).length;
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
    if (!videos.length && whole && !(pass.total && pass.read >= pass.total) && ++pass.empty < TRIES) return;
    await this.keepLinks(videos, buffer);
    const added = await this.addVideos(videos);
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
    const lists = this.settings.lists && (this.state.found || !(this.state.listedAt > Date.now() - 7 * DAY));
    Object.assign(this.state, {phase: whole ? 'match' : lists ? 'collections' : '', buffer: '', pages: 0, found: undefined, pass: undefined});
  }

  /** 回傳這一頁第一次看到的影片編號（listId 有值時，指第一次出現在這個合集）。 */
  async addVideos(videos, listId = '') {
    if (!videos.length) return [];
    const db = this.env.STARRY_ID_DB, now = Date.now();
    const added = await db.batch(videos.map(video => this.sql(`
      INSERT INTO downloadstarry_sync_videos (sourceId, videoId, nonce, title, publishedAt, duration, fresh, status, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sourceId, videoId) DO NOTHING RETURNING videoId
    `, this.id, video.id, video.nonce, video.title, video.publishedAt, video.duration, Number(Boolean(this.state.listed)), video.isVideo ? 'waiting' : 'skipped', now)));
    // 讀到創作者填的標題就換上；已經上傳的保留當時用的標題。
    const named = videos.filter(video => video.name);
    if (named.length) await db.batch(named.map(video => this.sql("UPDATE downloadstarry_sync_videos SET title = ? WHERE sourceId = ? AND videoId = ? AND status = 'waiting' AND title <> ?", video.name, this.id, video.id, video.name)));
    if (!listId) return added.flatMap(({results}) => results.map(row => row.videoId));
    const joined = await db.batch(videos.map(video => this.sql(`
      INSERT INTO downloadstarry_sync_members (sourceId, listId, videoId) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING videoId
    `, this.id, listId, video.id)));
    const fresh = joined.flatMap(({results}) => results.map(row => row.videoId));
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

  /** 認出之前手動上傳過的影片，避免重複上傳。 */
  async matchYouTube() {
    if (!this.state.buffer) this.state.matching = this.settings.youtubeChannel; // 中途換頻道時，先把這個頻道比對完再重來
    const channel = this.state.matching || '';
    if (!this.state.buffer && !(await this.env.YOUTUBE.status({channel})).connected) {
      this.state.phase = '';
      return;
    }
    const {items, next} = await this.env.YOUTUBE.listUploads({pageToken: this.state.buffer || '', channel});
    const matched = items.map(item => ({...item, time: publishedIn(item.description)}));
    const shared = await this.sharedTimes();
    const timed = matched.filter(({time}) => time && !shared.has(time));
    if (timed.length) {
      await this.env.STARRY_ID_DB.batch(timed.map(({id, time}) => this.sql(`
        UPDATE downloadstarry_sync_videos SET done = json_set(done, '$.youtube', json(?)) WHERE sourceId = ? AND publishedAt = ? AND json_extract(done, '$.youtube') IS NULL
      `, JSON.stringify({id, lists: [], before: true, ...(channel && {channel})}), this.id, time)));
    }
    // 更早以前上傳的說明裡沒有發布時間，處理到同名影片時再比對。
    this.state.titles = {...this.state.titles, ...Object.fromEntries(matched.filter(({time, title}) => (!time || shared.has(time)) && plain(title).length > 3).map(({id, title}) => [plain(title), id]))};
    this.state.buffer = next;
    this.state.pages += 1;
    if (!next || this.state.pages >= 100 || Object.keys(this.state.titles).length > 1000) Object.assign(this.state, {phase: '', buffer: '', pages: 0, matched: channel || true, matching: undefined});
  }

  // ---------- 2. 上傳 ----------

  async uploadAll() {
    if (this.row.status !== 'active' || this.state.phase || !this.state.indexed) return;
    await this.recover();
    for (const [name, {until}] of Object.entries(this.state.pauses ||= {})) if (until <= Date.now()) delete this.state.pauses[name];
    if (this.state.connectedAt > Date.now() - HOUR && !await this.next()) return;
    await this.connect();
    if (this.targets.includes('youtube') && !this.matched) {
      // YouTube 是後來才連接的，或換了頻道：下一輪先比對頻道，再開始上傳。在原本的頻道認出來的影片，新頻道不一定有。
      if (this.state.matched) {
        await this.sql(`UPDATE downloadstarry_sync_videos SET done = json_remove(done, '$.youtube'), nextAt = 0, status = CASE status WHEN 'done' THEN 'waiting' ELSE status END
          WHERE sourceId = ? AND json_extract(done, '$.youtube.before')`, this.id).run();
      }
      Object.assign(this.state, {phase: 'match', buffer: '', pages: 0, titles: {}, matched: undefined});
      return;
    }
    // 一支影片下載一次就同時傳到所有平台，所以 YouTube 額度用完時整個停下來等，不分開補傳。
    while (!this.late && !(this.targets.includes('youtube') && this.state.pauses.youtube) && await this.refresh() && (this.matched || !this.targets.includes('youtube'))) {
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
        if (state.sending && !FINDABLE.includes(name)) states[name] = {error: `上傳到${LABELS[name]}時中斷了，請先確認影片是否已出現，沒有再按重試`, final: true};
      }
      await this.sql("UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0, done = ? WHERE sourceId = ? AND videoId = ?", JSON.stringify(states), this.id, videoId).run();
    }
  }

  async connect() {
    const [youtube, others] = await Promise.all([this.env.YOUTUBE.status(this.channel), this.env.PLATFORMS.status()]);
    if (youtube.connected && !youtube.complete) throw new Error('playlists unavailable'); // 不能當成沒有清單，否則會重複建立
    this.playlists = youtube.playlists;
    this.channelName = youtube.channelName;
    this.mainChannel = others.odysee?.channel;
    // 乾淨世界沒有播放清單權限時先不傳：傳上去卻進不了清單，之後還得一支一支手動加。
    // Odysee 一定要先指定頻道：發布會寫進區塊鏈，傳到別的頻道很難收拾。
    this.targets = this.settings.targets.filter(name => name === 'youtube' ? youtube.connected
      : others[name]?.connected && others[name].playlists !== false && (name !== 'odysee' || this.settings.odyseeChannel));
    if (this.targets.includes('gdrive') && others.gdrive.free !== null && others.gdrive.free < ROOM) {
      this.state.pauses.gdrive ||= {until: Date.now() + 6 * HOUR, reason: '空間不夠了，請清出空間或升級容量'};
    }
    // 之後才連接的平台，補傳已經處理過的影片。
    const added = this.targets.filter(name => this.state.connected && !this.state.connected.includes(name));
    for (const name of added) {
      await this.sql(`UPDATE downloadstarry_sync_videos SET status = 'waiting', nextAt = 0 WHERE sourceId = ? AND status = 'done' AND json_extract(done, '$.${name}') IS NULL`, this.id).run();
    }
    Object.assign(this.state, {connected: this.targets, connectedAt: Date.now()});
    if (!this.targets.length) throw new tikhub.TikhubError(0, '選擇的平台都還不能上傳，請先連接平台、選好 Odysee 頻道');
  }

  /** 新發布的影片優先，而且不受每天上限限制。 */
  async next(now = Date.now()) {
    const {used} = await this.sql('SELECT COUNT(*) AS used FROM downloadstarry_sync_videos WHERE sourceId = ? AND fresh = 0 AND uploadedAt > ?', this.id, now - DAY).first();
    return this.sql(`
      SELECT v.* FROM downloadstarry_sync_videos v
      WHERE v.sourceId = ? AND v.status = 'waiting' AND v.nextAt <= ? ${this.settings.perDay && used >= this.settings.perDay ? 'AND v.fresh = 1' : ''} AND ${included(this.settings)}
      ORDER BY v.fresh DESC, v.publishedAt ${this.settings.order === 'old' ? 'ASC' : 'DESC'}, v.videoId LIMIT 1
    `, this.id, now).first();
  }

  container(path, body, method = 'POST') {
    return callContainer(new Request(ORIGIN + path, method === 'GET' ? {} : {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}), this.env);
  }

  update(video, fields) {
    Object.assign(video, fields);
    const names = Object.keys(fields);
    return this.sql(`UPDATE downloadstarry_sync_videos SET ${names.map(name => `${name} = ?`).join(', ')}, updatedAt = ? WHERE sourceId = ? AND videoId = ?`,
      ...names.map(name => fields[name]), Date.now(), this.id, video.videoId).run();
  }

  async process(video) {
    const done = JSON.parse(video.done);
    const {results: lists} = !this.settings.lists ? {results: []} : await this.sql(`
      SELECT l.* FROM downloadstarry_sync_lists l JOIN downloadstarry_sync_members m ON m.sourceId = l.sourceId AND m.listId = l.listId
      WHERE m.sourceId = ? AND m.videoId = ? AND l.enabled = 1 ORDER BY l.position
    `, this.id, video.videoId).all();

    if (done.youtube?.sending) {
      const id = await this.findUpload(video), tries = (done.youtube.tries || 0) + 1;
      done.youtube = id ? {id, url: `https://youtu.be/${id}`, lists: [], ...this.where} : {error: '上傳一直中斷', tries, final: tries >= TRIES};
    }
    // 雲端硬碟在上傳前會先找有沒有同一支影片，所以直接再試就好。
    if (done.gdrive?.sending) {
      const tries = (done.gdrive.tries || 0) + 1;
      done.gdrive = {error: '上傳一直中斷', tries, final: tries >= TRIES};
    }
    const open = name => !done[name] || done[name].sending || (done[name].error && !done[name].final);
    const wanted = this.targets.filter(name => open(name) && !this.state.pauses[name]);
    try {
      if (wanted.length) {
        await this.upload(video, done, wanted, lists);
        if (wanted.some(name => done[name] && !done[name].error && !done[name].sending)) this.stumbles = 0;
      }
      if (video.status === 'skipped' || video.short) return;
      await this.file(video, done, lists);
    } catch (error) {
      if (tikhub.isAccountError(error)) {
        await this.update(video, {status: 'waiting'});
        throw error;
      }
      const tries = video.tries + 1, outage = error instanceof tikhub.TikhubError;
      if (!error.expected && !outage) console.error('sync video failed', video.videoId, error);
      await this.update(video, {
        status: tries >= TRIES ? 'failed' : 'waiting', tries, error: error.expected || outage ? error.message : '處理時發生問題', done: JSON.stringify(done), nextAt: Date.now() + 30 * MINUTE * 2 ** tries,
      });
      if (outage && !(error.status >= 400 && error.status < 500)) throw error; // TikHub 可能整個壞了，別讓每支影片都算失敗
      return this.stumble(video.error);
    }

    const left = this.targets.filter(open);
    const problems = Object.entries(done).filter(([, state]) => state.error).map(([name, state]) => `${LABELS[name]}：${state.error}`);
    // 影片傳好了，但額度剛好用完或暫時出錯，還沒放進清單。
    const unfiled = REFILE.filter(name => this.targets.includes(name) && done[name]?.id && (this.state.pauses[name] || (done[name].filing || 0) < TRIES)
      && lists.some(({listId}) => !done[name].lists?.includes(listId)));
    const until = Math.max(...[...left, ...unfiled].map(name => this.state.pauses[name]?.until || 0), 0);
    const again = left.length || unfiled.length;
    await this.update(video, {
      status: again ? 'waiting' : problems.length ? 'failed' : 'done', error: problems.join('；'), done: JSON.stringify(done),
      nextAt: again ? until || Date.now() + (done.youtube?.sending ? 10 : 30) * MINUTE : 0,
    });
    // 每個平台都失敗，而且不是額度或授權的問題（那些會另外暫停）。
    if (wanted.length && wanted.every(name => done[name]?.error || done[name]?.sending)) this.stumble(video.error || '上傳中斷');
  }

  /** 連續失敗通常是哪裡壞了，不是影片的問題：停下來等，免得每支都花一次查詢費。 */
  stumble(message) {
    this.stumbles = (this.stumbles || 0) + 1;
    if (this.stumbles >= TRIES) throw new tikhub.TikhubError(0, `連續 ${TRIES} 支影片失敗，先停下來等一下：${message}`, 3 * HOUR);
  }

  /** page 是帳號清單的翻頁位置（第一頁是空字串），過期後可以只重讀那一頁；合集與單支查詢沒有。 */
  async keepLinks(videos, page = null) {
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
      INSERT INTO downloadstarry_sync_links (sourceId, videoId, page, link, linkAt) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(sourceId, videoId) DO UPDATE SET page = COALESCE(excluded.page, page), link = excluded.link, linkAt = excluded.linkAt
    `, this.id, id, page, link, Date.now())));
  }

  /** 重讀這支影片所在的那一頁清單，同一頁其他影片的網址也一起更新。拿不到時回傳 undefined，改成單獨查這一支。 */
  async pageLink(video, saved) {
    // 連續找不到，表示翻頁位置已經失效，再試只是多花錢。
    if (typeof saved?.page !== 'string' || this.state.misses >= TRIES) return;
    let link;
    try {
      const {videos} = await tikhub.accountPage(this.pay('links'), this.row, saved.page);
      await this.keepLinks(videos, saved.page);
      link = videos.find(({id}) => id === video.videoId)?.link;
    } catch (error) {
      if (tikhub.isAccountError(error) || !(error.status >= 400 && error.status < 500)) throw error;
    }
    this.state.misses = link ? 0 : (this.state.misses || 0) + 1;
    return link;
  }

  async upload(video, done, wanted, lists) {
    const fail = message => Object.assign(new Error(message), {expected: true});
    const read = async url => {
      const response = await this.container('/api/info', {url});
      return {ok: response.ok, ...await response.json()};
    };
    // 之前清單附上的網址還能用就不必付費；失效了先重讀那一頁，最後才單獨查這一支。
    const saved = await this.sql('SELECT page, link FROM downloadstarry_sync_links WHERE sourceId = ? AND videoId = ?', this.id, video.videoId).first();
    let link = saved?.link, info = link && await read(link);
    if (!info?.ok && (link = await this.pageLink(video, saved))) {
      info = await read(link);
      if (!info.ok) throw fail(info.error || '無法解析影片');
    }
    if (!info?.ok) {
      const detail = await tikhub.videoDetail(this.pay('links'), {id: video.videoId, nonce: video.nonce, publishedAt: video.publishedAt, author: this.row.name});
      if (!detail) throw fail('查不到這支影片，可能已經被原帳號刪除');
      if (!detail.isVideo) return this.update(video, {status: 'skipped', error: '這是圖文，不是影片'});
      if (!detail.link) throw fail('TikHub 沒有提供下載網址');
      info = await read(link = detail.link);
      if (!info.ok) throw fail(info.error || '無法解析影片');
      await this.keepLinks([detail]);
    }
    if (!video.duration && info.duration) await this.update(video, {duration: Math.round(info.duration)});
    video.short = video.duration > 0 && video.duration <= this.settings.skipSeconds;
    if (video.short) return;
    const draft = info.youtube;
    await this.update(video, {title: draft.title || video.title, status: 'working'});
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

    const job = await this.job({url: link, kind: 'video', wait_minutes: 3});
    if (job.status !== 'finished') {
      await this.sql("UPDATE downloadstarry_sync_links SET link = '' WHERE sourceId = ? AND videoId = ?", this.id, video.videoId).run(); // 可能是網址失效，下次換新的
      throw fail(job.error || '下載失敗');
    }
    const cover = info.thumbnail && await this.job({url: link, kind: 'youtube-cover'}).catch(() => null);
    const body = {
      jobId: job.id, coverJobId: cover?.status === 'finished' ? cover.id : '', title: draft.title, description: [draft.caption, draft.notes].filter(Boolean).join('\n\n'),
      tags: draft.tags, recordingDate: draft.recording_date, privacy: this.settings.privacy, patience: 5 * MINUTE, folder: this.settings.prefix, key: video.videoId,
      playlists: lists.map(list => ({title: listTitle(this.settings, list), privacy: this.settings.privacy})),
    };
    const tries = Object.fromEntries(wanted.map(name => [name, done[name]?.tries || 0]));
    for (const name of wanted) done[name] = {sending: Date.now(), tries: tries[name]};
    await this.update(video, {done: JSON.stringify(done)});
    await Promise.all(wanted.map(async name => {
      // 不公開的影片進不了 Odysee 的清單，不必每一支都提醒。
      const result = await this.send(name, {...body, ...(name === 'youtube' && {channelId: this.settings.youtubeChannel}), ...(name === 'odysee' && {channelId: this.settings.odyseeChannel, ...(body.privacy !== 'public' && {playlists: []})})});
      if (result.type === 'done') {
        done[name] = {id: result.videoId || result.id || '', url: name === 'youtube' ? `https://youtu.be/${result.videoId}` : result.url || '',
          lists: result.playlist ? lists.map(({listId}) => listId) : [], privacy: name === 'gdrive' ? 'private' : body.privacy, ...(name === 'youtube' && this.where), ...(result.playlistNote && {note: result.playlistNote})};
      } else if (result.code === 'check') {
        // 可以自己查有沒有傳上去的，下次再確認；其他平台交給使用者。
        if (!FINDABLE.includes(name)) done[name] = {error: result.error, final: true};
      } else if (result.code) {
        const until = result.code === 'limit' ? name === 'youtube' ? nextQuotaReset() : Date.now() + 3 * HOUR : Date.now() + 6 * HOUR;
        this.state.pauses[name] = {until, reason: result.error};
        delete done[name];
      } else {
        done[name] = {error: result.error, tries: tries[name] + 1, ...(tries[name] + 1 >= TRIES && {final: true})};
      }
    }));
    if (wanted.some(name => done[name]?.id)) await this.update(video, {uploadedAt: Date.now(), done: JSON.stringify(done)});
  }

  async job(request) {
    let response = await this.container('/api/jobs', request);
    let job = await response.json();
    for (const until = Date.now() + 6 * MINUTE; response.ok && !['finished', 'error', 'cancelled'].includes(job.status); job = await response.json()) {
      if (Date.now() > until) return {status: 'error', error: '下載太久，稍後會自動再試'};
      await pause(this.env.POLL_MS || 2000);
      response = await this.container(`/api/jobs/${job.id}`, null, 'GET');
    }
    return response.ok ? job : {status: 'error', error: job.error};
  }

  /** 使用和網頁「一鍵上傳」相同的上傳程式，讀到最後一行就是結果。 */
  async send(name, body) {
    try {
      const request = new Request(`${ORIGIN}/api/${name === 'youtube' ? 'youtube' : `publish/${name}`}`, {method: 'POST', body: JSON.stringify(body)});
      const response = name === 'youtube' ? await uploadToYouTube(request, this.env, this.ctx) : await publish(request, this.env, this.ctx, name);
      const text = await response.text();
      const last = JSON.parse(text.trim().split('\n').at(-1));
      return last.type ? last : {type: 'error', error: last.error || `${LABELS[name]}上傳失敗`};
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
          else await addToPlaylist(this.env, name, state.id, playlist, this.settings.privacy, {channelId: this.settings.odyseeChannel, folder: this.settings.prefix});
          state.lists = [...state.lists || [], list.listId];
          if (REFILE.includes(name)) delete state.note;
        } catch (error) {
          console.error('sync playlist failed', name, error);
          if (REFILE.includes(name) && !this.state.pauses[name]) state.filing = (state.filing || 0) + 1;
          state.note = `沒有加入播放清單「${playlist.title}」`;
        }
      }
    }
  }

  async fileYouTube(list, playlist, state, video) {
    let id = this.playlists.some(item => item.id === list.youtubeId) ? list.youtubeId : this.playlists.find(item => plain(item.title) === plain(playlist.title))?.id;
    const refuse = result => {
      if (/quota|rateLimit/i.test(result.error)) this.state.pauses.youtube = {until: nextQuotaReset(), reason: 'YouTube API 今天的額度已用完，明天自動繼續'};
      throw new Error(result.error);
    };
    if (!id) {
      const made = await this.env.YOUTUBE.createPlaylist({...playlist, ...this.channel});
      if (!made.ok) refuse(made);
      id = made.playlist.id;
      this.playlists.push(made.playlist);
    }
    // 名稱在建立後固定下來：之後改前綴，不會再多建一份。
    if (id !== list.youtubeId) await this.sql('UPDATE downloadstarry_sync_lists SET youtubeId = ?, title = ? WHERE sourceId = ? AND listId = ?', id, playlist.title, this.id, list.listId).run();
    // 從新到舊補傳時放到最前面，清單裡就會是由舊到新，和微信的合集一樣。
    const result = await this.env.YOUTUBE.addToPlaylist({playlistId: id, videoId: state.id, first: this.settings.order === 'new' && !video.fresh, once: Boolean(state.before || state.filing), ...this.channel});
    if (!result.ok) refuse(result);
  }
}
