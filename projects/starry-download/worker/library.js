/** 登入會員的下載紀錄與收藏。未登入時，前端把同樣的資料存在自己的裝置上。 */
import {withDb} from './db.js';
import {HttpError, json, readJson, text, webUrl} from './http.js';

export async function readLibrary(env, member) {
  const [history, favorites, reports] = await withDb(env, db => db.batch([
    db.prepare(`
      SELECT h.url, MAX(h.createdAt) AS createdAt, COALESCE(m.title, '') AS title, COALESCE(m.thumbnail, '') AS thumbnail
      FROM downloadstarry_history h
      LEFT JOIN downloadstarry_url_metadata m ON m.userId = h.userId AND m.url = h.url
      WHERE h.userId = ? AND h.url <> '' GROUP BY h.url ORDER BY createdAt DESC LIMIT 100
    `).bind(member.id),
    db.prepare(`
      SELECT url, title, thumbnail, updatedAt AS createdAt FROM downloadstarry_favorites
      WHERE userId = ? ORDER BY updatedAt DESC LIMIT 200
    `).bind(member.id),
    db.prepare(`
      SELECT id, url, status, createdAt FROM downloadstarry_reports WHERE userId = ? ORDER BY createdAt DESC LIMIT 30
    `).bind(member.id),
  ]));
  return json({history: history.results, favorites: favorites.results, reports: reports.results});
}

export async function addToLibrary(request, env, member) {
  const body = await readJson(request);
  const url = webUrl(body.url);
  if (!url) throw new HttpError(400, '網址格式不正確');
  const title = text(body.title, 500);
  const thumbnail = webUrl(body.thumbnail);
  const now = Date.now();
  if (body.list === 'favorites') {
    await withDb(env, db => db.prepare(`
      INSERT INTO downloadstarry_favorites (userId, url, title, thumbnail, platform, duration, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?)
      ON CONFLICT(userId, url) DO UPDATE SET title = excluded.title, thumbnail = excluded.thumbnail, updatedAt = excluded.updatedAt
    `).bind(member.id, url, title, thumbnail, text(body.platform, 80), now, now).run());
    return json({ok: true});
  }
  if (body.list !== 'history') throw new HttpError(400, '不支援此操作');
  await withDb(env, db => db.batch([
    db.prepare('INSERT INTO downloadstarry_history (id, userId, url, type, quality, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), member.id, url, text(body.kind, 40), text(body.quality, 80), now),
    db.prepare(`
      INSERT INTO downloadstarry_url_metadata (userId, url, title, thumbnail, updatedAt) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(userId, url) DO UPDATE SET title = excluded.title, thumbnail = excluded.thumbnail, updatedAt = excluded.updatedAt
    `).bind(member.id, url, title, thumbnail, now),
  ]));
  return json({ok: true});
}

export async function removeFromLibrary(request, env, member) {
  const body = await readJson(request);
  const table = {history: 'downloadstarry_history', favorites: 'downloadstarry_favorites'}[body.list];
  const url = webUrl(body.url);
  if (!table || !url) throw new HttpError(400, '不支援此操作');
  await withDb(env, db => db.prepare(`DELETE FROM ${table} WHERE userId = ? AND url = ?`).bind(member.id, url).run());
  return json({ok: true});
}
