import { BatteryCharging } from 'lucide-react';
import { formatBatteries } from '../../../shared/battery';
import { askLogin } from '../../core/login';
import { useSession } from '../../core/query';
import { cx } from '../../ui';

/**
 * 抽到之後，標題下面講電池的那一行，每一款介面都用這個。
 * 會員：當天聽完這一場送幾顆（伺服器說不送就不寫）。
 * 訪客：登入的好處，點了就登入。訪客抽到的這一場不算數，所以要寫「再召喚」，不能說聽完這一場就送。
 */
export function Bonus({ bonus, className, icon }: { bonus: number; className?: string; icon?: string }) {
  const session = useSession().data, look = cx('inline-flex items-center gap-2 font-semibold', className), battery = <BatteryCharging className={cx('size-5 shrink-0', icon)} aria-hidden />;
  if (bonus > 0) return <p className={look}>{battery}<span>今天聽完，<span className="inline-block">再送你 {formatBatteries(bonus)} 顆電池</span></span></p>;
  const reward = session && !session.me ? session.settings.luckyReward : 0;
  if (!reward) return null;
  const amount = `${formatBatteries(reward)} 顆電池`; // 字小一點點，手機才放得下一行
  return (
    <button type="button" onClick={() => askLogin(`登入會員再召喚繁星，當天聽完抽到的那一場，就送你 ${amount}。`)} className={cx(look, 'text-center')}>
      {battery}<span className="text-[min(1em,4.2vw)] underline decoration-1 underline-offset-4"><span className="inline-block">登入再召喚，</span><span className="inline-block">今天聽完送 {amount}</span></span>
    </button>
  );
}
