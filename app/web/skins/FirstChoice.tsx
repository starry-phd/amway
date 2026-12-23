import { lazy } from 'react';
import { useLocation } from 'wouter';
import { skin } from './runtime';
import { Safe } from './Safe';

const Chooser = lazy(() => import('./Chooser'));

/** 第一次來到首頁：先選要哪一種介面。選過就記住，之後到「介面設定」才會換。從分享連結進來的人不會被擋住。 */
export function FirstChoice() {
  const [path] = useLocation();
  const chosen = skin.use(state => state.chosen);
  return path === '/' && !chosen ? <Safe><Chooser /></Safe> : null;
}
