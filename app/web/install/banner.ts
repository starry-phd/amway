import './install.css';
import { illustration, type Step } from './illustrations';
import { canSuggestInstall, installNow, isIos, isIpad, markInstalled, onInstallChange, watchInstall } from './state';

/**
 * 上方浮動「安裝」橫幅：手機、平板還沒安裝時，每換一頁從上方滑下來，10 秒自動收起，換頁再出現，直到安裝為止。
 * 可以往上、左、右滑掉（只收起這一頁）。整條都能按：Android 直接跳系統安裝視窗，iPhone／iPad 顯示圖解步驟。
 */
const NAME = '繁星回聲';
const SHOW_MS = 10_000;

function element(html: string) {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box.firstElementChild as HTMLElement;
}

export function mountInstallBanner(): void {
  watchInstall();
  const banner = element(`<button type="button" class="install-banner" aria-label="安裝${NAME}"><img src="/icon-192.png" alt="" width="52" height="52"><span><b>安裝${NAME}</b><small></small></span><strong>安裝</strong></button>`);
  banner.querySelector('small')!.textContent = location.host;
  let timer = 0, swiped = false, start: { x: number; y: number } | null = null;
  const hide = () => { clearTimeout(timer); banner.classList.remove('shown'); banner.style.transform = ''; };
  const show = () => {
    if (!canSuggestInstall()) return hide();
    if (!banner.isConnected) document.body.append(banner);
    clearTimeout(timer);
    requestAnimationFrame(() => requestAnimationFrame(() => banner.classList.add('shown')));
    timer = window.setTimeout(hide, SHOW_MS);
  };

  banner.addEventListener('pointerdown', event => { start = { x: event.clientX, y: event.clientY }; swiped = false; });
  banner.addEventListener('pointermove', event => {
    if (!start) return;
    const x = event.clientX - start.x, y = event.clientY - start.y;
    if (!swiped && Math.abs(x) < 8 && Math.abs(y) < 8) return;
    if (!swiped) { swiped = true; banner.setPointerCapture(event.pointerId); banner.classList.add('dragging'); }
    banner.style.transform = `translate(${x}px, ${Math.min(0, y)}px)`;
  });
  const release = (event: PointerEvent) => {
    if (!start) return;
    const x = event.clientX - start.x, y = event.clientY - start.y;
    start = null;
    banner.classList.remove('dragging');
    if (swiped && (y < -40 || Math.abs(x) > 70)) hide(); else banner.style.transform = '';
  };
  banner.addEventListener('pointerup', release);
  banner.addEventListener('pointercancel', release);
  banner.addEventListener('click', async () => {
    if (swiped) { swiped = false; return; }
    hide();
    await install();
  });

  // 換頁就再出現一次
  let path = location.pathname;
  const moved = () => { if (location.pathname !== path) { path = location.pathname; show(); } };
  const push = history.pushState;
  history.pushState = function (...args) { push.apply(this, args); moved(); };
  addEventListener('popstate', moved);
  onInstallChange(show);
  show();
}

/** 按「安裝」：先試一鍵安裝，不行就顯示圖解。選單裡的安裝按鈕也用這個。 */
export async function install(): Promise<void> {
  if (await installNow() === null) showSteps();
}

function showSteps() {
  const ios = isIos();
  const pages: { mark: string; text: string; art: Step[] }[] = ios ? [
    isIpad() ? { mark: '1', text: '點網址列右邊的<em>分享</em>', art: ['ipad-bar'] } : { mark: '1', text: '點右下角<em>⋯</em>再點<em>分享</em>', art: ['iphone-bar', 'iphone-menu'] },
    { mark: '2', text: '往下滑，點<em>加入主畫面</em>', art: ['share'] },
    { mark: '3', text: '按右上角<em>加入</em>', art: ['add'] },
    { mark: '✓', text: `完成！主畫面出現<em>${NAME}</em>`, art: ['home'] }
  ] : [];
  const body = ios
    ? `<ol class="install-line">${pages.map((p, i) => `<li><button type="button" data-go="${i}" aria-label="第 ${i + 1} 步">${p.mark}</button></li>`).join('')}</ol>
       <div class="install-pages">${pages.map(p => `<section><p>${p.text}</p>${p.art.map(step => illustration(step, NAME)).join('')}</section>`).join('')}</div>
       <div class="install-actions"><button type="button" class="quiet" data-installed>我已經安裝了</button><button type="button" data-next>下一步</button></div>`
    : `<ol class="install-text"><li>點瀏覽器右上角的 <b>⋮</b></li><li>點<b>加入主畫面</b>或<b>安裝應用程式</b></li><li>點<b>安裝</b></li></ol>
       <div class="install-actions"><button type="button" data-close>我知道了</button></div>`;
  const dialog = element(`<dialog class="install-steps" aria-label="安裝${NAME}"><button type="button" class="install-close" data-close aria-label="關閉">✕</button><h2>安裝${NAME}</h2>${body}</dialog>`) as HTMLDialogElement;
  document.body.append(dialog);
  const close = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  dialog.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', close));
  dialog.querySelector('[data-installed]')?.addEventListener('click', () => { markInstalled(); close(); });

  const track = dialog.querySelector<HTMLElement>('.install-pages');
  if (track) {
    const dots = [...dialog.querySelectorAll<HTMLElement>('[data-go]')], next = dialog.querySelector<HTMLElement>('[data-next]')!;
    let at = 0;
    const mark = (i: number) => { at = i; dots.forEach((dot, n) => { dot.classList.toggle('done', n <= i); dot.setAttribute('aria-current', String(n === i)); }); next.textContent = i === pages.length - 1 ? '完成' : '下一步'; };
    const go = (i: number) => { track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' }); mark(i); };
    dots.forEach((dot, i) => dot.addEventListener('click', () => go(i)));
    next.addEventListener('click', () => at === pages.length - 1 ? close() : go(at + 1));
    track.addEventListener('scrollend', () => mark(Math.round(track.scrollLeft / track.clientWidth)));
    mark(0);
  }
  dialog.showModal();
}
