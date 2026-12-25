import { BatteryCharging } from 'lucide-react';
import { useState } from 'react';
import type { UnlockResult } from '../../../shared/batteryApi';
import { formatBatteries, toUnits } from '../../../shared/battery';
import type { Track, TrackDetail } from '../../../shared/types';
import { api, RequestError, url } from '../../core/api';
import { to } from '../../core/links';
import { patchTrack, refreshTracks, useMe } from '../../core/query';
import { Button, ButtonLink } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { refreshBatteries } from './data';

/** 用電池解鎖：要幾顆、夠不夠、送出。run() 會扣電池，要先讓會員看過價格並同意才能呼叫；成功回傳 true。 */
export function useUnlock(track: Track) {
  const have = useMe()?.batteries ?? 0, cost = track.unlockCost;
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await api.post<UnlockResult>(url`/api/tracks/${track.id}/unlock`, { cost });
      patchTrack(track.id, { access: 'play' });
      toast.reward('解鎖好了，可以開始聽');
      await Promise.all([refreshTracks(), refreshBatteries()]);
      return true;
    } catch (error) {
      toast.error(error);
      if (error instanceof RequestError && ['PRICE_CHANGED', 'NOT_ENOUGH_BATTERIES'].includes(error.code)) await Promise.all([refreshTracks(), refreshBatteries()]);
      return false;
    } finally { setBusy(false); }
  };
  return { cost, have, short: toUnits(have) < toUnits(cost), busy, run };
}

/** 用電池解鎖錄音的按鈕與確認；價格和說明由外面的區塊（track/Locked）顯示。 */
export function Unlock({ track }: { track: TrackDetail }) {
  const me = useMe(), { cost, short, busy, run } = useUnlock(track);
  if (!me || track.access !== 'battery') return null;
  const unlock = async () => {
    if (!await confirm({ title: `用 ${formatBatteries(cost)} 顆電池解鎖？`, confirm: '解鎖', body: `你有 ${formatBatteries(me.batteries)} 顆，解鎖後剩 ${formatBatteries(me.batteries - cost)} 顆。\n解鎖後可以一直聽，不會再扣。` })) return;
    await run();
  };
  return (
    <div className="grid w-full gap-2">
      {short ? <ButtonLink href={to.battery} size="lg" block icon={BatteryCharging}>怎麼拿到電池</ButtonLink> : <Button size="lg" block icon={BatteryCharging} busy={busy} onClick={unlock}>解鎖</Button>}
      <p className="text-center">你有 {formatBatteries(me.batteries)} 顆{short && `，還差 ${formatBatteries(cost - me.batteries)} 顆`}</p>
    </div>
  );
}
