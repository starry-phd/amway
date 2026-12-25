import { BatteryCharging, LogIn, Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { formatBatteries } from '../../../shared/battery';
import type { Track } from '../../../shared/types';
import { askLogin } from '../../core/login';
import { useTracks } from '../../core/query';
import { Button, ConfirmHere } from '../../ui';
import { useUnlock } from '../battery/Unlock';

/**
 * 抽到之後的按鈕，每一款介面都用這個：能聽的直接播；要用電池解鎖的，在原地解鎖好就能播，不跳別的視窗；訪客先登入。
 * children 是下面那排次要的按鈕，問要不要解鎖的時候先收起來，畫面才不會變高。
 */
export function Listen({ track: drawn, onPlay, onEarn, children, className }: { track: Track; onPlay: (track: Track) => void; /** 電池不夠，去看怎麼拿 */ onEarn: () => void; children: ReactNode; /** 主要按鈕的樣子 */ className?: string }) {
  // 清單裡的那一場才是最新的：解鎖好了、價格改了，這裡都會跟著變
  const track = useTracks().data?.find(({ id }) => id === drawn.id) || drawn, { cost, have, short, busy, run } = useUnlock(track);
  const [asking, setAsking] = useState(false), [asked, setAsked] = useState(false);
  const locked = drawn.access !== 'play' && track.access !== 'play', price = `${formatBatteries(cost)} 顆電池`;
  // 有幾款的面板不管深淺色都是固定的底色，所以框的顏色跟著字的顏色調，才一定看得清楚
  if (locked && asking) return (
    <ConfirmHere yes="確定解鎖" no="先不要" busy={busy} onYes={() => void run().then(() => setAsking(false))} onNo={() => setAsking(false)} className="w-full scroll-m-0! bg-current/10!">
      用 {price}解鎖？<span className="block font-normal"><span className="inline-block">你有 {formatBatteries(have)} 顆，</span><span className="inline-block">解鎖後剩 {formatBatteries(have - cost)} 顆。</span><span className="inline-block">之後都能聽。</span></span>
    </ConfirmHere>
  );
  const main = { size: 'lg', block: true, className, autoFocus: asked } as const;
  return (
    <>
      {!locked ? <Button {...main} icon={Play} onClick={() => onPlay(track)}>現在就聽</Button>
        : track.access === 'login' ? <Button {...main} icon={LogIn} onClick={() => askLogin(`登入後，用 ${price}就能解鎖《${track.title}》。`)}><span className="whitespace-nowrap text-[min(1em,4.9vw)]">登入後用 {price}解鎖</span></Button>
        : short ? <Button {...main} icon={BatteryCharging} onClick={onEarn}>解鎖還差 {formatBatteries(cost - have)} 顆，怎麼拿？</Button>
          : <Button {...main} icon={BatteryCharging} onClick={() => { setAsked(true); setAsking(true); }}>用 {price}解鎖</Button>}
      {children}
    </>
  );
}
