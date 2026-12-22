// Odysee 沒有公開的上傳 API 文件；流程依官方技術參考（odysee.com/$/llms.txt）與官網前端程式。
// 不匯入任何 Worker 模組，方便直接以 node --test 測試。
const ACCOUNT = 'https://api.odysee.com';
const PROXY = 'https://api.na-backend.odysee.com/api/v1/proxy';

export type Channel = { id: string; name: string };
type Reply = { status: number; data: any; error: string };

async function account(path: string, form: Record<string, string>, fetcher: typeof fetch): Promise<Reply> {
  const response = await fetcher(`${ACCOUNT}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(),
  });
  const body: any = await response.json().catch(() => ({}));
  return { status: response.status, data: body.data, error: response.ok && body.success !== false ? '' : String(body.error || `HTTP ${response.status}`) };
}

export async function proxy(token: string, method: string, params: unknown, fetcher: typeof fetch = fetch) {
  const response = await fetcher(`${PROXY}?m=${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Lbry-Auth-Token': token },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: Date.now() }),
  });
  const body: any = await response.json().catch(() => ({}));
  if (!response.ok || body.error) throw new Error(String(body.error?.message || body.error || `Odysee HTTP ${response.status}`));
  return body.result;
}

export async function newToken(fetcher: typeof fetch = fetch): Promise<string> {
  const appId = `odyseecom${Array.from(crypto.getRandomValues(new Uint8Array(28)), b => b.toString(16).padStart(2, '0')).join('')}`.slice(0, 66);
  const made = await account('user/new', { auth_token: '', language: 'zh-Hant', app_id: appId }, fetcher);
  const token = String(made.data?.auth_token || '');
  if (made.error || !token) throw new Error('Odysee 暫時無法登入，請稍後再試');
  return token;
}

/** 'ok'：登入完成；'verify'：Odysee 寄了確認信，要先點信裡的連結；其他字串是錯誤原因。 */
export async function signIn(token: string, email: string, password: string, fetcher: typeof fetch = fetch): Promise<string> {
  const reply = await account('user/signin', { auth_token: token, email, password }, fetcher);
  if (!reply.error) return 'ok';
  if (reply.status === 409 || reply.status === 417) {
    await account('user_email/resend_token', { auth_token: token, email, only_if_expired: 'true' }, fetcher);
    return 'verify';
  }
  console.error('Odysee sign-in rejected', reply.status, reply.error);
  return reply.status >= 500 ? 'Odysee 暫時無法登入，請稍後再試' : 'Odysee 不接受這組 Email 或密碼';
}

export async function signedIn(token: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const me = await account('user/me', { auth_token: token }, fetcher);
  return !me.error && Boolean(me.data?.has_verified_email);
}

export async function channels(token: string, fetcher: typeof fetch = fetch): Promise<Channel[]> {
  const result = await proxy(token, 'channel_list', { page: 1, page_size: 50, resolve: true }, fetcher);
  return (result?.items || []).map((item: any) => ({ id: String(item.claim_id), name: String(item.value?.title || item.name) }));
}
