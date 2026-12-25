import { BatteryCharging, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { formatBatteries } from '../../../shared/battery';
import { Button } from '../../ui';
import type { Summon } from './summon';

export const Center = ({ children }: { children: ReactNode }) => <div className="relative mx-auto grid min-h-full max-w-md content-center justify-items-center gap-5 px-6 py-10 text-center">{children}</div>;

/**
 * 召喚前先說清楚要用幾顆電池。一定在一頁內完整顯示，不用捲：字的大小同時看字級、寬度和高度，圖用剩下的地方（ask.css）。
 * art 是上面的圖，各款介面自己給，高度用 --ask-art 決定；地方不夠時圖會自己縮小，所以圖要跟著外框的高度變。
 */
export function Ask({ summon: { cost, balance, reward, locks, agreeToday }, problem, art, onSummon, onEarn }: { summon: Summon; problem: string; art: ReactNode; onSummon: () => void; onEarn: () => void }) {
  const [remember, setRemember] = useState(false);
  const enough = balance >= cost;
  return (
    <div className="ask" data-problem={problem ? '' : undefined}>
      <div className="ask-art">{art}</div>
      <div className="ask-body">
        <h1>召喚繁星</h1>
        <p className="ask-line">心裡想著一件事，<br />讓宇宙繁星用一場演講回應你。</p>
        {cost > 0 && <div className="ask-cost">
          <p><span>這次會用 <b>{formatBatteries(cost)} 顆</b>電池，</span><span>你有 {formatBatteries(balance)} 顆</span></p>
          {reward > 0 && <p className="opacity-85"><span>今天聽完那一場，</span><span>再送你 {formatBatteries(reward)} 顆</span></p>}
          {locks && <p className="opacity-85"><span>有些錄音要再用電池解鎖才能聽</span></p>}
        </div>}
        {problem && <p role="alert">{problem}</p>}
        {enough
          ? <Button size="lg" block icon={Sparkles} onClick={() => { if (remember) agreeToday(); onSummon(); }}>{problem ? '再試一次' : '開始召喚'}</Button>
          : <Button size="lg" block icon={BatteryCharging} onClick={onEarn}>電池不夠，看看怎麼拿電池</Button>}
        {cost > 0 && enough && <label><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />今天不用再問我</label>}
      </div>
    </div>
  );
}
