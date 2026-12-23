/* 畫面出現前就要做的事：主題顏色（避免閃一下）、Telegram 內建瀏覽器辨認、接住安裝事件、程式檔載入失敗時重來。 */
(function () {
  try {
    if (('TelegramWebviewProxy' in window || 'TelegramWebview' in window) && document.cookie.indexOf('echo_inapp=tg') < 0) {
      document.cookie = 'echo_inapp=tg;path=/;max-age=31536000;samesite=lax;secure';
      if (document.cookie.indexOf('echo_inapp=tg') >= 0) location.reload();
    }
    var dark = localStorage.getItem('echo_dark');
    if (dark === 'true' || (dark === null && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
  } catch (error) { /* 無痕模式 */ }
  // 發布新版的那幾秒，網頁和程式檔可能來自不同版本，畫面會一片空白。等一下重新整理就好，十分鐘內最多三次。
  // 打開之後才載入的頁面由 App.tsx 的 Boundary 處理。
  var again = false;
  window.addEventListener('error', function (event) {
    var file = event.target, address = file && (file.tagName === 'SCRIPT' ? file.src : file.tagName === 'LINK' ? file.href : '');
    if (again || document.readyState === 'complete' || !address || address.indexOf('/assets/') < 0) return;
    try {
      var last = JSON.parse(sessionStorage.getItem('echo_again') || '{}');
      var tries = Date.now() - last.at < 600000 ? last.tries : 0;
      if (tries >= 3) return;
      sessionStorage.setItem('echo_again', JSON.stringify({ at: Date.now(), tries: tries + 1 }));
      again = true;
      setTimeout(function () { location.reload(); }, 1500 * (tries + 1));
    } catch (error) { /* 記不住次數就不自動重來，免得停不下來 */ }
  }, true);
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    window.__ECHO_INSTALL__ = event;
    window.dispatchEvent(new Event('echo-install-ready'));
  });
})();
