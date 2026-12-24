import { useState, type MouseEvent, type ReactNode } from 'react';
import { toast } from '../../ui/feedback';

/**
 * 打開「App 作者資訊」。放在三個地方：「我的」最下面、選介面的最後一張卡、「介面設定」的最後一張卡。
 * 按了才下載。screen 放在按鈕旁邊就好，它會自己蓋滿整個畫面。
 */
export function useAuthor(): { screen: ReactNode; open: (event: MouseEvent<HTMLElement>) => Promise<void> } {
  const [screen, setScreen] = useState<ReactNode>(null);
  return {
    screen,
    async open({ clientX, clientY, currentTarget }) {
      const box = currentTarget.getBoundingClientRect(), typed = !clientX && !clientY; // 用鍵盤按的沒有位置，從按鈕中間展開
      const from = typed ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x: clientX, y: clientY };
      try {
        const { default: Author } = await import('./Author');
        // 關掉以後，鍵盤的位置回到原本按的那個按鈕
        setScreen(<Author from={from} onClose={() => { setScreen(null); requestAnimationFrame(() => currentTarget.focus({ preventScroll: true })); }} />);
      } catch { toast.error('沒有下載成功，請檢查網路後再試一次'); }
    }
  };
}
