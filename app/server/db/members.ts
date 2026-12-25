import type { Migration } from './migrate';

export const members: Migration[] = [
  { id: 'members-001-rankings', sql: [
    // 算好的排行榜：打開頁面只讀這裡的一列，不重算
    'CREATE TABLE IF NOT EXISTS ranking_snapshots(id TEXT PRIMARY KEY,data TEXT NOT NULL,at INTEGER NOT NULL)',
    "INSERT OR IGNORE INTO ranking_snapshots(id,data,at) VALUES('claim','',0)"
  ] },
  { id: 'members-002-indexes', sql: [
    'CREATE INDEX IF NOT EXISTS track_ratings_actor ON track_ratings(actor)',
    'CREATE INDEX IF NOT EXISTS comment_likes_actor ON comment_likes(actor)',
    'CREATE INDEX IF NOT EXISTS comments_created ON comments(createdAt)',
    'CREATE INDEX IF NOT EXISTS listen_days_day ON listen_days(day)'
  ] },
  // 這個帳號在哪些蘋果裝置上用過桌面的 App（iphone、ipad，用逗號隔開）
  { id: 'members-003-home-apps', sql: ["ALTER TABLE users ADD COLUMN homeApps TEXT NOT NULL DEFAULT ''"] },
  // 超級管理員指定、可以一起看和修改逐字稿的會員
  { id: 'members-004-transcripts', sql: ['ALTER TABLE users ADD COLUMN canEditTranscripts INTEGER NOT NULL DEFAULT 0'] }
];
