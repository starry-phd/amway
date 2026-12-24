import { lazy } from 'react';
import { SimpleSummon } from '../../features/lucky/SimpleSummon';
import { Safe } from '../Safe';
import type { SkinParts } from '../types';
import { canRender } from './three/support';

const load = () => import('./three/SummonShow');
const SummonShow = lazy(load);
/** 首頁閒下來時先下載好，按召喚的時候就不用等。 */
export const prepareSummon = () => { if (canRender()) void load().catch(() => undefined); };

/** 召喚繁星：能畫 3D 就是抽卡，不能就用簡單版。 */
export function Summon({ open, onClose }: SkinParts['Lucky']) {
  if (!open) return null;
  const simple = <SimpleSummon onClose={onClose} />;
  if (!canRender()) return simple;
  return <Safe fallback={simple} loading={<div role="status" aria-label="準備中" className="fixed inset-0 z-50 grid place-items-center bg-[#05071a]"><span className="cosmos-orb" /></div>}><SummonShow onClose={onClose} /></Safe>;
}
