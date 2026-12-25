/**
 * 各平台的授權：加密後存在 downloadstarry_connections，只有這個 Worker 的 TOKEN_ENCRYPTION_KEY 解得開。
 * 權杖只在這裡解密，不會寫進紀錄，也不會送到瀏覽器（唯一的例外是把硬碟權杖交給自己的容器，見 copies.js）。
 */
import {withDb} from './db.js';

/** 平台不收這份授權，或根本還沒連接：要擁有者重新登入才會好。 */
export class NotConnected extends Error {}

const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decode = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
export const randomToken = (size = 32) => encode(crypto.getRandomValues(new Uint8Array(size)));
export const challengeOf = async verifier => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

async function key(env) {
  const raw = decode(String(env.TOKEN_ENCRYPTION_KEY || ''));
  if (raw.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes in base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** provider 也算進驗證：把一個平台的密文搬到另一個平台會解不開。 */
const using = (iv, provider) => ({name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(provider)});

async function seal(env, provider, text) {
  if (!text) return '';
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(using(iv, provider), await key(env), new TextEncoder().encode(text));
  return `${encode(iv)}.${encode(new Uint8Array(data))}`;
}

async function unseal(env, provider, text) {
  if (!text) return '';
  const [iv, data] = text.split('.').map(decode);
  return new TextDecoder().decode(await crypto.subtle.decrypt(using(iv, provider), await key(env), data));
}

const open = async (env, row) => row && {
  provider: row.provider, id: row.accountId, name: row.accountName, expiresAt: row.expiresAt,
  access: await unseal(env, row.provider, row.access), refresh: await unseal(env, row.provider, row.refresh),
};

/** 一份授權：{provider, id, name, access, refresh, expiresAt}，沒有就是 null。 */
export const read = async (env, provider) => open(env, await withDb(env, db => db.prepare('SELECT * FROM downloadstarry_connections WHERE provider = ?').bind(provider).first()));

/** 所有 YouTube 頻道，主要頻道（youtube）排第一，另外加入的是 youtube:頻道編號。 */
export const youtubeRows = env => withDb(env, async db => (await db.prepare(`SELECT provider, accountId, accountName, IFNULL((SELECT h.accountName FROM downloadstarry_connections h WHERE h.provider = 'handle:' || c.accountId), '') AS handle
  FROM downloadstarry_connections c WHERE provider >= 'youtube' AND provider < 'youtube;' ORDER BY provider`).all()).results);
/** YouTube 頻道的帳號代碼（例如 @amwaywechat）另外記一筆，YouTube 額度用完、問不到的時候才看得到。 */
export const keepHandle = (env, channel, handle) => withDb(env, db => db.prepare(`INSERT INTO downloadstarry_connections (provider, accountName, updatedAt) VALUES (?, ?, ?)
  ON CONFLICT(provider) DO UPDATE SET accountName = excluded.accountName, updatedAt = excluded.updatedAt`).bind(`handle:${channel}`, handle, Date.now()).run());

/** 沒有給 refresh 就保留原本的：Google 換發短期權杖時不會再給一次。expiresIn 是秒數。 */
export async function save(env, provider, {access, refresh = '', expiresIn = 0, id = '', name = ''}) {
  const now = Date.now(), sealed = [await seal(env, provider, access), await seal(env, provider, refresh)];
  await withDb(env, db => db.prepare(`INSERT INTO downloadstarry_connections (provider, accountId, accountName, access, refresh, expiresAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider) DO UPDATE SET accountId = excluded.accountId, accountName = excluded.accountName, access = excluded.access,
      refresh = CASE WHEN excluded.refresh = '' THEN refresh ELSE excluded.refresh END, expiresAt = excluded.expiresAt, updatedAt = excluded.updatedAt`)
    .bind(provider, String(id), String(name), ...sealed, now + expiresIn * 1000, now).run());
}

/** 帳號在平台上改了名稱。上傳紀錄靠名稱認頻道（youtube.js 的 channelLabel），要一起改，否則自動同步會以為那些影片還沒傳過。 */
export const rename = (env, provider, name, before, after) => withDb(env, db => db.batch([
  db.prepare('UPDATE downloadstarry_connections SET accountName = ? WHERE provider = ?').bind(name, provider),
  ...(before === after ? [] : [db.prepare("UPDATE downloadstarry_history SET quality = replace(quality, ?1, ?2) WHERE type = 'upload' AND instr(quality, ?1) > 0").bind(before, after)]),
]));

/** 只忘記這份授權，回傳那個帳號的編號。不向平台撤銷：同一個 Google 帳號的其他授權會一起失效。 */
export async function forget(env, provider) {
  const row = await withDb(env, db => db.prepare('DELETE FROM downloadstarry_connections WHERE provider = ? RETURNING accountId').bind(provider).first()), id = row?.accountId || '';
  if (id) await withDb(env, db => db.prepare('DELETE FROM downloadstarry_connections WHERE provider = ?').bind(`handle:${id}`).run());
  return id;
}

/** 還沒過期就直接用，快過期才用 renew(refresh) 換新的，回傳 {access, refresh, expiresIn}。 */
export async function accessToken(env, provider, renew) {
  const row = await read(env, provider);
  if (!row) throw new NotConnected(`${provider} is not connected`);
  if (row.expiresAt > Date.now() + 60000) return row.access;
  if (!row.refresh) throw new NotConnected(`${provider} has no refresh token`);
  const fresh = await renew(row.refresh);
  await save(env, provider, {...fresh, id: row.id, name: row.name});
  return fresh.access;
}

// ---------- 登入中的狀態 ----------

const LOGIN_MINUTES = 10;

/** 開始登入時記下來，回來時核對；用過就刪，10 分鐘後失效。 */
export async function rememberLogin(env, state, kind, details = {}) {
  const now = Date.now();
  await withDb(env, db => db.batch([
    db.prepare('DELETE FROM downloadstarry_logins WHERE expiresAt <= ?').bind(now),
    db.prepare('INSERT INTO downloadstarry_logins (state, kind, details, expiresAt) VALUES (?, ?, ?, ?)').bind(state, kind, JSON.stringify(details), now + LOGIN_MINUTES * 60000),
  ]));
}

export async function finishLogin(env, state) {
  const row = await withDb(env, db => db.prepare('DELETE FROM downloadstarry_logins WHERE state = ? AND expiresAt > ? RETURNING kind, details').bind(state, Date.now()).first());
  return row && {kind: row.kind, ...JSON.parse(row.details)};
}
