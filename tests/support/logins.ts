import { createHash, randomUUID } from 'node:crypto';
import { exportJWK, exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from 'jose';

export type LoginPerson = { sub: string; name?: string; picture?: string; email?: string; email_verified?: boolean; previous_subs?: unknown };
type Way = 'hglobal' | 'line' | 'apple';
const ISSUER = 'https://id.hglobal1985.com';
const CENTERS: Record<Way, { issuer: string; client: string; authorize: string }> = {
  hglobal: { issuer: ISSUER, client: 'echo', authorize: `${ISSUER}/oauth/authorize` },
  line: { issuer: 'https://access.line.me', client: '2001234567', authorize: 'https://access.line.me/oauth2/v2.1/authorize' },
  apple: { issuer: 'https://appleid.apple.com', client: 'phd.starry.echo', authorize: 'https://appleid.apple.com/auth/authorize' }
};

/** 假的寰宇、LINE、Apple 登入：照各家的規定檢查金鑰、PKCE、轉回網址，登入碼只能換一次。 */
export async function fakeLogins() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const stranger = await generateKeyPair('RS256');
  const team = await generateKeyPair('ES256', { extractable: true });
  const jwk = { ...await exportJWK(publicKey), kid: 'test', alg: 'RS256', use: 'sig' };
  const codes = new Map<string, { way: Way; person: LoginPerson; query: URLSearchParams }>();
  const secret = 'line-secret-for-tests-0123456789';
  const center = {
    /** 放進伺服器的金鑰。Apple 的換行故意弄成一行，貼到 Cloudflare 時常常會變這樣。 */
    env: { LINE_CHANNEL_ID: CENTERS.line.client, LINE_CHANNEL_SECRET: secret, APPLE_CLIENT_ID: CENTERS.apple.client, APPLE_TEAM_ID: 'TEAM123456', APPLE_KEY_ID: 'KEY1234567', APPLE_PRIVATE_KEY: (await exportPKCS8(team.privateKey)).replace(/\n/g, ' ') },
    /** 回什麼狀態：0 是連不上。 */ down: null as number | null,
    /** 只讓某一個網址壞掉 */ broken: '',
    /** 改掉發出來的憑證，測試驗證有沒有做 */ claims: {} as Record<string, unknown>, forged: false, calls: [] as string[],
    /** 使用者在對方網站按同意（或取消）之後，瀏覽器會送出的請求。Apple 是用 POST。 */
    approve(authorizeUrl: string, person: LoginPerson | null, error?: string): { path: string; form?: Record<string, string> } {
      const url = new URL(authorizeUrl), query = url.searchParams, way = (Object.keys(CENTERS) as Way[]).find(way => authorizeUrl.startsWith(`${CENTERS[way].authorize}?`))!;
      const back = new URLSearchParams({ state: query.get('state')!, ...(way === 'hglobal' && { iss: ISSUER }) });
      if (person) { const code = randomUUID(); codes.set(code, { way, person, query }); back.set('code', code); }
      else back.set('error', error || { hglobal: 'access_denied', line: 'ACCESS_DENIED', apple: 'user_cancelled_authorize' }[way]);
      const path = new URL(query.get('redirect_uri')!).pathname;
      if (query.get('response_mode') !== 'form_post') return { path: `${path}?${back}` };
      if (person?.name) back.set('user', JSON.stringify({ name: { firstName: person.name.slice(1), lastName: person.name[0] } }));
      return { path, form: Object.fromEntries(back) };
    }
  };
  /** 照各家的規定檢查伺服器有沒有出示正確的金鑰。 */
  const trusted = async (way: Way, form: URLSearchParams) => {
    if (form.get('client_id') !== CENTERS[way].client) return false;
    if (way === 'line') return form.get('client_secret') === secret;
    if (way === 'hglobal') return !form.has('client_secret');
    return jwtVerify(form.get('client_secret') || '', team.publicKey, { issuer: 'TEAM123456', subject: CENTERS.apple.client, audience: CENTERS.apple.issuer, algorithms: ['ES256'] }).then(({ protectedHeader }) => protectedHeader.kid === 'KEY1234567', () => false);
  };
  const real = globalThis.fetch;
  globalThis.fetch = async (input: any, init?: any) => {
    const url = new URL(String(input?.url || input));
    const way: Way | undefined = url.origin === ISSUER ? 'hglobal' : url.origin === 'https://api.line.me' ? 'line' : url.origin === 'https://appleid.apple.com' ? 'apple' : undefined;
    if (!way) return real(input, init);
    center.calls.push(url.pathname);
    if (center.down !== null || center.broken === url.pathname) { if (!center.down) throw new TypeError('fetch failed'); return new Response('busy', { status: center.down }); }
    if (url.pathname === '/.well-known/openid-configuration') return Response.json({ issuer: ISSUER });
    if (url.pathname === '/oauth/jwks' || url.pathname === '/auth/keys') return Response.json({ keys: [jwk] });
    if (url.pathname === '/oauth/userinfo') return Response.json(JSON.parse(atob(new Headers(init.headers).get('Authorization')!.slice(7))));
    if (!['/oauth/token', '/oauth2/v2.1/token', '/auth/token'].includes(url.pathname)) return new Response('not found', { status: 404 });
    const form = new URLSearchParams(String(init.body)), saved = codes.get(form.get('code')!);
    if (!await trusted(way, form)) return Response.json({ error: 'invalid_client' }, { status: 401 });
    codes.delete(form.get('code')!);
    const challenge = saved?.query.get('code_challenge'), proof = createHash('sha256').update(form.get('code_verifier') || '').digest('base64url');
    if (!saved || saved.way !== way || form.get('redirect_uri') !== saved.query.get('redirect_uri') || challenge && challenge !== proof) return Response.json({ error: 'invalid_grant' }, { status: 400 });
    const { name, ...bare } = saved.person; // Apple 的憑證裡沒有名字
    const alg = way === 'line' ? 'HS256' : 'RS256', key = way === 'line' ? new TextEncoder().encode(center.forged ? `${secret}x` : secret) : center.forged ? stranger.privateKey : privateKey;
    const id_token = await new SignJWT({ nonce: saved.query.get('nonce')!, ...(way === 'apple' ? bare : saved.person), ...center.claims }).setProtectedHeader({ alg, ...(way !== 'line' && { kid: 'test' }) })
      .setIssuer(String(center.claims.iss || CENTERS[way].issuer)).setAudience(String(center.claims.aud || CENTERS[way].client)).setIssuedAt().setExpirationTime(center.claims.exp as number || '5m').sign(key);
    return Response.json({ id_token, access_token: btoa(JSON.stringify({ sub: saved.person.sub })), token_type: 'Bearer' });
  };
  return center;
}
