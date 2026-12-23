/** 本站使用的資料表。沿用既有名稱與欄位，會員原有的紀錄、收藏與回報都還在。 */

const TABLES = [
  `CREATE TABLE IF NOT EXISTS downloadstarry_sessions (
    tokenHash TEXT PRIMARY KEY, userId TEXT NOT NULL, expiresAt INTEGER NOT NULL, createdAt INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_video_details (
    userId TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, publishedAt TEXT NOT NULL DEFAULT '', data TEXT NOT NULL,
    createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, PRIMARY KEY (userId, url))`,
  `CREATE TABLE IF NOT EXISTS downloadstarry_pinned_playlists (
    userId TEXT NOT NULL, playlistId TEXT NOT NULL, createdAt INTEGER NOT NULL, PRIMARY KEY (userId, playlistId))`,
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
