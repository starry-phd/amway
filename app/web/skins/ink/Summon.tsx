import { lazy } from 'react';
import { SimpleSummon } from '../../features/lucky/SimpleSummon';
import { calm } from '../kit/prefs';
import { Safe } from '../Safe';
import type { SkinParts } from '../types';

const load = () => import('./summon/SummonShow');
const SummonShow = lazy(load);
/** 首頁閒下來時先下載好，按召喚的時候就不用等。 */
export const prepareSummon = () => { if (!calm()) void load().catch(() => undefined); };

/** 召喚繁星：畫龍點睛。手機設定了減少動態效果，或畫不出來，就用簡單版。 */
export function Summon({ open, onClose }: SkinParts['Lucky']) {
  if (!open) return null;
  const simple = <SimpleSummon onClose={onClose} />;
  if (calm()) return simple;
  return <Safe fallback={simple} loading={<div role="status" aria-label="準備中" className="ink-wait"><span className="ink-eye" /></div>}><SummonShow onClose={onClose} /></Safe>;
}
