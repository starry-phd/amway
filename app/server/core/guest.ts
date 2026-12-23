import type { Env } from './env';
import { HttpError, readCookie, sha256 } from './http';
import { sign, verify } from './config';

const COOKIE = 'echo_guest';

/** 訪客代碼由伺服器簽發，網頁無法自己編一個來灌票。 */
export async function currentGuest(request: Request, env: Env): Promise<string> {
  const [id, signature] = readCookie(request, COOKIE).split('.');
  return id && signature && /^guest-[a-z0-9-]{36}$/.test(id) && await verify(env, `guest:${id}`, signature) ? id : '';
}

export async function guestIdentity(request: Request, env: Env, headers: Headers): Promise<string> {
  const known = await currentGuest(request, env);
  if (known) return known;
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  await rateLimit(env, `guest:${(await sha256(ip)).slice(0, 24)}`, 5, 86400, '這個網路今天的訪客人數已達上限，請登入會員後再試');
  const id = `guest-${crypto.randomUUID()}`;
  headers.append('Set-Cookie', `${COOKIE}=${id}.${await sign(env, `guest:${id}`)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`);
  return id;
}

/** 固定時間窗的次數限制；超過就擋下。 */
export async function rateLimit(env: Env, key: string, limit: number, seconds: number, message = '操作太頻繁，請稍後再試') {
  const now = Date.now();
  const row = await env.DB.prepare(`INSERT INTO rate_limits(key,resetAt,used) VALUES(?1,?2,1)
    ON CONFLICT(key) DO UPDATE SET used=CASE WHEN resetAt<=?3 THEN 1 ELSE used+1 END, resetAt=CASE WHEN resetAt<=?3 THEN ?2 ELSE resetAt END
    RETURNING used`).bind(key, now + seconds * 1000, now).first();
  if (Number(row?.used) > limit) throw new HttpError(429, message, 'RATE_LIMITED');
}
