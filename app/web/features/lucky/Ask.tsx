import { BatteryCharging, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { formatBatteries } from '../../../shared/battery';
import { Button } from '../../ui';
import type { Summon } from './summon';

export const Center = ({ children }: { children: ReactNode }) => <div className="relative mx-auto grid min-h-full max-w-md content-center justify-items-center gap-5 px-6 py-10 text-center">{children}</div>;

/** 召喚前先說清楚要用幾顆電池。art 是上面的圖，各款介面自己給。 */
export function Ask({ summon: { cost, balance, reward, agreeToday }, problem, art, onSummon, onEarn }: { summon: Summon; problem: string; art: ReactNode; onSummon: () => void; onEarn: () => void }) {
  const [remember, setRemember] = useState(false);
  const enough = balance >= cost;
  return (
    <Center>
      {art}
      <h1 className="text-3xl font-extrabold tracking-wide">召喚繁星</h1>
      <p className="text-lg text-white/90">心裡想著一件事，<br />讓宇宙繁星用一場演講回應你。</p>
      {cost > 0 && <div className="w-full rounded-3xl border border-white/15 bg-white/10 p-4 text-lg">
        <p>這次會用 <b className="text-[#ffe08a]">{formatBatteries(cost)} 顆</b>電池，你有 {formatBatteries(balance)} 顆</p>
        {reward > 0 && <p className="mt-1 text-white/85">今天聽完那一場，再送你 {formatBatteries(reward)} 顆</p>}
      </div>}
      {problem && <p role="alert" className="rounded-2xl bg-[#ffd9d6] px-4 py-3 font-semibold text-[#7a1410]">{problem}</p>}
      {enough
        ? <Button size="lg" block icon={Sparkles} onClick={() => { if (remember) agreeToday(); onSummon(); }}>{problem ? '再試一次' : '開始召喚'}</Button>
        : <Button size="lg" block icon={BatteryCharging} onClick={onEarn}>電池不夠，看看怎麼拿電池</Button>}
      {cost > 0 && enough && <label className="flex min-h-11 items-center gap-3 text-lg"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} className="size-6 accent-brand" />今天不用再問我</label>}
    </Center>
  );
}
