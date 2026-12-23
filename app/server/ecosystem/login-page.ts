import { GOOGLE_CLIENT_IDS } from '../core/env';
import { base64Url } from '../core/http';

/**
 * 繁星通行證的登入頁。登入後帶著一次性登入碼回到指定的 App；
 * 有 opener 時是繁星主站開的小視窗，登入後通知主站並關閉。
 */
export function loginPage(app: { id: string; label: string }, options: { choose: boolean; opener?: string }): Response {
  const nonce = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const config = JSON.stringify({ app: app.id, label: app.label, client: GOOGLE_CLIENT_IDS[0], ...options }).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark"><title>登入${app.label}</title>
<style>
*{box-sizing:border-box}html{background:#070a1c;color:#f6f4ff;font:17px/1.6 system-ui,-apple-system,"Noto Sans TC","PingFang TC",sans-serif}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:radial-gradient(90% 60% at 50% 0,#3a2a78 0,transparent 70%),radial-gradient(60% 50% at 90% 100%,#5c2150 0,transparent 70%)}
main{width:100%;max-width:400px;padding:36px 24px;text-align:center;border-radius:28px;background:#11152fd9;border:1px solid #ffffff24;box-shadow:0 30px 80px #0008}
svg{width:64px;height:64px;margin-bottom:12px}h1{margin:0 0 20px;font-size:26px}#google{min-height:44px;display:flex;justify-content:center;color-scheme:light}
#status{min-height:28px;margin:16px 0 0;color:#cfc9ee}#status.error{color:#ffb4c0}button{margin-top:12px;min-height:48px;padding:0 28px;border:0;border-radius:99px;background:#ffd56b;color:#2b1a05;font:700 17px inherit;cursor:pointer}
</style><script src="https://accounts.google.com/gsi/client" async defer></script></head>
<body><main><svg viewBox="0 0 64 64" aria-hidden="true"><path fill="#ffd56b" d="M32 4c3 17 8 23 26 28-18 5-23 11-26 28-3-17-8-23-26-28 18-5 23-11 26-28Z"/></svg>
<h1>登入${app.label}</h1><div id="google"></div><p id="status" role="status">準備中…</p><button id="retry" hidden>再試一次</button></main>
<script nonce="${nonce}">
const config=${config},status=document.getElementById('status'),google_=document.getElementById('google'),retry=document.getElementById('retry');
const say=(text,error)=>{status.textContent=text;status.className=error?'error':'';retry.hidden=!error};
const call=async(path,body)=>{const response=await fetch(path,{method:body?'POST':'GET',cache:'no-store',headers:{'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'服務暫時忙碌，請稍後再試');return data};
const enter=async user=>{
  if(config.opener){say('登入成功，可以關閉這個視窗');if(window.opener){window.opener.postMessage({type:'starry-id-login-success',user},config.opener);setTimeout(()=>close(),600)}return}
  say('正在進入'+config.label+'…');location.replace((await call('/api/apps/'+config.app+'/ticket',{})).redirect)};
const showGoogle=()=>{if(!window.google?.accounts?.id)return setTimeout(showGoogle,80);
  google.accounts.id.initialize({client_id:config.client,ux_mode:'popup',itp_support:true,callback:async({credential})=>{say('登入中…');try{await enter((await call('/api/google-sync',{credential,appId:config.app})).user)}catch(error){say(error.message,true)}}});
  google.accounts.id.renderButton(google_,{theme:'filled_blue',size:'large',shape:'pill',text:'continue_with',locale:'zh_TW',width:Math.max(220,Math.min(320,google_.clientWidth))});say('請選擇 Google 帳號')};
retry.onclick=()=>location.reload();
(async()=>{if(!config.opener&&!config.choose){try{const session=await call('/api/ecosystem/session');if(session.authenticated)return await enter(session.user)}catch(error){say(error.message,true);return showGoogle()}}showGoogle()})();
</script></body></html>`;
  return new Response(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    // 小視窗要能通知開啟它的繁星主站，所以不能隔離 opener
    'Cross-Origin-Opener-Policy': options.opener ? 'unsafe-none' : 'same-origin-allow-popups',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}' https://accounts.google.com/gsi/client; style-src 'unsafe-inline' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; img-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  } });
}
