import { useEffect, useState } from 'react';
import { useLocationProperty } from 'wouter/use-browser-location';
import { toast } from '../../ui/feedback';

/** 網址 # 後面的代碼。 */
export function useHash() {
  const hash = useLocationProperty(() => location.hash).slice(1);
  try { return decodeURIComponent(hash); } catch { return hash; /* 網址不完整就照原樣找 */ }
}

/** AI 的回答在「問 AI」留言板，其他的留言在心得區。 */
export const boardOf = (id: string) => id === 'ask' || id.startsWith('c-qa-') ? 'ask' : id === 'comments' || id.startsWith('c-') ? 'comments' : '';

/**
 * 網址指到留言板（#ask、#comments）或裡面的某一則（#c-代碼）時捲過去，並讓那一則亮一下。
 * 兩個留言板可能在同一頁，所以只處理自己的；回傳正在發亮的留言代碼。
 */
export function useHashTarget(ready: boolean, board: 'ask' | 'comments', gone: string) {
  const id = useHash();
  const [lit, setLit] = useState('');
  useEffect(() => {
    if (!ready || boardOf(id) !== board) return;
    const isEntry = id !== board;
    if (!document.getElementById(id)) { if (isEntry) toast.error(gone); return; }
    // 圖片和其他區塊晚一點才長高，會把位置推走，所以多捲幾次；使用者自己動了就不再搶
    let moved = false;
    const release = () => { moved = true; };
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    events.forEach(name => addEventListener(name, release, { passive: true, once: true }));
    const timers = [0, 250, 700, 1400].map(ms => setTimeout(() => { if (!moved) document.getElementById(id)?.scrollIntoView({ block: isEntry ? 'center' : 'start' }); }, ms));
    if (isEntry) setLit(id.slice(2));
    timers.push(setTimeout(() => setLit(''), 3500));
    return () => { timers.forEach(clearTimeout); events.forEach(name => removeEventListener(name, release)); };
  }, [ready, id, board, gone]);
  return lit;
}
