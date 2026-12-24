import { lazy } from 'react';
import { useMe } from '../core/query';
import { skin } from './runtime';
import { Safe } from './Safe';

const Chooser = lazy(() => import('./Chooser'));

/**
 * 什麼時候要選介面：
 * 1. 這台裝置還沒選過：不管從哪個網址進來都先選，分享網址也一樣（擁有者 2026-12-24 指定）。選完就停在他要看的那一頁。
 * 2. 網站有了新的一款：登入的會員不管打開哪一頁，都要重新選一次。
 * 選過就記住，之後到「介面設定」才會換。
 */
export function FirstChoice() {
  const member = Boolean(useMe());
  const chosen = skin.use(state => state.chosen), fresh = skin.use(state => state.fresh);
  return !chosen || (member && fresh.length > 0) ? <Safe><Chooser start={fresh[0]} /></Safe> : null;
}
