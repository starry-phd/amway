import assert from 'node:assert/strict';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { backupDatabase, backupFiles } from '../app/server/backup';
import { FakeD1, FakeR2 } from './support/cloudflare';

test('檔案分批備份，換過內容會更新，原檔刪除時備份還在', async () => {
  const env = { R2_BUCKET: new FakeR2(), BACKUP_BUCKET: new FakeR2() };
  await env.R2_BUCKET.put('uploads/a.mp3', 'aaaa', { httpMetadata: { contentType: 'audio/mpeg' } });
  await env.R2_BUCKET.put('uploads/b.mp3', 'bbbb');
  assert.deepEqual(await backupFiles(env, 5), { copied: 1, left: 1, full: false });
  assert.deepEqual(await backupFiles(env, 5), { copied: 1, left: 0, full: false });
  assert.deepEqual(await backupFiles(env, 5), { copied: 0, left: 0, full: false });
  assert.equal(env.BACKUP_BUCKET.files.get('echo-files/uploads/a.mp3')?.httpMetadata.contentType, 'audio/mpeg');
  await env.R2_BUCKET.put('uploads/a.mp3', 'changed');
  await env.R2_BUCKET.delete('uploads/b.mp3');
  assert.deepEqual(await backupFiles(env, 5), { copied: 1, left: 0, full: false });
  assert.equal(await (await env.BACKUP_BUCKET.get('echo-files/uploads/a.mp3'))!.text(), 'changed');
  assert.ok(env.BACKUP_BUCKET.files.has('echo-files/uploads/b.mp3'));
});

test('快到免費額度就停止備份，不會自動產生費用', async () => {
  const env = { R2_BUCKET: new FakeR2(), BACKUP_BUCKET: new FakeR2() };
  await env.R2_BUCKET.put('uploads/a.mp3', 'aaaa');
  await env.R2_BUCKET.put('uploads/b.mp3', 'bbbb');
  assert.deepEqual(await backupFiles(env, 100, 13), { copied: 1, left: 1, full: true });
  assert.equal(env.BACKUP_BUCKET.files.size, 1);
});

test('資料庫每天匯出一份，不含登入憑證，只留 30 天', async () => {
  const db = new FakeD1('CREATE TABLE tracks(id TEXT PRIMARY KEY,title TEXT); CREATE TABLE auth_sessions(tokenHash TEXT); CREATE TABLE downloadstarry_sync_videos(id TEXT)');
  for (let i = 0; i < 1100; i += 1) db.insert('tracks', { id: `t${i}`, title: `第 ${i} 場` });
  db.insert('auth_sessions', { tokenHash: 'secret-hash' });
  db.insert('downloadstarry_sync_videos', { id: 'other-app' });
  const bucket = new FakeR2();
  await bucket.put('echo-d1/echoes_db/2026-01-01.ndjson.gz', 'old');
  await bucket.put('identity/keep.sql.gz', 'others');
  const now = Date.parse('2026-12-23T17:00:00Z'); // 台灣已經是 24 日
  assert.equal(await backupDatabase(db, bucket, 'echoes_db', now), 'echo-d1/echoes_db/2026-12-24.ndjson.gz');
  assert.equal(await backupDatabase(db, bucket, 'echoes_db', now), null);
  const text = gunzipSync(bucket.files.get('echo-d1/echoes_db/2026-12-24.ndjson.gz')!.bytes).toString();
  const lines = text.split('\n').map(line => JSON.parse(line));
  assert.equal(lines.length, 1101);
  assert.equal(lines[0].schema.length, 3);
  assert.deepEqual(lines[1100], { table: 'tracks', row: { id: 't1099', title: '第 1099 場' } });
  assert.doesNotMatch(text, /secret-hash|other-app/);
  assert.deepEqual([...bucket.files.keys()].sort(), ['echo-d1/echoes_db/2026-12-24.ndjson.gz', 'identity/keep.sql.gz']);
});
