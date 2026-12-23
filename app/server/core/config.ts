import type { Env } from './env';
import { base64Url, randomToken } from './http';

/** 簽章用的金鑰：第一次用到時自動產生並存進資料庫，不必人工設定，也不會出現在程式碼裡。 */
let cached: { db: any; key: CryptoKey } | null = null;

async function signingKey(env: Env): Promise<CryptoKey> {
  if (cached?.db === env.DB) return cached!.key;
  await env.DB.prepare("INSERT OR IGNORE INTO app_config(key,value) VALUES('signing_key',?)").bind(randomToken()).run();
  const secret = await env.DB.prepare("SELECT value FROM app_config WHERE key='signing_key'").first('value');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  cached = { db: env.DB, key };
  return key;
}

export async function sign(env: Env, message: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await signingKey(env), new TextEncoder().encode(message));
  return base64Url(signature).slice(0, 32);
}

export async function verify(env: Env, message: string, signature: string): Promise<boolean> {
  const expected = await sign(env, message);
  if (expected.length !== signature.length) return false;
  let different = 0;
  for (let i = 0; i < expected.length; i += 1) different |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return different === 0;
}
