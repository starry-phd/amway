// 暫時的診斷：只用匿名身分，回報每一步的狀態，不含任何權杖。查明原因後移除。
export async function odyseeCheck() {
  const out: unknown[] = [];
  const hide = (text: string) => text.replace(/"auth_token":\s*"[^"]*"/g, '"auth_token":"***"').replace(/\s+/g, ' ').slice(0, 220);
  const ask = async (name: string, url: string, init: RequestInit) => {
    try {
      const response = await fetch(url, init), text = await response.text();
      out.push({ name, status: response.status, type: response.headers.get('content-type'), server: response.headers.get('server'), mitigated: response.headers.get('cf-mitigated'), text: hide(text) });
      return text;
    } catch (error) { out.push({ name, thrown: String(error).slice(0, 200) }); return ''; }
  };
  const form = (data: Record<string, string>) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(data).toString() });
  const appId = `odyseecom${Array.from(crypto.getRandomValues(new Uint8Array(28)), b => b.toString(16).padStart(2, '0')).join('')}`.slice(0, 66);
  const made = await ask('new', 'https://api.odysee.com/user/new', form({ auth_token: '', language: 'zh-Hant', app_id: appId }));
  const token = /"auth_token":\s*"([^"]+)"/.exec(made)?.[1] || 'none';
  await ask('me', 'https://api.odysee.com/user/me', form({ auth_token: token }));
  await ask('signin', 'https://api.odysee.com/user/signin', form({ auth_token: token, email: 'nobody@example.com', password: 'not-a-real-one' }));
  await ask('channels', 'https://api.na-backend.odysee.com/api/v1/proxy?m=channel_list', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Lbry-Auth-Token': token }, body: JSON.stringify({ jsonrpc: '2.0', method: 'channel_list', params: { page: 1, page_size: 50, resolve: true }, id: Date.now() }) });
  await ask('upload token', 'https://api.na-backend.odysee.com/api/v1/asynqueries/uploads/', { method: 'POST', headers: { 'X-Lbry-Auth-Token': token } });
  await ask('tus host', 'https://uploads-v4.na-backend.odysee.com/v1/uploads/', { method: 'OPTIONS' });
  await ask('thumbs', 'https://thumbs.odycdn.com/upload', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'upload=Upload' });
  return Response.json(out, { headers: { 'Cache-Control': 'no-store' } });
}
