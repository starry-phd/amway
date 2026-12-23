import { player } from '../../player/engine';

/**
 * 安裝在桌面的 App 常常好幾天不會真的重新打開，一直停在舊版。
 * 離開超過十分鐘再回來時看一下有沒有新版；沒在播放、也沒在打字，就直接換成新版。
 */
const AWAY = 10 * 60_000;
const entry = (html: string) => html.match(/\/assets\/[\w-]+\.js/)?.[0];

export function watchUpdates() {
  let leftAt = 0;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { leftAt = Date.now(); return; }
    if (Date.now() - leftAt < AWAY) return;
    const latest = await fetch('/', { cache: 'no-store' }).then(response => response.ok ? response.text() : '').then(entry, () => undefined);
    const busy = ['playing', 'loading'].includes(player.get().status) || document.querySelector('dialog[open]') || [...document.querySelectorAll('textarea')].some(area => area.value);
    if (latest && !busy && !document.querySelector(`script[src$="${latest}"]`)) location.reload();
  });
}
