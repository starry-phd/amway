import { Suspense } from 'react';
import type { SkinInfo } from './types';

/** 一款介面的小預覽，選擇畫面和設定頁共用。 */
export const SkinPreview = ({ info: { Preview } }: { info: SkinInfo }) => (
  <span aria-hidden className="skin-preview">
    <Suspense><Preview /></Suspense>
  </span>
);

/** 「App 作者資訊」牌卡：它不是一款介面，選擇畫面和設定頁都固定放在最後一張，共用這一份。打開用 useAuthor()。封面五條龍輪流，樣式在 chooser.css。 */
export const AUTHOR_CARD = {
  id: 'author', name: 'App 作者資訊', go: '打開來看',
  about: '「系統設計 杜杜龍」的全螢幕動畫，五條龍每次換一條，每一條都可以玩。',
  art: <span aria-hidden className="skin-preview author-cover">{[0, 1, 2, 3, 4].map(i => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</span>
};
