import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { problemsIn } from './support/plans';

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE comments(id TEXT PRIMARY KEY,authorId TEXT,createdAt INTEGER); CREATE TABLE listens(trackId TEXT,listener TEXT,PRIMARY KEY(trackId,listener)); CREATE INDEX comments_new ON comments(createdAt); CREATE TABLE links(sourceApp TEXT,name TEXT,userId TEXT); CREATE INDEX links_app ON links(sourceApp)');

test('內層掃整張表會被擋下來', () => {
  assert.match(problemsIn(db, 'SELECT id,(SELECT COUNT(*) FROM comments c WHERE c.authorId=u.id) FROM users u')[0], /重讀整張 comments/);
  assert.match(problemsIn(db, 'SELECT 1 FROM users u CROSS JOIN comments c ON c.authorId=u.id||?')[0], /comments|缺索引/);
  assert.match(problemsIn(db, "SELECT (SELECT name FROM links WHERE sourceApp='x' AND userId=u.id) FROM users u")[0], /條件太寬/);
  assert.match(problemsIn(db, 'SELECT 1 FROM users u WHERE EXISTS(SELECT 1 FROM listens WHERE listener=u.id)')[0], /重讀整張 listens|缺索引/);
});

test('會長大的表不能從頭讀到尾，寫明原因才行', () => {
  assert.match(problemsIn(db, 'SELECT COUNT(*) FROM comments WHERE authorId=?')[0], /從頭讀到尾/);
  assert.deepEqual(problemsIn(db, 'SELECT COUNT(*) FROM comments /* 整表：每天備份一次 */'), []);
});

test('用到索引、只讀前幾筆、或表本來就很小，都沒問題', () => {
  assert.deepEqual(problemsIn(db, 'SELECT u.id FROM users u LEFT JOIN listens l ON l.trackId=u.id AND l.listener=?'), []);
  assert.deepEqual(problemsIn(db, 'SELECT * FROM comments ORDER BY createdAt DESC LIMIT 20'), []);
  assert.deepEqual(problemsIn(db, 'SELECT * FROM users'), []);
  assert.deepEqual(problemsIn(db, 'SELECT value FROM json_each(?) j JOIN users u ON u.id=j.value'), []);
});
