/** API 金鑰：讓其他 App 以擁有者的身分使用全部功能。資料庫只存雜湊，金鑰本身只在建立時顯示一次。 */
import {withDb} from './db.js';
import {HttpError, json, readJson, sha256, text} from './http.js';

const PREFIX = 'catcher_';
const MAX_KEYS = 20;

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range',
  'Access-Control-Expose-Headers': 'Content-Disposition, Content-Length, Content-Range',
  'Access-Control-Max-Age': '86400',
};

/** 沒有帶金鑰時回傳 null；帶了就一定用金鑰判斷身分，不會改用登入狀態。 */
export function bearer(request) {
  const header = request.headers.get('Authorization');
  return header === null ? null : header.replace(/^Bearer\s+/i, '').trim();
}

export async function keyOwner(env, key) {
  if (!key.startsWith(PREFIX)) return null;
  const hash = await sha256(key);
  const now = Date.now();
  return withDb(env, async db => {
    const row = await db.prepare('SELECT id, userId, lastUsedAt FROM downloadstarry_api_keys WHERE tokenHash = ?').bind(hash).first();
    // 查進度時請求很密集，使用時間每分鐘最多寫一次。
    if (row && now - (row.lastUsedAt || 0) > 60000) {
      await db.prepare('UPDATE downloadstarry_api_keys SET lastUsedAt = ? WHERE id = ?').bind(now, row.id).run();
    }
    return row?.userId ?? null;
  });
}

export async function listKeys(env, owner) {
  const {results} = await withDb(env, db => db.prepare(
    'SELECT id, name, hint, createdAt, lastUsedAt FROM downloadstarry_api_keys WHERE userId = ? ORDER BY createdAt DESC',
  ).bind(owner.id).all());
  return json({keys: results});
}

export async function createKey(request, env, owner) {
  const name = text((await readJson(request)).name, 60) || '未命名';
  const {count} = await withDb(env, db => db.prepare('SELECT COUNT(*) AS count FROM downloadstarry_api_keys WHERE userId = ?').bind(owner.id).first());
  if (count >= MAX_KEYS) throw new HttpError(409, `最多 ${MAX_KEYS} 把金鑰，請先撤銷用不到的`);
  const key = PREFIX + Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  const item = {id: crypto.randomUUID(), name, hint: `${PREFIX}…${key.slice(-4)}`, createdAt: Date.now(), lastUsedAt: null};
  const hash = await sha256(key);
  await withDb(env, db => db.prepare('INSERT INTO downloadstarry_api_keys (id, tokenHash, userId, name, hint, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(item.id, hash, owner.id, name, item.hint, item.createdAt).run());
  return json({...item, key}, 201);
}

export async function revokeKey(request, env, owner) {
  const id = text((await readJson(request)).id, 64);
  await withDb(env, db => db.prepare('DELETE FROM downloadstarry_api_keys WHERE id = ? AND userId = ?').bind(id, owner.id).run());
  return json({ok: true});
}
