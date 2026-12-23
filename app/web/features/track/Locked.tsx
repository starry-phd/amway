import { BatteryCharging, KeyRound, Lock, LogIn, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatBatteries } from '../../../shared/battery';
import type { TrackDetail } from '../../../shared/types';
import { api, url } from '../../core/api';
import { to } from '../../core/links';
import { askLogin } from '../../core/login';
import { useMe } from '../../core/query';
import { Button, ButtonLink } from '../../ui';
import { Unlock } from '../battery/Unlock';
import { acceptGrant, PasswordForm, type Opened } from '../share/PasswordForm';

const needsRank = (track: TrackDetail) => track.requiredRank !== '無';

/** 還不能聽時：說明差在哪裡，並給下一步。 */
export function Locked({ track }: { track: TrackDetail }) {
  const me = useMe();
  const show = (Icon: LucideIcon, title: ReactNode, body: ReactNode, action: ReactNode) => (
    <div className="grid grid-cols-1 justify-items-center gap-3 rounded-3xl border border-line bg-surface/60 px-5 py-6 text-center">
      <Icon className="size-9 text-star" aria-hidden />
      <div><p className="text-xl font-bold">{title}</p>{body && <p className="mt-1 text-muted">{body}</p>}</div>
      {action}
    </div>
  );
  switch (track.access) {
    case 'login': return show(LogIn, '登入後就能聽', needsRank(track) ? `這場錄音開放給「${track.requiredRank}」以上的夥伴。` : track.unlockCost ? `登入後用 ${formatBatteries(track.unlockCost)} 顆電池解鎖。` : '',
      <Button size="lg" block icon={LogIn} onClick={() => askLogin(`登入後就能聽《${track.title}》`)}>登入／免費註冊</Button>);
    case 'rank': return show(Lock, `需要「${track.requiredRank}」以上`,
      me?.rankStatus === 'pending' ? `你填的「${me.claimedRank}」正在審核，通過後就能聽。` : `你目前的獎銜是「${me?.rank || '無'}」。${me?.rank === '無' ? '填好獎銜並通過審核就能聽。' : '有新的獎銜嗎？更新後就能聽。'}`,
      me?.rankStatus !== 'pending' && <ButtonLink size="lg" block href={to.editProfile}>更新我的獎銜</ButtonLink>);
    case 'battery': return show(BatteryCharging, `用 ${formatBatteries(track.unlockCost)} 顆電池解鎖`, '解鎖一次，之後都能聽。', <Unlock track={track} />);
    case 'vip': return show(KeyRound, '這是私密錄音', '請輸入上傳者給你的密碼。',
      <PasswordForm open={async password => acceptGrant(await api.post<Opened>(url`/api/tracks/${track.id}/vip/open`, { password }))} />);
    default: return null;
  }
}
