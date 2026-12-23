import type { Migration } from './migrate';

const taiwanDate = (column: string) => `strftime('%Y-%m-%d',${column}/1000+28800,'unixepoch')`;

export const listening: Migration[] = [
  { id: 'listening-001-tables', sql: [
    // playing：上次回報時是不是正在播；furthest：最遠播到過哪裡
    'ALTER TABLE listens ADD COLUMN playing INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE listens ADD COLUMN furthest REAL NOT NULL DEFAULT 0',
    'CREATE TABLE IF NOT EXISTS listen_days(listener TEXT NOT NULL,day TEXT NOT NULL,seconds REAL NOT NULL DEFAULT 0,PRIMARY KEY(listener,day))'
  ] },
  { id: 'listening-002-backfill', sql: [
    'UPDATE listens SET furthest=MAX(position,duration*progress/100)',
    // 舊資料只知道哪幾天聽過，不知道聽多久
    ...['firstAt', 'lastAt', 'completedAt'].map(column => `INSERT OR IGNORE INTO listen_days(listener,day) SELECT listener,${taiwanDate(column)} FROM listens WHERE ${column}>0`)
  ] }
];
