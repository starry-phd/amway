import type { Migration } from './migrate';

const NINETY_DAYS = 90 * 86400;
/** 2026/3/1 → 當天台灣時間零點的毫秒數 */
const dateToMs = (column: string) => `(CAST(strftime('%s',REPLACE(${column},'/','-')) AS INTEGER)-28800)*1000`;

export const core: Migration[] = [
  { id: '001-tables', sql: [
    'CREATE TABLE IF NOT EXISTS app_config(key TEXT PRIMARY KEY,value TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY,resetAt INTEGER NOT NULL,used INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS track_likes(trackId TEXT NOT NULL,actor TEXT NOT NULL,createdAt INTEGER NOT NULL,PRIMARY KEY(trackId,actor))',
    'CREATE INDEX IF NOT EXISTS track_likes_actor ON track_likes(actor)',
    'CREATE TABLE IF NOT EXISTS track_favorites(trackId TEXT NOT NULL,userId TEXT NOT NULL,createdAt INTEGER NOT NULL,PRIMARY KEY(trackId,userId))',
    'CREATE INDEX IF NOT EXISTS track_favorites_user ON track_favorites(userId)',
    'CREATE TABLE IF NOT EXISTS track_ratings(trackId TEXT NOT NULL,actor TEXT NOT NULL,score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),createdAt INTEGER NOT NULL,PRIMARY KEY(trackId,actor))',
    'CREATE TABLE IF NOT EXISTS comment_likes(commentId TEXT NOT NULL,actor TEXT NOT NULL,createdAt INTEGER NOT NULL,PRIMARY KEY(commentId,actor))',
    `CREATE TABLE IF NOT EXISTS listens(trackId TEXT NOT NULL,listener TEXT NOT NULL,position REAL NOT NULL DEFAULT 0,duration REAL NOT NULL DEFAULT 0,
      heard REAL NOT NULL DEFAULT 0,progress REAL NOT NULL DEFAULT 0,opens INTEGER NOT NULL DEFAULT 0,firstAt INTEGER NOT NULL,lastAt INTEGER NOT NULL,completedAt INTEGER,PRIMARY KEY(trackId,listener))`,
    'CREATE INDEX IF NOT EXISTS listens_listener ON listens(listener,lastAt DESC)'
  ] },
  { id: '002-columns', sql: [
    'ALTER TABLE users ADD COLUMN centralId TEXT',
    'ALTER TABLE comments ADD COLUMN authorId TEXT',
    'ALTER TABLE comments ADD COLUMN editedAt INTEGER',
    'ALTER TABLE tracks ADD COLUMN hiddenShareAllowed INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE tracks ADD COLUMN socialLinks TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE tracks ADD COLUMN createdAt INTEGER',
    'ALTER TABLE member_notifications ADD COLUMN link TEXT'
  ] },
  { id: '003-people', sql: [
    `UPDATE auth_sessions SET expiresAt=(CAST(strftime('%s','now') AS INTEGER)+${NINETY_DAYS})*1000 WHERE expiresAt>(CAST(strftime('%s','now') AS INTEGER)+${NINETY_DAYS})*1000`,
    "UPDATE comments SET authorId=(SELECT u.id FROM users u WHERE LOWER(TRIM(u.email))=LOWER(TRIM(comments.authorEmail))) WHERE COALESCE(authorEmail,'')<>''",
    "UPDATE tracks SET uploaderId=(SELECT u.id FROM users u WHERE LOWER(TRIM(u.email))=LOWER(TRIM(tracks.uploaderEmail))) WHERE COALESCE(uploaderId,'')='' AND COALESCE(uploaderEmail,'')<>''",
    'CREATE INDEX IF NOT EXISTS comments_author ON comments(authorId,createdAt)'
  ] },
  { id: '004-reactions', sql: [
    // 舊資料把按讚、評分、收藏存成 JSON 欄位，身分有 Email、會員代碼、裝置代碼三種；統一換成會員代碼。
    `INSERT OR IGNORE INTO track_likes(trackId,actor,createdAt) SELECT t.id,COALESCE(u.id,j.value),0 FROM tracks t,json_each(COALESCE(NULLIF(t.likedBy,''),'[]')) j
      LEFT JOIN users u ON LOWER(TRIM(u.email))=LOWER(TRIM(j.value)) WHERE COALESCE(j.value,'')<>''`,
    `INSERT OR IGNORE INTO track_favorites(trackId,userId,createdAt) SELECT t.id,u.id,0 FROM tracks t,json_each(COALESCE(NULLIF(t.favoritedBy,''),'[]')) j
      JOIN users u ON u.id=j.value OR LOWER(TRIM(u.email))=LOWER(TRIM(j.value))`,
    `INSERT OR IGNORE INTO track_ratings(trackId,actor,score,createdAt) SELECT t.id,COALESCE(u.id,j.key),MAX(1,MIN(5,CAST(ROUND(j.value) AS INTEGER))),0
      FROM tracks t,json_each(COALESCE(NULLIF(t.ratings,''),'{}')) j LEFT JOIN users u ON LOWER(TRIM(u.email))=LOWER(TRIM(j.key)) WHERE CAST(j.value AS REAL)>0`,
    `INSERT OR IGNORE INTO comment_likes(commentId,actor,createdAt) SELECT c.id,COALESCE(u.id,j.value),0 FROM comments c,json_each(COALESCE(NULLIF(c.likedBy,''),'[]')) j
      LEFT JOIN users u ON LOWER(TRIM(u.email))=LOWER(TRIM(j.value)) WHERE COALESCE(j.value,'')<>''`
  ] },
  { id: '005-tracks', sql: [
    `UPDATE tracks SET socialLinks=COALESCE((SELECT json_extract(json_extract(j.value,'$.url'),'$.socialLinks') FROM json_each(tracks.externalFiles) j WHERE json_extract(j.value,'$.name')='__ECHOSTARS_V185_META__'),'[]'),
      authorizedOnlyVisible=COALESCE((SELECT json_extract(json_extract(j.value,'$.url'),'$.authorizedOnlyVisible') FROM json_each(tracks.externalFiles) j WHERE json_extract(j.value,'$.name')='__ECHOSTARS_V185_META__'),authorizedOnlyVisible,0)
      WHERE externalFiles LIKE '%__ECHOSTARS_V185_META__%'`,
    `UPDATE tracks SET authorizedOnlyVisible=v.authorizedOnlyVisible,hiddenShareAllowed=v.hiddenShareAllowed FROM track_visibility_settings v WHERE v.trackId=tracks.id`,
    `UPDATE tracks SET createdAt=CASE WHEN id GLOB 't-[0-9]*' AND LENGTH(id)=15 THEN CAST(SUBSTR(id,3) AS INTEGER)
      ELSE COALESCE(CAST(strftime('%s',uploadDate) AS INTEGER)*1000,0) END`,
    `INSERT OR IGNORE INTO track_speakers(trackId,speakerName,position) SELECT id,speaker,0 FROM tracks WHERE id NOT IN (SELECT trackId FROM track_speakers)`
  ] },
  { id: '006-listens', sql: [
    `INSERT OR IGNORE INTO listens(trackId,listener,position,duration,heard,progress,opens,firstAt,lastAt,completedAt)
      SELECT p.trackId,COALESCE(NULLIF(p.memberId,''),p.userIdentifier) AS who,p.currentTime,COALESCE(p.duration,0),COALESCE(p.duration,0)*MAX(COALESCE(p.progressPercent,0))/100,
        MIN(100,MAX(COALESCE(p.progressPercent,0))),1,COALESCE(MIN(${dateToMs('p.firstListenDate')}),MAX(p.lastPlayedAt),0),COALESCE(MAX(p.lastPlayedAt),0),
        CASE WHEN MAX(COALESCE(p.completed,0))=1 THEN COALESCE(MAX(${dateToMs('p.finishDate')}),MAX(p.lastPlayedAt),0) END
      FROM playback_memories p JOIN tracks t ON t.id=p.trackId WHERE COALESCE(p.isDeleted,0)=0 AND p.userIdentifier NOT LIKE '%@%' OR COALESCE(p.isDeleted,0)=0 AND COALESCE(p.memberId,'')<>''
      GROUP BY p.trackId,who`
  ] }
];
