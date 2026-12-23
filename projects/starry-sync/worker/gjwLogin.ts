// 乾淨世界只讓通過審核的應用程式登入。沒通過時它只顯示英文的「Invalid Request」，看不出原因，所以先問一次再把使用者送過去。
// 不匯入任何 Worker 模組，方便直接以 node --test 測試。
const APPS = 'https://www.ganjingworld.com/developers/apps';
const SCOPES = ['user.read', 'content.read', 'content.write', 'media.read', 'media.write', 'playlist.read', 'playlist.write'];

export const authorizeUrl = (appId: string, origin: string, state: string, challenge: string) => `https://www.ganjingworld.com/v1/oauth2/authorize?${new URLSearchParams({
  client_id: appId, redirect_uri: `${origin}/api/auth/gjw/callback`, response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256',
})}`;

/** 應用程式通過審核了嗎？只有明確的 400 才算沒通過；連不上或其他狀況是 null，不下結論。 */
export async function approved(url: string, fetcher: typeof fetch = fetch): Promise<boolean | null> {
  try {
    const { status } = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    return status === 400 ? false : status < 400 ? true : null;
  } catch {
    return null;
  }
}

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export const reviewPage = (appId: string, origin: string) => `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>乾淨世界還沒核准這個應用程式</title>
<style>:root{color-scheme:dark}body{margin:0;background:#0b0c0f;color:#f4f5f7;font:17px/1.8 "Noto Sans TC",system-ui,sans-serif}main{max-width:640px;margin:auto;padding:40px 20px}h1{font-size:26px;line-height:1.4}h2{font-size:19px;margin-top:32px}li{margin:8px 0}code{background:#22252e;padding:2px 7px;border-radius:6px;overflow-wrap:anywhere}a{color:#aeb8ff}.go{display:inline-block;margin:8px 12px 0 0;padding:11px 20px;border-radius:12px;background:#5b5cf0;color:#fff;text-decoration:none}.back{background:#22252e}</style></head>
<body><main><h1>乾淨世界還沒核准這個應用程式</h1>
<p>通過審核之前，不管用哪個帳號都無法連接，重新按也一樣。</p>
<h2>現在要做的事</h2>
<ol><li>在乾淨世界登出，改登入<b>當初建立應用程式的帳號</b>。</li>
<li>打開開發者平台，點 App ID 是 <code>${escape(appId)}</code> 的應用程式。</li>
<li>確認 Redirect URL 是 <code>${escape(origin)}/api/auth/gjw/callback</code>，Redirect Domain Allow List 有 <code>${escape(origin)}</code>。</li>
<li>Scopes 勾選 ${SCOPES.map((scope) => `<code>${scope}</code>`).join('、')}，按「Update」。</li>
<li>按「Submit for review」送審。</li></ol>
<h2>狀態變成 Approved 或 Active 之後</h2>
<p>在乾淨世界登入要收影片的頻道帳號，再回來按一次「重新授權」。</p>
<a class="go" href="${APPS}" target="_blank" rel="noopener">打開開發者平台</a><a class="go back" href="/">回繁星共振</a>
</main></body></html>`;
