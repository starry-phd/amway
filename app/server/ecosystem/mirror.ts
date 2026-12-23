import { numerology, parseBirthday } from '../../shared/numerology';
import { DAY, taiwanDay } from '../../shared/time';
import { balanceOf, record } from '../core/ledger';
import type { Env } from '../core/env';
import { HttpError, json, randomToken, sha256 } from '../core/http';
import { mayUse } from './session';

/** 繁星心鏡。它的網頁先來拿 24 小時通行碼，它的伺服器再帶著通行碼（經由 Cloudflare 內部連線）讀會員資料、記電池。 */
const APP = 'starry-mirror';
const MAX_UNITS = 1000;

function chart(birthday: string, talent: unknown, life: unknown) {
  const result = numerology(birthday);
  if (!result && !talent && !life) return null;
  const counts = result?.counts || {};
  const lines = [[1, 2, 3], [4, 5, 6], [7, 8, 9], [1, 4, 7], [2, 5, 8], [3, 6, 9], [1, 5, 9], [3, 5, 7]];
  const lifeNumber = String(life || result?.lifeNumber || '') || null;
  return {
    lifeNumber, destinyNumber: lifeNumber, talentNumber: String(talent || result?.talentNumber || '') || null,
    missingNumbers: Object.keys(counts).filter(key => !counts[Number(key)]).map(Number), numberCounts: counts,
    connections: lines.filter(line => line.every(value => counts[value] > 0)).map(line => line.join('-'))
  };
}

async function identityOf(env: Env, userId: string) {
  const row = await env.STARRY_ID_DB.prepare(`SELECT u.id,p.*,EXISTS(SELECT 1 FROM app_memberships m WHERE m.userId=u.id AND m.appId='starry-id' AND m.status='active' AND m.role='super-admin') AS isSuperAdmin
    FROM users u LEFT JOIN profiles p ON p.userId=u.id WHERE u.id=? AND u.status='active'`).bind(userId).first();
  if (!row) return null;
  const text = (key: string) => String(row[key] ?? '').trim();
  return {
    userId: row.id, birthday: text('birthday'), name: text('name'), rank: text('rank'), approvedRank: text('approvedRank'),
    rankApproved: Boolean(row.rankApproved), isSuperAdmin: Boolean(row.isSuperAdmin), balanceUnits: await balanceOf(env, userId),
    numerology: chart(text('birthday'), row.talentNumber, row.lifeNumber),
    profile: {
      name: text('name'), rank: text('approvedRank') || text('rank'), residence: text('residence'), center: text('center'), joinReason: text('joinReason'),
      stayReason: text('stayReason'), motto: text('motto'), zodiac: text('zodiac'), talentNumber: row.talentNumber ?? null, lifeNumber: row.lifeNumber ?? null
    }
  };
}

export async function mirrorSession(env: Env, userId: string) {
  if (!await mayUse(env, userId, APP)) throw new HttpError(403, '您沒有使用權限', 'APP_ACCESS_DENIED');
  const token = randomToken();
  const now = Date.now();
  await env.STARRY_ID_DB.batch([
    env.STARRY_ID_DB.prepare('DELETE FROM app_access_tokens WHERE expiresAt<=? OR (userId=? AND appId=?)').bind(now, userId, APP),
    env.STARRY_ID_DB.prepare('INSERT INTO app_access_tokens(tokenHash,userId,appId,expiresAt,createdAt) VALUES(?,?,?,?,?)').bind(await sha256(token), userId, APP, now + DAY, now)
  ]);
  return { authenticated: true, token, expiresAt: now + DAY, identity: await identityOf(env, userId) };
}

type Identity = NonNullable<Awaited<ReturnType<typeof identityOf>>>;

const actions: Record<string, (env: Env, identity: Identity, input: any) => Promise<unknown>> = {
  verify: async (_env, identity) => ({ authenticated: true, identity }),

  /** 給 AI 解讀用的背景：自己寫過的心得、聽過的演講。 */
  context: async (env, identity) => {
    const id = await env.DB.prepare('SELECT id FROM users WHERE centralId=?').bind(identity.userId).first('id') || identity.userId;
    const [comments, listened] = await env.DB.batch([
      env.DB.prepare("SELECT content FROM comments WHERE authorId=? AND TRIM(content)<>'' ORDER BY COALESCE(createdAt,0) DESC LIMIT 30").bind(id),
      env.DB.prepare('SELECT t.title FROM listens l JOIN tracks t ON t.id=l.trackId WHERE l.listener=? ORDER BY l.lastAt DESC LIMIT 30').bind(id)
    ]);
    const { userId, name, rank, approvedRank, isSuperAdmin, balanceUnits, profile, numerology: chartData } = identity;
    return { identity: { userId, name, rank: approvedRank || rank, isSuperAdmin, balanceUnits }, profile, numerology: chartData,
      comments: comments.results.map((row: any) => row.content.trim()), listenedTitles: listened.results.map((row: any) => row.title) };
  },

  /** 只能補填還空著的生日，不能改已經有的。 */
  birthday: async (env, identity, input) => {
    if (identity.birthday) return { success: true, birthday: identity.birthday, alreadySaved: true, numerology: identity.numerology };
    const birthday = parseBirthday(input.birthday);
    if (!birthday || birthday < '1900-01-01' || birthday > taiwanDay()) throw new HttpError(400, '請選擇有效的出生年月日');
    const result = numerology(birthday)!;
    const now = Date.now();
    await env.STARRY_ID_DB.batch([
      env.STARRY_ID_DB.prepare(`INSERT INTO profile_audit_logs(id,userId,appId,actorUserId,fieldName,oldValue,newValue,createdAt)
        SELECT ?1,userId,'${APP}',userId,'birthday','',?2,?3 FROM profiles WHERE userId=?4 AND COALESCE(TRIM(birthday),'')=''`).bind(crypto.randomUUID(), birthday, now, identity.userId),
      env.STARRY_ID_DB.prepare("UPDATE profiles SET birthday=?,zodiac=?,talentNumber=?,lifeNumber=?,updatedAt=? WHERE userId=? AND COALESCE(TRIM(birthday),'')=''")
        .bind(birthday, result.zodiac, result.talentNumber, result.lifeNumber, now, identity.userId)
    ]);
    return { success: true, birthday, numerology: chart(birthday, result.talentNumber, result.lifeNumber) };
  },

  /** 心鏡有會員互動時，回聲的背景 AI 工作會先讓路。 */
  'ai-activity': async env => {
    await env.STARRY_ID_DB.prepare("INSERT INTO starry_ai_activity(taskId,lastStartedAt) VALUES('mirror.reading',?) ON CONFLICT(taskId) DO UPDATE SET lastStartedAt=excluded.lastStartedAt").bind(Date.now()).run();
    return { ok: true };
  },

  battery: async (env, identity, input) => {
    const units = Number(input.deltaUnits);
    const key = String(input.uniqueKey || '').trim().slice(0, 220);
    if (!Number.isSafeInteger(units) || !units || Math.abs(units) > MAX_UNITS || !key.startsWith('mirror:')) throw new HttpError(400, 'invalid_battery_request');
    const result = await record(env, {
      account: identity.userId, units, key, app: APP, type: String(input.type || 'starry_mirror').slice(0, 80), label: '繁星心鏡', actor: identity.userId,
      sourceId: String(input.sourceId || '').slice(0, 180) || undefined, description: String(input.description || '繁星心鏡電池異動').slice(0, 180)
    });
    if (result.status === 'insufficient') return json({ error: 'insufficient_battery', balanceUnits: result.balance }, 402);
    return { success: true, duplicate: result.status === 'duplicate', deltaUnits: result.units, balanceUnits: result.balance };
  }
};

/** 只有綁定這個服務的 Worker 能用 starry-id.internal 連進來，外部網路到不了。 */
export async function mirrorInternal(request: Request, env: Env, path: string): Promise<Response> {
  const action = actions[path.replace('/internal/starry-mirror/', '')];
  if (!action || request.method !== 'POST') return json({ error: 'not_found' }, 404);
  const token = /^Bearer\s+([A-Za-z0-9_-]{30,200})$/i.exec(request.headers.get('Authorization') || '')?.[1] || '';
  const userId = token && await env.STARRY_ID_DB.prepare('SELECT userId FROM app_access_tokens WHERE tokenHash=? AND appId=? AND expiresAt>?').bind(await sha256(token), APP, Date.now()).first('userId');
  const identity = userId && await mayUse(env, userId, APP) ? await identityOf(env, userId) : null;
  if (!identity) return json({ error: 'invalid_app_session', authenticated: false }, 401);
  const result = await action(env, identity, await request.json().catch(() => ({})));
  return result instanceof Response ? result : json(result);
}
