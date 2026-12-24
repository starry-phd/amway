import type { InAppInfo } from './inApp';

/**
 * 內建瀏覽器的全螢幕引導頁：一條星河隧道，講師頭像像星球從深處飛出來，
 * 中央星核一圈圈發出「回聲」。畫面只有網站名稱與一顆按鈕（擁有者指定，不加說明文字）。
 * 由伺服器直接送出，不載入整個 App，舊手機也能馬上看到；動畫在 public/gate.js。
 */

const STYLE = `
*{box-sizing:border-box;margin:0}
html,body{height:100%;overflow:hidden;background:#0a0620;font-family:"Noto Serif TC","Songti TC","PMingLiU",serif;-webkit-tap-highlight-color:transparent}
.sky,canvas,.veil{position:fixed;inset:0;width:100%;height:100%}
.sky{background:radial-gradient(60% 42% at 22% 20%,rgba(214,76,150,.5),transparent 70%),radial-gradient(70% 46% at 84% 34%,rgba(66,104,240,.5),transparent 70%),radial-gradient(80% 50% at 60% 88%,rgba(132,56,206,.55),transparent 72%),radial-gradient(50% 40% at 6% 78%,rgba(28,150,170,.36),transparent 70%),linear-gradient(170deg,#0b0726,#150a3c 45%,#1c0b3a 70%,#090518)}
.veil{background:linear-gradient(180deg,rgba(8,4,30,.82),rgba(8,4,30,.42) 20%,transparent 36%,transparent 66%,rgba(8,4,30,.5) 82%,rgba(8,4,30,.86));pointer-events:none}
main{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:calc(env(safe-area-inset-top) + 7vh) 24px calc(env(safe-area-inset-bottom) + 7vh)}
h1{font-size:min(19vw,13vh,132px);line-height:1.1;font-weight:900;letter-spacing:.06em;margin-right:-.06em;white-space:nowrap;background:linear-gradient(180deg,#fffdf4 12%,#ffe3a6 52%,#ff9fc6 96%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 18px rgba(255,190,120,.55)) drop-shadow(0 3px 2px rgba(20,4,50,.7))}
button{font:900 min(8.2vw,40px)/1 "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif;letter-spacing:.08em;color:#3a1248;border:0;border-radius:999px;width:min(100%,460px);min-height:min(12vh,96px);background:linear-gradient(180deg,#fffbe9,#ffd978 55%,#ffab7e);box-shadow:0 0 0 5px rgba(255,236,190,.28),0 0 46px rgba(255,190,110,.75),0 12px 30px rgba(12,2,40,.6),inset 0 2px 0 #fff;cursor:pointer;animation:glow 2.4s ease-in-out infinite}
h1,button,.veil{transition:opacity .5s,transform .8s cubic-bezier(.5,0,.8,.4)}
button:active{transform:scale(.97)}
.going h1{opacity:0;transform:scale(1.5)}.going button{opacity:0;transform:scale(.7);pointer-events:none}.going .veil{opacity:0}
button:focus-visible{outline:4px solid #fff;outline-offset:6px}
@keyframes glow{50%{box-shadow:0 0 0 9px rgba(255,236,190,.2),0 0 76px rgba(255,200,130,.95),0 12px 30px rgba(12,2,40,.6),inset 0 2px 0 #fff}}
.after{display:none;position:fixed;font:800 21px/1.5 "PingFang TC","Noto Sans TC",sans-serif;color:#3a1248;background:#fff6dc;border-radius:18px;padding:14px 20px;box-shadow:0 10px 40px rgba(0,0,0,.5);z-index:2}
.corner .menu{display:block;top:18px;right:16px}.corner .menu:after{content:"";position:absolute;right:16px;top:-14px;border:8px solid transparent;border-bottom-color:#fff6dc}
.copied .paste{display:block;left:24px;right:24px;top:50%;transform:translateY(-50%);text-align:center}
@media (max-height:480px){h1{font-size:18vh}main{padding-top:4vh;padding-bottom:5vh}button{min-height:18vh;font-size:9vh}}
@media (prefers-reduced-motion:reduce){button{animation:none}}`;

const attribute = (value: string) => value.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function gatePage(info: InAppInfo): Response {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const html = `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>繁星回聲</title><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0b0726"><link rel="icon" href="/icon-192.png"><link rel="preload" as="image" href="/gate-faces.webp"><style nonce="${nonce}">${STYLE}</style></head><body data-app="${attribute(info.app)}" data-ios="${info.ios ? 1 : 0}"><div class="sky"></div><canvas aria-hidden="true"></canvas><div class="veil"></div><main><h1>繁星回聲</h1><button type="button">走進繁星</button></main><div class="after menu" role="status">點右上角 ⋯ 用瀏覽器開啟</div><div class="after paste" role="status">網址已複製，請到 Safari 貼上</div><script src="/gate.js"></script></body></html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      Vary: 'User-Agent',
      'Content-Security-Policy': `default-src 'none'; img-src 'self'; style-src 'nonce-${nonce}'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    }
  });
}
