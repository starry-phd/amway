/** 釘選的播放清單，跟著帳號走，每台裝置都一樣。 */
import {withDb} from './db.js';
import {HttpError, json, readJson} from './http.js';

const LIMIT = 50;

export async function readPins(env, member) {
  const {results} = await withDb(env, db => db.prepare(
    'SELECT playlistId FROM downloadstarry_pinned_playlists WHERE userId = ? ORDER BY createdAt, rowid',
  ).bind(member.id).all());
  return results.map(row => row.playlistId);
}

/** 只送有變動的清單，兩台裝置同時操作也不會互相蓋掉。 */
export async function changePins(request, env, member) {
  const body = await readJson(request);
  const ids = list => {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > LIMIT || !list.every(id => /^[A-Za-z0-9_-]{2,80}$/.test(id))) throw new HttpError(400, '播放清單不正確');
    return list;
  };
  const add = ids(body.add);
  const remove = ids(body.remove);
  if (!add.length && !remove.length) throw new HttpError(400, '播放清單不正確');
  const now = Date.now();
  await withDb(env, db => db.batch([
    ...add.map((id, index) => db.prepare('INSERT OR IGNORE INTO downloadstarry_pinned_playlists (userId, playlistId, createdAt) VALUES (?, ?, ?)').bind(member.id, id, now + index)),
    ...remove.map(id => db.prepare('DELETE FROM downloadstarry_pinned_playlists WHERE userId = ? AND playlistId = ?').bind(member.id, id)),
  ]));
  return json({pins: await readPins(env, member)});
}
