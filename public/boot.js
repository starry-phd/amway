/* 畫面出現前就要做的事：主題顏色（避免閃一下）、Telegram 內建瀏覽器辨認、接住安裝事件、程式檔載入失敗時重來。 */
(function () {
  try {
    if (('TelegramWebviewProxy' in window || 'TelegramWebview' in window) && document.cookie.indexOf('echo_inapp=tg') < 0) {
      document.cookie = 'echo_inapp=tg;path=/;max-age=31536000;samesite=lax;secure';
      if (document.cookie.indexOf('echo_inapp=tg') >= 0) location.reload();
    }
    var root = document.documentElement, dark = localStorage.getItem('echo_dark');
    var paint = JSON.parse(localStorage.getItem('echo_paint') || '{"skin":"cosmos","light":"#eef0fb","dark":"#070a1c","wantsDark":true}'); // 上次用的介面和它的底色，由 core/theme.ts 寫入；第一次來就是預設的那款
    if (dark === null) dark = String(typeof paint.wantsDark === 'boolean' ? paint.wantsDark : matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark === 'true') root.classList.add('dark');
    if (paint.skin) root.setAttribute('data-skin', paint.skin);
    if (dark === 'true' ? paint.dark : paint.light) root.style.background = dark === 'true' ? paint.dark : paint.light;
  } catch (error) { /* 無痕模式 */ }
  // 發布新版的那幾秒，網頁和程式檔可能來自不同版本，畫面會一片空白。等一下重新整理就好，十分鐘內最多三次。
  // 介面下載失敗時 main.tsx 也用它；打開之後才載入的頁面由 App.tsx 的 Boundary 處理。回傳 false 就是不會再重來。
  var again = false;
  window.__ECHO_RETRY__ = function () {
    if (again) return true;
    try {
      var last = JSON.parse(sessionStorage.getItem('echo_again') || '{}');
      var tries = Date.now() - last.at < 600000 ? last.tries : 0;
      if (tries >= 3) return false;
      sessionStorage.setItem('echo_again', JSON.stringify({ at: Date.now(), tries: tries + 1 }));
      again = true;
      setTimeout(function () { location.reload(); }, 1500 * (tries + 1));
    } catch (error) { /* 記不住次數就不自動重來，免得停不下來 */ }
    return again;
  };
  window.addEventListener('error', function (event) {
    var file = event.target, address = file && (file.tagName === 'SCRIPT' ? file.src : file.tagName === 'LINK' ? file.href : '');
    if (document.readyState !== 'complete' && address && address.indexOf('/assets/') >= 0) window.__ECHO_RETRY__();
  }, true);
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    window.__ECHO_INSTALL__ = event;
    window.dispatchEvent(new Event('echo-install-ready'));
  });
})();
