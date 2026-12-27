/** 本站使用的資料表。沿用既有名稱與欄位，會員原有的紀錄、收藏與回報都還在。 */

const TABLES = [
  `CREATE TABLE IF NOT EXISTS downloadstarry_sessions (
    tokenHash TEXT PRIMARY KEY, userId TEXT NOT NULL, expiresAt INTEGER NOT NULL, createdAt INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_video_details (
    userId TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, publishedAt TEXT NOT NULL DEFAULT '', data TEXT NOT NULL,
    createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, PRIMARY KEY (userId, url))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_pinned_playlists (
    userId TEXT NOT NULL, playlistId TEXT NOT NULL, createdAt INTEGER NOT NULL, PRIMARY KEY (userId, playlistId))`,
  // 視頻號帳號自動同步（worker/sync.js）：帳號、合集、合集裡有哪些影片、每支影片在各平台的結果。
  `CREATE TABLE IF NOT EXISTS downloadstarry_preferences (
    userId TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (userId, name))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_sources (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, channelId TEXT NOT NULL, username TEXT NOT NULL, name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'paused', settings TEXT NOT NULL, state TEXT NOT NULL DEFAULT '{}', error TEXT NOT NULL DEFAULT '',
    checkedAt INTEGER NOT NULL DEFAULT 0, nextAt INTEGER NOT NULL DEFAULT 0, holdUntil INTEGER NOT NULL DEFAULT 0, leaseUntil INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL, UNIQUE (userId, channelId))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_lists (
    sourceId TEXT NOT NULL, listId TEXT NOT NULL, topic TEXT NOT NULL, topicType INTEGER NOT NULL DEFAULT 16, name TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
    total INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, cursor TEXT NOT NULL DEFAULT '', youtubeId TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (sourceId, listId))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_members (
    sourceId TEXT NOT NULL, listId TEXT NOT NULL, videoId TEXT NOT NULL, PRIMARY KEY (sourceId, listId, videoId))`,
  'CREATE INDEX IF NOT EXISTS downloadstarry_sync_members_video ON downloadstarry_sync_members(sourceId, videoId)',
  // 擁有者自己分類的影片（worker/sort.js）；微信分好、沒有改放過的不在這裡。filed 是雲端硬碟的檔案搬好了沒，gone 是移出分類、等檔案搬回去。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_sorted (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, listId TEXT NOT NULL, at INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0, filed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (sourceId, videoId, listId)) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS downloadstarry_sync_sorted_filed ON downloadstarry_sync_sorted(sourceId, filed)',
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_videos (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, nonce TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', best INTEGER NOT NULL DEFAULT 0, publishedAt INTEGER NOT NULL DEFAULT 0,
    duration INTEGER NOT NULL DEFAULT 0, fresh INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'waiting', done TEXT NOT NULL DEFAULT '{}', error TEXT NOT NULL DEFAULT '', tries INTEGER NOT NULL DEFAULT 0,
    nextAt INTEGER NOT NULL DEFAULT 0, uploadedAt INTEGER NOT NULL DEFAULT 0, updatedAt INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (sourceId, videoId))`,
  'CREATE INDEX IF NOT EXISTS downloadstarry_sync_videos_next ON downloadstarry_sync_videos(sourceId, status, nextAt)',
  // 單次同步選了哪些影片（worker/once.js），下一次按的時候換掉。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_turns (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, PRIMARY KEY (sourceId, videoId)) WITHOUT ROWID`,
  // 單支影片向 TikHub 查到的下載網址，重貼同一支時先試這個，就不必再付費。
  `CREATE TABLE IF NOT EXISTS downloadstarry_original_links (
    userId TEXT NOT NULL, url TEXT NOT NULL, publishedAt TEXT NOT NULL DEFAULT '', channel TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL, savedAt INTEGER NOT NULL, PRIMARY KEY (userId, url))`,
  // 清單查詢附上的下載網址，太舊就清空。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_links (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', linkAt INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (sourceId, videoId))`,
  // 雲端硬碟裡的備份（worker/backup.js）：影片與封面的檔案編號，以及上傳要用的標題與說明。fileId 空白是還沒存成；size 是檔案大小（-1 是硬碟裡找不到），用來核對是不是最高畫質。
  // dataId 是同名的資料檔（worker/record.js），recordedAt 是什麼時候寫的，0 是還沒寫或內容要更新。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_files (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, fileId TEXT NOT NULL DEFAULT '', coverId TEXT NOT NULL DEFAULT '', draft TEXT NOT NULL DEFAULT '{}',
    tries INTEGER NOT NULL DEFAULT 0, savedAt INTEGER NOT NULL DEFAULT 0,
    size INTEGER NOT NULL DEFAULT 0, width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0,
    dataId TEXT NOT NULL DEFAULT '', recordedAt INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (sourceId, videoId))`,
  // 微信回傳的完整資料（已去掉下載授權與金鑰），長期保存：以後要用別的欄位時直接讀這裡，不必再付費查詢。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_raw (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, data TEXT NOT NULL, savedAt INTEGER NOT NULL, PRIMARY KEY (sourceId, videoId))`,
  // 重複的影片（worker/repeats.js）。marks：每一種檔案指紋或說明，第一份是哪一支；repeats：和第一份重複的影片，exact 是檔案完全相同。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_marks (
    userId TEXT NOT NULL, mark TEXT NOT NULL, sourceId TEXT NOT NULL, videoId TEXT NOT NULL, PRIMARY KEY (userId, mark)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_repeats (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, exact INTEGER NOT NULL, ofSource TEXT NOT NULL, ofVideo TEXT NOT NULL, PRIMARY KEY (sourceId, videoId)) WITHOUT ROWID`,
  // 重複的影片只傳一支（worker/overview.js）。spares：不傳的那幾支；picks：擁有者自己選的，only 只傳這支、all 這一組都傳。
  'CREATE TABLE IF NOT EXISTS downloadstarry_sync_spares (sourceId TEXT NOT NULL, videoId TEXT NOT NULL, PRIMARY KEY (sourceId, videoId)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS downloadstarry_sync_picks (sourceId TEXT NOT NULL, videoId TEXT NOT NULL, mode TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (sourceId, videoId)) WITHOUT ROWID',
  // 視頻號分享連結（https://weixin.qq.com/sph/…），一支付費取得一次就一直留著；url 是空字串表示微信不給。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_shares (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY (sourceId, videoId)) WITHOUT ROWID`,
  // 把帳號的影片全部改成私人（hide）或恢復（restore）的進度，見 worker/privacy.js；doneAt 是 0 表示還在進行。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_changes (
    sourceId TEXT PRIMARY KEY, kind TEXT NOT NULL, state TEXT NOT NULL DEFAULT '{}', createdAt INTEGER NOT NULL, doneAt INTEGER NOT NULL DEFAULT 0)`,
  // 要換成最新欄位對應的影片，一支影片在一個平台是一列，見 worker/rewrite.js；doneAt 是 0 表示還沒改，error 是改不了的原因。
  // cover 除了封面，也記著要不要放進播放清單，數字的意思見那裡的 COVER、LISTS、BARE。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_rewrites (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, platform TEXT NOT NULL, cover INTEGER NOT NULL DEFAULT 1, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
    doneAt INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', PRIMARY KEY (sourceId, videoId, platform)) WITHOUT ROWID`,
  // 擁有者改過的影片名稱（worker/rename.js）。filed 是雲端硬碟的檔案改好了沒。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_names (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, title TEXT NOT NULL, filed INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (sourceId, videoId)) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS downloadstarry_sync_names_filed ON downloadstarry_sync_names(sourceId, filed)',
  // 永久刪除的影片（worker/erase.js）。刪完只留編號，讀清單時才不會又存回來；work 是還沒刪完的檔案與平台，open 的意思見那裡。
  `CREATE TABLE IF NOT EXISTS downloadstarry_sync_erased (
    sourceId TEXT NOT NULL, videoId TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', work TEXT NOT NULL DEFAULT '', open INTEGER NOT NULL DEFAULT 2, at INTEGER NOT NULL, PRIMARY KEY (sourceId, videoId)) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS downloadstarry_sync_erased_open ON downloadstarry_sync_erased(sourceId, open)',
  // 在乾淨世界建立影片時送出的完整資料。它的更新 API 會清掉沒送的欄位，之後要改權限就得整份送回。
  `CREATE TABLE IF NOT EXISTS downloadstarry_gjw_records (contentId TEXT PRIMARY KEY, data TEXT NOT NULL, savedAt INTEGER NOT NULL)`,
  // YouTube 今天用掉多少額度（worker/quota.js）。day 是美國太平洋時間的日期，name 是 uploads（支數）或 units（點數）。
  'CREATE TABLE IF NOT EXISTS downloadstarry_quota (day TEXT NOT NULL, name TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, name)) WITHOUT ROWID',
  // 各平台的帳號連線（worker/vault.js），access 與 refresh 是加密後的權杖；logins 是登入到一半的狀態，10 分鐘後失效。
  `CREATE TABLE IF NOT EXISTS downloadstarry_connections (
    provider TEXT PRIMARY KEY, accountId TEXT NOT NULL DEFAULT '', accountName TEXT NOT NULL DEFAULT '', access TEXT NOT NULL DEFAULT '', refresh TEXT NOT NULL DEFAULT '',
    expiresAt INTEGER NOT NULL DEFAULT 0, updatedAt INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_logins (
    state TEXT PRIMARY KEY, kind TEXT NOT NULL, details TEXT NOT NULL, expiresAt INTEGER NOT NULL) WITHOUT ROWID`,
  // TikHub 付費查詢的次數。kind 是用途，空白是只有 TikHub 官方記到的；day 是美國西岸的日期。
  `CREATE TABLE IF NOT EXISTS downloadstarry_tikhub_usage (
    day TEXT NOT NULL, endpoint TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', sourceId TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, endpoint, kind, sourceId))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_api_keys (
    id TEXT PRIMARY KEY, tokenHash TEXT NOT NULL UNIQUE, userId TEXT NOT NULL, name TEXT NOT NULL, hint TEXT NOT NULL,
    createdAt INTEGER NOT NULL, lastUsedAt INTEGER)`,
  `CREATE TABLE IF NOT EXISTS starry_app_auth_codes (
    codeHash TEXT PRIMARY KEY, appId TEXT NOT NULL, userId TEXT NOT NULL, expiresAt INTEGER NOT NULL, createdAt INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_history (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, jobId TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT '', quality TEXT NOT NULL DEFAULT '', subtitle TEXT NOT NULL DEFAULT '', createdAt INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS downloadstarry_history_user_created ON downloadstarry_history(userId, createdAt DESC)',
  `CREATE TABLE IF NOT EXISTS downloadstarry_url_metadata (
    userId TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', thumbnail TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL, PRIMARY KEY (userId, url))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_favorites (
    userId TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', thumbnail TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT '', duration INTEGER NOT NULL DEFAULT 0, createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL, PRIMARY KEY (userId, url))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_reports (
    id TEXT PRIMARY KEY, userId TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL DEFAULT '',
    reportedAt TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new',
    createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, resolvedBy TEXT, resolvedAt INTEGER)`,
  'CREATE INDEX IF NOT EXISTS downloadstarry_reports_status_created ON downloadstarry_reports(status, createdAt DESC)',
  `CREATE TABLE IF NOT EXISTS downloadstarry_report_rate (
    reporterKey TEXT NOT NULL, windowStart INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (reporterKey, windowStart))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_repair_push_subscriptions (
    endpoint TEXT PRIMARY KEY, userId TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, revokedAt INTEGER)`,
];

/**
 * 執行資料庫操作。平常不檢查資料表是否存在，省下每次的往返；
 * 只有全新的資料庫回報「沒有這個資料表」時才建立一次並重試。
 */
export async function withDb(env, run) {
  const db = env.STARRY_ID_DB;
  try {
    return await run(db);
  } catch (error) {
    if (!/no such table: (downloadstarry_|starry_app_auth_codes)/.test(String(error?.message))) throw error;
    await db.batch(TABLES.map(sql => db.prepare(sql)));
    return run(db);
  }
}
