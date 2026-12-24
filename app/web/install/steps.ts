import './install.css';
import { illustration, iosSteps } from './illustrations';
import { installNow, isIos, isIpad, markInstalled } from './state';

const NAME = '繁星回聲';

function element(html: string) {
  const box = document.createElement('div');
  box.innerHTML = html;
  return box.firstElementChild as HTMLElement;
}

/** 按「安裝」：先試一鍵安裝，不行就顯示圖解。「我的」裡的安裝按鈕也用這個。 */
export async function install(): Promise<void> {
  if (await installNow() === null) showSteps();
}

function showSteps() {
  const ios = isIos();
  const pages = ios ? iosSteps(isIpad(), NAME) : [];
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
