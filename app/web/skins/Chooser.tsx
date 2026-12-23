import { useEffect, useRef, useState } from 'react';
import { cx } from '../ui';
import { toast } from '../ui/feedback';
import { SKINS } from './registry';
import { chooseSkin } from './runtime';
import { SkinPreview } from './SkinPreview';
import './chooser.css';

/** 全螢幕選介面。登記幾款就列幾款，不用改這裡。 */
export default function Chooser() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState('');
  useEffect(() => {
    dialog.current!.showModal();
    const { style } = document.documentElement, before = style.overflow;
    style.overflow = 'hidden';
    return () => { style.overflow = before; };
  }, []);
  const choose = async (id: string) => {
    if (picked) return;
    setPicked(id);
    try { await chooseSkin(id); } catch { setPicked(''); toast.error('這一款沒有下載成功，請再按一次'); }
  };
  return (
    <dialog ref={dialog} aria-labelledby="chooser-title" className="chooser dark" onCancel={event => event.preventDefault()}>
      <div className="mx-auto grid min-h-full max-w-4xl content-center gap-5 px-4 py-8 sm:gap-8">
        <header className="text-center">
          <img src="/icon.svg" alt="" width={56} height={56} className="mx-auto mb-3 rounded-full" />
          <h1 id="chooser-title" tabIndex={-1} className="text-3xl font-extrabold tracking-wide outline-none sm:text-4xl">你喜歡哪一種介面？</h1>
          <p className="mt-2 text-lg text-white/80">選一個就開始，之後會記住。</p>
        </header>
        <div className="chooser-list" style={{ '--count': SKINS.length } as React.CSSProperties}>
          {SKINS.map((item, i) => (
            <button key={item.id} type="button" onClick={() => void choose(item.id)} style={{ animationDelay: `${.15 + i * .12}s` }} className={cx('chooser-card', picked === item.id && 'chooser-picked', picked && picked !== item.id && 'chooser-other')}>
              <SkinPreview info={item} />
              <span className="grid gap-1 px-2 pb-2 pt-3 text-center">
                <b className="text-xl sm:text-2xl">{item.name}</b>
                <span className="text-pretty text-[.95rem] leading-snug text-white/80">{item.slogan}</span>
                <span className="chooser-go">{picked === item.id ? '準備中…' : '用這一款'}</span>
              </span>
            </button>
          ))}
        </div>
        <p className="text-center text-white/75">想換的時候，到「選單 → 介面設定」隨時可以換。</p>
      </div>
    </dialog>
  );
}
