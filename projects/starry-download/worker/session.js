/** 繁星通行證登入。登入只用於同步紀錄與管理者功能，下載不需要登入。 */
import {withDb} from './db.js';
import {HttpError, json, sha256} from './http.js';

const COOKIE = 'downloadstarry_session';
const TTL = 30 * 24 * 60 * 60 * 1000;
export const OWNER_EMAIL = 'yukidu@gmail.com';

function cookieToken(request) {
  const match = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return match && match[1].length >= 30 ? match[1] : '';
}

function cookie(value, seconds) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}; Priority=High`;
}

export async function currentMember(request, env) {
  const token = cookieToken(request);
  if (!token) return null;
  const row = await withDb(env, async db => db.prepare(`
    SELECT u.id, u.primaryEmail AS email, p.name, p.avatar, p.googleAvatar
    FROM downloadstarry_sessions s
    JOIN users u ON u.id = s.userId AND COALESCE(u.status, 'active') = 'active'
    LEFT JOIN profiles p ON p.userId = u.id
    WHERE s.tokenHash = ? AND s.expiresAt > ?
    LIMIT 1
  `).bind(await sha256(token), Date.now()).first());
  if (!row) return null;
  const email = String(row.email || '');
  return {
    id: String(row.id),
    email,
    name: String(row.name || email.split('@')[0] || '會員'),
    avatar: String(row.avatar || row.googleAvatar || ''),
    isOwner: email.trim().toLowerCase() === OWNER_EMAIL,
  };
}

export async function requireMember(request, env) {
  const member = await currentMember(request, env);
  if (!member) throw new HttpError(401, '請先登入繁星通行證');
  return member;
}

export async function requireOwner(request, env) {
  const member = await requireMember(request, env);
  if (!member.isOwner) throw new HttpError(403, '只有頻道擁有者可以使用此功能');
  return member;
}

export function login() {
  return Response.redirect('https://id.starry.phd/auth/downloadstarry?choose=1', 302);
}

/** 繁星通行證帶著一次性代碼回來；用過即刪，不能重複使用。 */
export async function loginCallback(request, env) {
  const url = new URL(request.url);
  const back = result => new Response(null, {status: 302, headers: {
    Location: `${url.origin}/?login=${result}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  }});
  const code = url.searchParams.get('code') || '';
  if (!/^[A-Za-z0-9_-]{30,}$/.test(code)) return back('error');
  try {
    const now = Date.now();
    const codeHash = await sha256(code);
    const user = await withDb(env, async db => {
      const ticket = await db.prepare(`
        DELETE FROM starry_app_auth_codes WHERE codeHash = ? AND appId = 'downloadstarry' AND expiresAt > ? RETURNING userId
      `).bind(codeHash, now).first();
      return ticket && db.prepare("SELECT id FROM users WHERE id = ? AND COALESCE(status, 'active') = 'active'").bind(ticket.userId).first();
    });
    if (!user) return back('error');
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    const tokenHash = await sha256(token);
    await withDb(env, db => db.batch([
      db.prepare('DELETE FROM downloadstarry_sessions WHERE expiresAt <= ?').bind(now),
      db.prepare('INSERT INTO downloadstarry_sessions (tokenHash, userId, expiresAt, createdAt) VALUES (?, ?, ?, ?)')
        .bind(tokenHash, user.id, now + TTL, now),
    ]));
    const response = back('ok');
    response.headers.set('Set-Cookie', cookie(token, TTL / 1000));
    return response;
  } catch (error) {
    console.error('login failed', error);
    return back('error');
  }
}

export async function logout(request, env) {
  const token = cookieToken(request);
  if (token) {
    await withDb(env, async db => db.prepare('DELETE FROM downloadstarry_sessions WHERE tokenHash = ?').bind(await sha256(token)).run());
  }
  return json({ok: true}, 200, {'Set-Cookie': cookie('', 0)});
}
