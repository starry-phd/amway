import { SignJWT, createRemoteJWKSet, errors, importPKCS8, jwtVerify, type JWTVerifyOptions } from 'jose';
import { WAYS, WAY_NAMES, type Way } from '../../shared/logins';
import { SITE, type Env } from './env';
import { HttpError, base64Url, randomToken } from './http';

/**
 * 寰宇、LINE、Apple 的登入（OpenID Connect 授權碼）。三家流程一樣，差別都寫在 PROVIDERS。
 * 寰宇的串接說明：https://id.hglobal1985.com/handoff/echo
 */
export type RedirectWay = Exclude<Way, 'google'>;
export type Identity = {
  subject: string; name: string; picture: string;
  /** 只拿來聯絡，不可以拿來認人、找舊帳號或合併；很多人沒有 */ email: string; emailVerified: boolean;
  /** 會員中心確認過是同一個人、以前在這裡用過的其他編號（他在會員中心合併過帳號才有） */ previous: string[];
};
/** 按下登入時產生，只放在那個瀏覽器的 Cookie，回來就清掉，所以只能用一次。link 是正在連結的會員代碼。 */
export type Attempt = { way: RedirectWay; state: string; nonce: string; verifier: string; link: string };

type Provider = {
  issuer: string; authorize: string; token: string; userinfo?: string; /** 前往之前先確認連得上 */ probe?: string;
  /** 會員的大頭照放在哪裡：是這裡的才會自動換新，自己上傳的不動。 */ pictures: string;
  scope: string; extra?: Record<string, string>; /** 不要跳去它的 App，留在原本的瀏覽器登入 */ stay?: Record<string, string>; pkce: boolean;
  /** 沒有設定好就是空的，這種登入方式不會出現。 */ client(env: Env): string;
  secret?(env: Env): Promise<string>;
  verify(token: string, env: Env, options: JWTVerifyOptions): Promise<{ payload: Record<string, any> }>;
};

const remote = (url: string) => createRemoteJWKSet(new URL(url), { timeoutDuration: 6000 });
const CENTER = 'https://id.hglobal1985.com', LINE = 'https://api.line.me/oauth2/v2.1', APPLE = 'https://appleid.apple.com';
const centerKeys = remote(`${CENTER}/oauth/jwks`), appleKeys = remote(`${APPLE}/auth/keys`);

/** Apple 的密碼要自己用私鑰簽，每次換登入碼時現做一張 5 分鐘的。貼上金鑰時換行常常會不見，所以重新排好。 */
async function appleSecret(env: Env) {
  const body = env.APPLE_PRIVATE_KEY!.replace(/-----[A-Z ]+-----|\\n|\s/g, '');
  const key = await importPKCS8(`-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`, 'ES256');
  return new SignJWT().setProtectedHeader({ alg: 'ES256', kid: env.APPLE_KEY_ID! }).setIssuer(env.APPLE_TEAM_ID!).setSubject(env.APPLE_CLIENT_ID!).setAudience(APPLE).setIssuedAt().setExpirationTime('5m').sign(key);
}

export const PROVIDERS: Record<RedirectWay, Provider> = {
  hglobal: {
    issuer: CENTER, authorize: `${CENTER}/oauth/authorize`, token: `${CENTER}/oauth/token`, userinfo: `${CENTER}/oauth/userinfo`, probe: `${CENTER}/.well-known/openid-configuration`,
    pictures: `${CENTER}/`, scope: 'openid profile email', pkce: true, client: () => 'echo',
    verify: (token, _, options) => jwtVerify(token, centerKeys, { ...options, algorithms: ['RS256'] })
  },
  line: {
    issuer: 'https://access.line.me', authorize: 'https://access.line.me/oauth2/v2.1/authorize', token: `${LINE}/token`,
    pictures: 'https://profile.line-scdn.net/', scope: 'openid profile', stay: { disable_auto_login: 'true' }, pkce: true, client: env => env.LINE_CHANNEL_SECRET ? env.LINE_CHANNEL_ID || '' : '',
    secret: async env => env.LINE_CHANNEL_SECRET!,
    verify: (token, env, options) => jwtVerify(token, new TextEncoder().encode(env.LINE_CHANNEL_SECRET!), { ...options, algorithms: ['HS256'] })
  },
  apple: {
    // 要拿到名字，Apple 規定用 POST 送回來（form_post），而且只有第一次會給
    issuer: APPLE, authorize: `${APPLE}/auth/authorize`, token: `${APPLE}/auth/token`, pictures: `${APPLE}/`, scope: 'name', extra: { response_mode: 'form_post' }, pkce: false,
    client: env => env.APPLE_PRIVATE_KEY && env.APPLE_KEY_ID && env.APPLE_TEAM_ID ? env.APPLE_CLIENT_ID || '' : '', secret: appleSecret,
    verify: (token, _, options) => jwtVerify(token, appleKeys, { ...options, algorithms: ['RS256'] })
  }
};
export const isRedirectWay = (way: string): way is RedirectWay => Object.hasOwn(PROVIDERS, way);
/** 目前開放的登入方式：LINE、Apple 要先在 Cloudflare 放好金鑰才會出現。 */
export const openWays = (env: Env): Way[] => WAYS.filter(way => !isRedirectWay(way) || PROVIDERS[way].client(env));
const returnUrl = (way: RedirectWay) => `${SITE}/auth/${way}`; // 和各家後台登記的要一字不差

export const unavailable = (way: Way) => new HttpError(503, `暫時不能用${label(way)}登入，請等一下再試`, 'LOGIN_UNAVAILABLE');
export const expired = () => new HttpError(401, '登入逾時，請再試一次', 'LOGIN_REJECTED');
const rejected = (way: Way) => new HttpError(401, `${label(way)}驗證失敗，請重新登入`, 'LOGIN_REJECTED');
/** 英文名稱和中文字之間空一格 */
export const label = (way: Way) => /^[A-Z]/i.test(WAY_NAMES[way]) ? ` ${WAY_NAMES[way]} ` : WAY_NAMES[way];

/** 連不上、太久沒回應、429、5xx 都是「暫時不能用」；其他狀況交給呼叫的地方判斷。 */
async function ask(way: RedirectWay, url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) }).catch(() => { throw unavailable(way); });
  if (response.status === 429 || response.status >= 500) throw unavailable(way);
  return response;
}

/** 前往對方登入頁的網址，和這一次的一次性資料。 */
export async function begin(env: Env, way: RedirectWay, link: string, stay = false): Promise<{ url: string; attempt: Attempt }> {
  const provider = PROVIDERS[way], client = provider.client(env);
  if (!client) throw new HttpError(404, `還沒有開放用${label(way)}登入`, 'NOT_FOUND');
  // 不要把人帶去打不開的網頁
  if (provider.probe && !(await ask(way, provider.probe)).ok) throw unavailable(way);
  const attempt: Attempt = { way, state: randomToken(), nonce: randomToken(), verifier: randomToken(), link };
  const challenge = base64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(attempt.verifier)));
  const query = new URLSearchParams({
    response_type: 'code', client_id: client, redirect_uri: returnUrl(way), scope: provider.scope, state: attempt.state, nonce: attempt.nonce,
    ...(provider.pkce && { code_challenge: challenge, code_challenge_method: 'S256' }), ...provider.extra, ...(stay && provider.stay)
  });
  return { url: `${provider.authorize}?${query}`, attempt };
}

/** Apple 第一次登入時另外附上的名字：中文姓在前、不空格。 */
function appleName(raw: string | null): string {
  try {
    const { firstName = '', lastName = '' } = JSON.parse(raw || '').name;
    return /[\u3400-\u9fff]/.test(`${firstName}${lastName}`) ? `${lastName}${firstName}` : `${firstName} ${lastName}`;
  } catch { return ''; }
}

const SUBJECT = /^[\w.:|-]{1,150}$/;

/** 拿登入碼換身分。認人只看 subject；名字和大頭照沒有也能登入。 */
export async function identify(env: Env, attempt: Attempt, code: string, user: string | null): Promise<Identity> {
  const { way } = attempt, provider = PROVIDERS[way], client = provider.client(env);
  const response = await ask(way, provider.token, { method: 'POST', body: new URLSearchParams({
    grant_type: 'authorization_code', code, redirect_uri: returnUrl(way), client_id: client,
    ...(provider.pkce && { code_verifier: attempt.verifier }), ...(provider.secret && { client_secret: await provider.secret(env) })
  }) });
  const tokens: any = await response.json().catch(() => null);
  // invalid_client 是金鑰設定錯了，使用者再試也沒用，要留下紀錄才查得到（不記登入碼和憑證）
  if (tokens?.error === 'invalid_client') { console.error('login misconfigured', way); throw unavailable(way); }
  if (!response.ok || !tokens?.id_token) throw expired();
  const { payload } = await provider.verify(tokens.id_token, env, { issuer: provider.issuer, audience: client, requiredClaims: ['sub', 'exp', 'nonce'] }).catch(error => {
    // 拿不到公鑰是對方暫時連不上；其餘是憑證本身不對
    const unreachable = !(error instanceof errors.JOSEError) || ['ERR_JWKS_TIMEOUT', 'ERR_JOSE_GENERIC', 'ERR_JWKS_INVALID'].includes(error.code);
    throw unreachable ? unavailable(way) : rejected(way);
  });
  if (payload.nonce !== attempt.nonce || !SUBJECT.test(payload.sub)) throw rejected(way);
  let profile = payload;
  if (provider.userinfo && (!payload.name || !payload.picture || !payload.email) && tokens.access_token) {
    const more: any = await ask(way, provider.userinfo, { headers: { Authorization: `Bearer ${tokens.access_token}` } }).then(answer => answer.ok ? answer.json() : null).catch(() => null);
    if (more?.sub === payload.sub) profile = { ...more, ...payload };
  }
  const picture = String(profile.picture || ''), name = String(profile.name || (way === 'apple' ? appleName(user) : ''));
  const email = String(profile.email || '').trim(), previous = Array.isArray(profile.previous_subs) ? profile.previous_subs : [];
  return {
    subject: payload.sub, email: /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(email) ? email : '', emailVerified: profile.email_verified === true,
    previous: [...new Set(previous.filter((sub: unknown): sub is string => typeof sub === 'string' && SUBJECT.test(sub) && sub !== payload.sub))].slice(0, 20),
    name: name.trim().slice(0, 60), picture: /^https:\/\/\S{1,2000}$/.test(picture) ? picture : ''
  };
}
