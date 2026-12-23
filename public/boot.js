/* 畫面出現前就要做的事：主題顏色（避免閃一下）、Telegram 內建瀏覽器辨認、接住安裝事件。 */
(function () {
  try {
    if (('TelegramWebviewProxy' in window || 'TelegramWebview' in window) && document.cookie.indexOf('echo_inapp=tg') < 0) {
      document.cookie = 'echo_inapp=tg;path=/;max-age=31536000;samesite=lax;secure';
      if (document.cookie.indexOf('echo_inapp=tg') >= 0) location.reload();
    }
    var dark = localStorage.getItem('echo_dark');
    if (dark === 'true' || (dark === null && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
  } catch (error) { /* 無痕模式 */ }
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    window.__ECHO_INSTALL__ = event;
    window.dispatchEvent(new Event('echo-install-ready'));
  });
})();
