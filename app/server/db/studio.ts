import type { Migration } from './migrate';

export const studio: Migration[] = [
  { id: 'studio-001-tables', sql: [
    // 分段上傳：每一段的 etag 存起來，手機斷線或重新整理後只補沒傳完的
    `CREATE TABLE IF NOT EXISTS audio_uploads(id TEXT PRIMARY KEY,userId TEXT NOT NULL,fileKey TEXT NOT NULL,r2Id TEXT NOT NULL,size INTEGER NOT NULL,kind TEXT NOT NULL,
      createdAt INTEGER NOT NULL,doneAt INTEGER,trackId TEXT)`,
    'CREATE TABLE IF NOT EXISTS audio_upload_parts(uploadId TEXT NOT NULL,part INTEGER NOT NULL,etag TEXT NOT NULL,PRIMARY KEY(uploadId,part))',
    // 等著刪的錄音檔：真的刪之前會再確認一次沒有任何錄音在用
    'CREATE TABLE IF NOT EXISTS file_trash(fileKey TEXT PRIMARY KEY,deleteAfter INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS admin_logs(id TEXT PRIMARY KEY,actorId TEXT NOT NULL,actorName TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,detail TEXT NOT NULL,createdAt INTEGER NOT NULL)',
    'CREATE INDEX IF NOT EXISTS admin_logs_created ON admin_logs(createdAt DESC)'
  ] },
  // D1 照讀到的列數收費：刪除一場錄音、後台報表都是用這些欄位找資料，沒有索引就會每次讀完整張表
  { id: 'studio-002-indexes', sql: [
    'CREATE INDEX IF NOT EXISTS sticker_unlocks_track ON sticker_unlocks(trackId)',
    'CREATE INDEX IF NOT EXISTS sticker_comment_rewards_track ON sticker_comment_rewards(trackId)',
    'CREATE INDEX IF NOT EXISTS sticker_lucky_draws_track ON sticker_lucky_draws(trackId)',
    'CREATE INDEX IF NOT EXISTS track_ratings_actor ON track_ratings(actor)',
    'CREATE INDEX IF NOT EXISTS comments_created ON comments(createdAt)'
  ] }
];
