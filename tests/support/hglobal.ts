import { createHash, randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const ISSUER = 'https://id.hglobal1985.com';
export type HglobalPerson = { sub: string; name?: string; picture?: string };

/** 假的寰宇會員中心：照串接說明檢查 PKCE、轉回網址，登入碼只能換一次。 */
export async function fakeHglobal() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const stranger = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'test', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { person: HglobalPerson; query: URLSearchParams }>();
  const center = {
    /** 回什麼狀態：0 是連不上。 */ down: null as number | null,
    /** 只讓某一個網址壞掉 */ broken: '',
    /** 改掉發出來的憑證，測試驗證有沒有做 */ claims: {} as Record<string, unknown>, forged: false, calls: [] as string[],
    /** 會員在會員中心按同意（或取消）之後，瀏覽器會被帶去的網址。 */
    approve(authorizeUrl: string, person: HglobalPerson | null, error = 'access_denied'): string {
      const query = new URL(authorizeUrl).searchParams;
      const back = new URLSearchParams({ state: query.get('state')!, iss: ISSUER });
      if (person) { const code = randomUUID(); codes.set(code, { person, query }); back.set('code', code); } else back.set('error', error);
      return `${new URL(query.get('redirect_uri')!).pathname}?${back}`;
    }
  };
  const real = globalThis.fetch;
  globalThis.fetch = async (input: any, init?: any) => {
    const url = new URL(String(input?.url || input));
    if (url.origin !== ISSUER) return real(input, init);
    center.calls.push(url.pathname);
    if (center.down !== null || center.broken === url.pathname) { if (!center.down) throw new TypeError('fetch failed'); return new Response('busy', { status: center.down }); }
    if (url.pathname === '/.well-known/openid-configuration') return Response.json({ issuer: ISSUER });
    if (url.pathname === '/oauth/jwks') return Response.json({ keys: [jwk] });
    if (url.pathname === '/oauth/userinfo') return Response.json(JSON.parse(atob(new Headers(init.headers).get('Authorization')!.slice(7))));
    const form = new URLSearchParams(String(init.body)), saved = codes.get(form.get('code')!);
    codes.delete(form.get('code')!);
    const challenge = createHash('sha256').update(form.get('code_verifier') || '').digest('base64url');
    if (!saved || form.get('client_id') !== 'echo' || form.get('redirect_uri') !== saved.query.get('redirect_uri') || challenge !== saved.query.get('code_challenge')) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const id_token = await new SignJWT({ nonce: saved.query.get('nonce')!, ...saved.person, ...center.claims }).setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer(String(center.claims.iss || ISSUER)).setAudience(String(center.claims.aud || 'echo')).setIssuedAt().setExpirationTime(center.claims.exp as number || '5m').sign(center.forged ? stranger.privateKey : privateKey);
    return Response.json({ id_token, access_token: btoa(JSON.stringify({ sub: saved.person.sub })), token_type: 'Bearer' });
  };
  return center;
}
