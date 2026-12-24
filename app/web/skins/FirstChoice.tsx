import { lazy } from 'react';
import { useLocation } from 'wouter';
import { useMe } from '../core/query';
import { skin } from './runtime';
import { Safe } from './Safe';

const Chooser = lazy(() => import('./Chooser'));

/**
 * 什麼時候要選介面：
 * 1. 第一次來到首頁。從分享連結進來的人不會被擋住。
 * 2. 網站有了新的一款：登入的會員不管打開哪一頁，都要重新選一次。
 * 選過就記住，之後到「介面設定」才會換。
 */
export function FirstChoice() {
  const [path] = useLocation();
  const member = Boolean(useMe());
  const chosen = skin.use(state => state.chosen), fresh = skin.use(state => state.fresh);
  return (chosen ? member && fresh.length > 0 : path === '/') ? <Safe><Chooser start={fresh[0]} /></Safe> : null;
}
