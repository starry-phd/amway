import { Crown, Medal as MedalIcon } from 'lucide-react';
import { lazy, useState } from 'react';
import { Button } from '../../ui';
import { toast } from '../../ui/feedback';
import { Safe } from '../Safe';
import { canRender } from './three/support';

const CrownScene = lazy(() => import('./three/CrownScene'));
const MedalHall = lazy(() => import('./three/MedalHall'));

/** 皇冠大使頁：一頂會轉的立體皇冠，旁邊可以進獎章館。 */
export function CrownArt() {
  const [hall, setHall] = useState(false);
  const flat = <Crown className="size-24 text-star" aria-hidden />;
  return (
    <>
      <span className="crown-art" aria-hidden>{canRender() ? <Safe loading={flat} fallback={flat}><CrownScene /></Safe> : flat}</span>
      {canRender() && <Button variant="outline" icon={MedalIcon} className="order-last mt-3" onClick={() => setHall(true)}>看 24 枚立體獎章</Button>}
      {hall && <Safe onFail={() => { setHall(false); toast.error('獎章館沒有下載成功，請再試一次'); }}><MedalHall rank="創辦人皇冠大使" onClose={() => setHall(false)} /></Safe>}
    </>
  );
}
