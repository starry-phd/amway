/** 系統通知：新回報通知擁有者，修好後通知回報的人。 */
import {buildPushPayload} from '@block65/webcrypto-web-push';
import {withDb} from './db.js';
import {HttpError, json, readJson, text} from './http.js';

export const pushKey = env => text(env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT && env.VAPID_PUBLIC_KEY, 512);

export async function subscribe(request, env, member) {
  const body = await readJson(request);
  const endpoint = text(body.endpoint, 4096);
  const p256dh = text(body.keys?.p256dh, 1024);
  const auth = text(body.keys?.auth, 512);
  if (!endpoint.startsWith('https://') || !p256dh || !auth) throw new HttpError(400, '通知訂閱資料不完整');
  const now = Date.now();
  await withDb(env, db => db.prepare(`
    INSERT INTO downloadstarry_repair_push_subscriptions (endpoint, userId, p256dh, auth, createdAt, updatedAt, revokedAt)
    VALUES (?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(endpoint) DO UPDATE SET userId = excluded.userId, p256dh = excluded.p256dh, auth = excluded.auth,
      updatedAt = excluded.updatedAt, revokedAt = NULL
  `).bind(endpoint, member.id, p256dh, auth, now, now).run());
  return json({ok: true});
}

/** where 只接受程式內的固定條件，不可放入使用者輸入。回傳送到幾台裝置。 */
export async function notify(env, where, value, message) {
  if (!pushKey(env)) return 0;
  const {results} = await withDb(env, db => db.prepare(`
    SELECT s.endpoint, s.p256dh, s.auth FROM downloadstarry_repair_push_subscriptions s
    JOIN users u ON u.id = s.userId WHERE s.revokedAt IS NULL AND ${where} ORDER BY s.updatedAt DESC LIMIT 12
  `).bind(value).all());
  const vapid = {subject: env.VAPID_SUBJECT.trim(), publicKey: env.VAPID_PUBLIC_KEY.trim(), privateKey: env.VAPID_PRIVATE_KEY.trim()};
  const sent = await Promise.all(results.map(async row => {
    try {
      const subscription = {endpoint: row.endpoint, expirationTime: null, keys: {p256dh: row.p256dh, auth: row.auth}};
      const response = await fetch(row.endpoint, await buildPushPayload({data: message, options: {ttl: 86400, urgency: 'high'}}, subscription, vapid));
      if (response.status === 404 || response.status === 410) {
        await env.STARRY_ID_DB.prepare('UPDATE downloadstarry_repair_push_subscriptions SET revokedAt = ? WHERE endpoint = ?')
          .bind(Date.now(), row.endpoint).run();
      }
      return response.ok;
    } catch (error) {
      console.error('push failed', error);
      return false;
    }
  }));
  return sent.filter(Boolean).length;
}
