import type { Migration } from './migrate';

export const transcripts: Migration[] = [
  { id: 'transcripts-001-tables', sql: [
    // 舊版在第一次使用時才自己建立，正式資料庫不一定有
    'CREATE TABLE IF NOT EXISTS transcript_language_hints(trackId TEXT PRIMARY KEY,languageHint TEXT NOT NULL,updatedAt INTEGER NOT NULL)',
    "ALTER TABLE qa_claims ADD COLUMN citations TEXT NOT NULL DEFAULT '[]'"
  ] },
  // D1 照讀到的列數收費；這些表會一直變長，每一種查法都要有索引
  { id: 'transcripts-002-indexes', sql: [
    'CREATE INDEX IF NOT EXISTS qa_claims_status ON qa_claims(status,createdAt)',
    'CREATE INDEX IF NOT EXISTS qa_claims_recent ON qa_claims(createdAt)',
    'CREATE INDEX IF NOT EXISTS qa_claims_track ON qa_claims(trackId,identity,createdAt)',
    'CREATE INDEX IF NOT EXISTS transcript_correction_events_recent ON transcript_correction_events(createdAt)',
    'CREATE INDEX IF NOT EXISTS transcript_corrections_user ON transcript_corrections(userId)',
    'CREATE INDEX IF NOT EXISTS transcript_unlocks_track ON transcript_unlocks(trackId)'
  ] },
  // 問 AI 有自己的留言板：記下問的是哪一位講師，問題和心得分開
  { id: 'transcripts-003-ask', sql: [
    "ALTER TABLE qa_claims ADD COLUMN speaker TEXT NOT NULL DEFAULT ''",
    "UPDATE comments SET authorBadge='AI_QUESTION' WHERE id IN (SELECT commentId FROM qa_claims)"
  ] },
  // AI 的花費帳：每五分鐘一列，見 ai/budget.ts
  { id: 'transcripts-004-spend', sql: ['CREATE TABLE IF NOT EXISTS ai_spend(slot INTEGER PRIMARY KEY,points REAL NOT NULL DEFAULT 0,micros INTEGER NOT NULL DEFAULT 0)'] },
  // 錄音圖卡上的摘要，背景慢慢整理，見 ai/summary.ts。已經有逐字稿的先排進去
  { id: 'transcripts-005-summaries', sql: [
    "CREATE TABLE IF NOT EXISTS track_summaries(trackId TEXT PRIMARY KEY,summary TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'pending',tries INTEGER NOT NULL DEFAULT 0,error TEXT,updatedAt INTEGER NOT NULL)",
    'CREATE INDEX IF NOT EXISTS track_summaries_queue ON track_summaries(status,updatedAt)',
    "INSERT OR IGNORE INTO track_summaries(trackId,updatedAt) SELECT trackId,1 FROM transcript_index WHERE COALESCE(r2Key,'')<>''"
  ] },
  // 寫法改得比較有溫度，之前寫好的重寫一次；寫好之前先用原本那份
  { id: 'transcripts-006-summary-voice', sql: ["UPDATE track_summaries SET status='pending' WHERE status='ready'"] }
];
