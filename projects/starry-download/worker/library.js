/** 登入會員的下載紀錄與收藏。未登入時，前端把同樣的資料存在自己的裝置上。 */
import {withDb} from './db.js';
import {HttpError, json, readJson, text, webUrl} from './http.js';

const PAGE = 100;

/** 每一次下載或上傳都是一筆，不合併也不刪舊的。before 是上一頁最後一筆的時間；同一毫秒的可能重複，由前端用 id 去除。 */
function historyPage(db, member, before) {
  return db.prepare(`
    SELECT h.id, h.url, h.type AS kind, h.quality, h.createdAt, COALESCE(m.title, '') AS title, COALESCE(m.thumbnail, '') AS thumbnail
    FROM downloadstarry_history h
    LEFT JOIN downloadstarry_url_metadata m ON m.userId = h.userId AND m.url = h.url
    WHERE h.userId = ? AND h.url <> '' AND h.createdAt <= ? ORDER BY h.createdAt DESC, h.id LIMIT ${PAGE}
  `).bind(member.id, before);
}

export async function readLibrary(request, env, member) {
  const before = Number(new URL(request.url).searchParams.get('before'));
  if (before > 0) {
    const {results} = await withDb(env, db => historyPage(db, member, before).all());
    return json({history: results, more: results.length === PAGE});
  }
  const [history, favorites, reports] = await withDb(env, db => db.batch([
    historyPage(db, member, Number.MAX_SAFE_INTEGER),
    db.prepare(`
      SELECT url, title, thumbnail, updatedAt AS createdAt FROM downloadstarry_favorites
      WHERE userId = ? ORDER BY updatedAt DESC LIMIT 200
    `).bind(member.id),
    db.prepare(`
      SELECT id, url, status, createdAt FROM downloadstarry_reports WHERE userId = ? ORDER BY createdAt DESC LIMIT 30
    `).bind(member.id),
  ]));
  return json({history: history.results, more: history.results.length === PAGE, favorites: favorites.results, reports: reports.results});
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
  // 編號與時間由裝置產生：沒網路時先留在裝置上，之後補送也不會重複或亂了順序。
  const id = /^[0-9a-f-]{36}$/.test(body.id) ? body.id : crypto.randomUUID();
  const createdAt = body.createdAt > 0 && body.createdAt < now ? Math.floor(body.createdAt) : now;
  await withDb(env, db => db.batch([
    // 抓取時先存一筆，真的下載或上傳後再補上內容；晚到的「抓取」不能蓋掉它。
    db.prepare(`
      INSERT INTO downloadstarry_history (id, userId, url, type, quality, createdAt) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET type = excluded.type, quality = excluded.quality, createdAt = excluded.createdAt
      WHERE downloadstarry_history.userId = excluded.userId AND excluded.type <> 'grab'
    `).bind(id, member.id, url, text(body.kind, 40), text(body.quality, 200), createdAt),
    db.prepare(`
      INSERT INTO downloadstarry_url_metadata (userId, url, title, thumbnail, updatedAt) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(userId, url) DO UPDATE SET title = excluded.title, updatedAt = excluded.updatedAt,
        thumbnail = CASE WHEN excluded.thumbnail <> '' THEN excluded.thumbnail ELSE thumbnail END
    `).bind(member.id, url, title, thumbnail, now),
  ]));
  return json({ok: true, id});
}

export async function removeFromLibrary(request, env, member) {
  const body = await readJson(request);
  if (body.list === 'history' && body.id) {
    await withDb(env, db => db.prepare('DELETE FROM downloadstarry_history WHERE userId = ? AND id = ?').bind(member.id, text(body.id, 80)).run());
    return json({ok: true});
  }
  const table = {history: 'downloadstarry_history', favorites: 'downloadstarry_favorites'}[body.list];
  const url = webUrl(body.url);
  if (!table || !url) throw new HttpError(400, '不支援此操作');
  await withDb(env, db => db.prepare(`DELETE FROM ${table} WHERE userId = ? AND url = ?`).bind(member.id, url).run());
  return json({ok: true});
}
