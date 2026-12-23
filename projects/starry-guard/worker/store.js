/** 保全的紀錄：一張小表，一列一件事。繁星捕手只讀 pause:download 與 status。 */
const TABLE = 'CREATE TABLE IF NOT EXISTS starryguard_state (name TEXT PRIMARY KEY, value TEXT NOT NULL, updatedAt INTEGER NOT NULL)';

/** 第一次使用時才建立資料表。 */
const withTable = (db, run) => run().catch(async error => {
  if (!/no such table/.test(String(error?.message))) throw error;
  await db.prepare(TABLE).run();
  return run();
});

export async function load(db) {
  const {results} = await withTable(db, () => db.prepare('SELECT name, value FROM starryguard_state').all());
  return Object.fromEntries(results.map(({name, value}) => [name, JSON.parse(value)]));
}

export const save = (db, name, value) => withTable(db, () => db.prepare(`INSERT INTO starryguard_state (name, value, updatedAt) VALUES (?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`).bind(name, JSON.stringify(value), Date.now()).run());

const encoder = new TextEncoder();
const base64 = bytes => btoa(String.fromCharCode(...bytes));
const bytes = text => Uint8Array.from(atob(text), letter => letter.charCodeAt(0));

async function cipher(secret) {
  if (!secret || secret.length < 32) throw new Error('SECRET is missing');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encoder.encode(secret)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** 金鑰加密後才存進資料庫。 */
export async function seal(secret, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return {iv: base64(iv), data: base64(new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await cipher(secret), encoder.encode(text))))};
}

export async function open(secret, {iv, data}) {
  return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes(iv)}, await cipher(secret), bytes(data)));
}
