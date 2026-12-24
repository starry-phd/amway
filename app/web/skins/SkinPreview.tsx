import { Suspense } from 'react';
import type { SkinInfo } from './types';

/** 一款介面的小預覽，選擇畫面和設定頁共用。 */
export const SkinPreview = ({ info: { Preview } }: { info: SkinInfo }) => (
  <span aria-hidden className="skin-preview">
    <Suspense><Preview /></Suspense>
  </span>
);
