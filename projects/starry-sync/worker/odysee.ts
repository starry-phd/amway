// Odysee 沒有公開的上傳 API 文件；流程依官方技術參考（odysee.com/$/llms.txt）與官網前端程式。
// 登入主機 api.odysee.com 會擋掉所有從 Cloudflare Workers 發出的連線，也不允許其他網站從瀏覽器登入，
// 所以由使用者貼上自己的 auth_token；驗證與上傳都走沒有這個限制的 api.na-backend.odysee.com。
// 不匯入任何 Worker 模組，方便直接以 node --test 測試。
const PROXY = 'https://api.na-backend.odysee.com/api/v1/proxy';

export type Channel = { id: string; name: string };

/** auth_token 沒有登入、已登出或貼錯。 */
export class NotSignedIn extends Error {}

export async function proxy(token: string, method: string, params: unknown, fetcher: typeof fetch = fetch) {
  const response = await fetcher(`${PROXY}?m=${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Lbry-Auth-Token': token },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: Date.now() }),
  });
  const body: any = await response.json().catch(() => ({}));
  const reason = String(body.error?.message || body.error || (response.ok ? '' : `Odysee HTTP ${response.status}`));
  if (/authentication required|could not authenticate/i.test(reason)) throw new NotSignedIn(reason);
  if (reason) throw new Error(reason);
  return body.result;
}

export async function channels(token: string, fetcher: typeof fetch = fetch): Promise<Channel[]> {
  const result = await proxy(token, 'channel_list', { page: 1, page_size: 50, resolve: true }, fetcher);
  return (result?.items || []).map((item: any) => ({ id: String(item.claim_id), name: String(item.value?.title || item.name) }));
}
