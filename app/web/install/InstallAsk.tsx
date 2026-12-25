import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { api } from '../core/api';
import { to } from '../core/links';
import { useSession } from '../core/query';
import { Button, cx } from '../ui';
import { close, dialog, install, type View } from './dialog';
import { illustration, iosSteps } from './illustrations';
import { canSuggestInstall, isIos, isIpad, markInstalled, onInstallChange, oneTap, recognise } from './state';
import './install.css';

const NAME = '繁星回聲';
/** 換頁動畫大約一秒，等它演完再問。 */
const AFTER = 1200;

/**
 * 還沒安裝 App 的人，每到一頁都跳出來問一次，一定要按按鈕才能繼續（擁有者的要求，2026-12-24）。
 * iPhone、iPad 沒有一鍵安裝，所以一跳出來就是圖解，不用先按「安裝」（擁有者 2026-12-25 指定）。
 * 裝好了、或按「已經裝好了」就不再問；iPhone 上用 App 登入過的會員，改用網頁打開也不問。
 * 安裝說明那一頁本身就在教怎麼裝，不用再問。
 */
export function InstallAsk() {
  const [path] = useLocation();
  const { view, must } = dialog.use(state => state);
  const { data, isPending } = useSession(), me = data?.me;
  // 一定要排在下面那個 effect 前面：先認出裝過的會員，再決定要不要問
  useEffect(() => {
    const device = me && recognise(me.homeApps);
    // 沒記成功也沒關係，下次打開 App 會再記
    if (device) api.post('/api/me/home-app', { device }).catch(() => {});
  }, [me?.id]);
  useEffect(() => {
    close();
    if (path === to.install || isPending) return;
    let timer = 0, asked = false;
    const wait = () => {
      clearTimeout(timer);
      if (asked || !canSuggestInstall()) return;
      timer = window.setTimeout(() => {
        // 正在選介面、登入、召喚：先讓他做完，等視窗關了再問
        if (document.hidden || document.querySelector('dialog[open], .veil')) return wait();
        asked = true;
        dialog.set({ view: isIos() ? 'steps' : 'ask', must: true });
      }, AFTER);
    };
    const changed = () => { if (canSuggestInstall()) wait(); else close(); };
    wait();
    const stop = onInstallChange(changed);
    return () => { clearTimeout(timer); stop(); };
  }, [path, isPending]);
  return view && <InstallDialog view={view} must={must} />;
}

const TITLES: Record<View, string> = { ask: '要不要安裝 App？', steps: `把${NAME}放到桌面`, home: '回到主畫面，點這個圖示' };

function InstallDialog({ view, must }: { view: View; must: boolean }) {
  const box = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  // 瀏覽器說可以安裝，就表示還沒裝；不知道的時候（iPhone）才讓使用者自己說
  const [unsure] = useState(() => !oneTap());
  useEffect(() => {
    const it = box.current!, { style } = document.documentElement, before = style.overflow;
    it.showModal();
    style.overflow = 'hidden';
    return () => { style.overflow = before; it.close(); };
  }, []);
  useEffect(() => { title.current!.focus({ preventScroll: true }); }, [view]);
  const already = unsure && <Button variant="ghost" block onClick={() => { markInstalled(); dialog.set({ view: 'home' }); }}>已經裝好了，不用再問</Button>;
  return (
    <dialog ref={box} aria-labelledby="install-title" className={cx('install', isIos() && 'install-low')} onClose={close}
      onCancel={event => { if (must) event.preventDefault(); }} onClick={event => { if (!must && event.target === event.currentTarget) close(); }}>
      {view === 'ask' && <img src="/icon-192.png" alt="" width={88} height={88} />}
      <h2 ref={title} id="install-title" tabIndex={-1}>{TITLES[view]}</h2>
      {view === 'ask' ? <div className="install-column">
        <Button size="lg" block busy={busy} onClick={() => { setBusy(true); void install(); }}>安裝</Button>
        <Button variant="outline" size="lg" block onClick={close}>先不要</Button>
        {already}
      </div> : view === 'home' ? <div className="install-column">
        <Drawing step="home" />
        <Button size="lg" block onClick={close}>知道了</Button>
      </div> : isIos() ? <Pictures>{already}</Pictures> : <div className="install-column">
        <ol className="install-text"><li>點瀏覽器右上角的 <b>⋮</b></li><li>點<b>加入主畫面</b>或<b>安裝應用程式</b></li><li>點<b>安裝</b></li></ol>
        <Button size="lg" block onClick={close}>知道了</Button>
      </div>}
    </dialog>
  );
}

const Drawing = ({ step }: { step: Parameters<typeof illustration>[0] }) => <div className="install-art" dangerouslySetInnerHTML={{ __html: illustration(step, NAME) }} />;

/** iPhone、iPad 的圖解：一步一頁，左右滑或按「下一步」。 */
function Pictures({ children }: { children: ReactNode }) {
  const [pages] = useState(() => iosSteps(isIpad(), NAME));
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null), timer = useRef(0);
  const last = at === pages.length - 1;
  const go = (page: number) => { setAt(page); strip.current!.scrollTo({ left: page * strip.current!.clientWidth, behavior: 'smooth' }); };
  // 用手指滑的時候：停下來才算換頁，滑到一半不跳來跳去
  const settle = () => { clearTimeout(timer.current); timer.current = window.setTimeout(() => { const { scrollLeft, clientWidth } = strip.current!; setAt(Math.round(scrollLeft / clientWidth)); }, 120); };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <>
      <ol className="install-line">{pages.map(({ mark }, i) => <li key={mark}><button type="button" aria-label={`第 ${i + 1} 步`} aria-current={i === at ? 'step' : undefined} className={cx(i <= at && 'done')} onClick={() => go(i)}>{mark}</button></li>)}</ol>
      <div ref={strip} className="install-pages" onScroll={settle}>
        {pages.map(({ mark, text, art }) => <section key={mark}><p dangerouslySetInnerHTML={{ __html: text }} />{art.map(step => <Drawing key={step} step={step} />)}</section>)}
      </div>
      <div className="install-pair">
        <Button variant="outline" size="lg" onClick={close}>下次再說</Button>
        <Button size="lg" onClick={() => { if (!last) return go(at + 1); markInstalled(); close(); }}>{last ? '裝好了' : '下一步'}</Button>
      </div>
      {/* 最後一頁的「裝好了」就是同一件事；留著位置，按鈕才不會跳動 */}
      <div className={cx(last && 'invisible')}>{children}</div>
    </>
  );
}
