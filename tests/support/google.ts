import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { GOOGLE_CLIENT_IDS } from '../../app/server/core/env';

/** 假的 Google：攔下公鑰網址，並簽發可以通過驗證的登入憑證。 */
export async function fakeGoogle() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'test', alg: 'RS256', use: 'sig' };
  const real = globalThis.fetch;
  globalThis.fetch = async (input: any, init?: any) =>
    String(input?.url || input).includes('googleapis.com/oauth2') ? Response.json({ keys: [jwk] }) : real(input, init);
  return (claims: { sub: string; email: string; name?: string; picture?: string; email_verified?: boolean }, audience = GOOGLE_CLIENT_IDS[0]) =>
    new SignJWT({ email_verified: true, name: '測試會員', ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer('https://accounts.google.com').setAudience(audience).setIssuedAt().setExpirationTime('5m').sign(privateKey);
}
