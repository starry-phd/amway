import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { api } from '../core/api';
import { to } from '../core/links';
import { useSession } from '../core/query';
import { Button } from '../ui';
import { canSuggestInstall, markInstalled, onInstallChange, oneTap, recognise } from './state';
import { install, showHome } from './steps';

/** 換頁動畫大約一秒，等它演完再問。 */
const AFTER = 1200;

/**
 * 還沒安裝 App 的人，每到一頁都跳出來問一次，一定要按按鈕才能繼續（擁有者的要求，2026-12-24）。
 * 裝好了、或按「已經裝好了」就不再問；iPhone 上用 App 登入過的會員，改用網頁打開也不問。
 * 安裝說明那一頁本身就在教怎麼裝，不用再問。
 */
export function InstallAsk() {
  const [path] = useLocation();
  const [open, setOpen] = useState(false);
  const { data, isPending } = useSession(), me = data?.me;
  // 一定要排在下面那個 effect 前面：先認出裝過的會員，再決定要不要問
  useEffect(() => {
    const device = me && recognise(me.homeApps);
    // 沒記成功也沒關係，下次打開 App 會再記
    if (device) api.post('/api/me/home-app', { device }).catch(() => {});
  }, [me?.id]);
  useEffect(() => {
    setOpen(false);
    if (path === to.install || isPending) return;
    let timer = 0, asked = false;
    const wait = () => {
      clearTimeout(timer);
      if (asked || !canSuggestInstall()) return;
      timer = window.setTimeout(() => {
        // 正在選介面、登入、召喚：先讓他做完，等視窗關了再問
        if (document.hidden || document.querySelector('dialog[open], .veil')) return wait();
        asked = true;
        setOpen(true);
      }, AFTER);
    };
    const changed = () => { if (canSuggestInstall()) wait(); else setOpen(false); };
    wait();
    const stop = onInstallChange(changed);
    return () => { clearTimeout(timer); stop(); };
  }, [path, isPending]);
  return open ? <Ask onClose={() => setOpen(false)} /> : null;
}

function Ask({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const box = dialog.current!, { style } = document.documentElement, before = style.overflow;
    box.showModal(); title.current!.focus({ preventScroll: true });
    style.overflow = 'hidden';
    return () => { style.overflow = before; box.close(); };
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby="install-ask" className="install-ask" onCancel={event => event.preventDefault()} onClose={onClose}>
      <img src="/icon-192.png" alt="" width={88} height={88} />
      <h2 ref={title} id="install-ask" tabIndex={-1}>要不要安裝 App？</h2>
      <div>
        <Button size="lg" block onClick={() => { onClose(); void install(); }}>安裝</Button>
        <Button variant="outline" size="lg" block onClick={onClose}>先不要</Button>
        {/* 瀏覽器說可以安裝，就表示還沒裝；不知道的時候（iPhone）才讓使用者自己說 */}
        {!oneTap() && <Button variant="ghost" block onClick={() => { markInstalled(); onClose(); showHome(); }}>已經裝好了，不用再問</Button>}
      </div>
    </dialog>
  );
}
