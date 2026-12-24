import { UserRoundPen, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { taiwanDay } from '../../../shared/time';
import { to } from '../../core/links';
import { useSession } from '../../core/query';
import { saved } from '../../core/store';
import { ButtonLink, IconButton, cx } from '../../ui';

const KEY = 'echo_profile_reminder';
/** 後台設定的秒數太短會來不及看，至少停留 10 秒。 */
const MIN_SECONDS = 10;

/** 首頁上方：基本資料還沒填完的提醒。關掉之後今天不再出現。 */
export function ProfileReminder() {
  const session = useSession().data;
  const missing = session?.me?.missingProfile || [];
  const seconds = Math.max(MIN_SECONDS, session?.settings.hintSeconds || 0);
  const [open, setOpen] = useState(() => saved.get(KEY, '') !== taiwanDay());
  const show = open && missing.length > 0;
  useEffect(() => {
    if (!show) return;
    const timer = setTimeout(() => setOpen(false), seconds * 1000);
    return () => clearTimeout(timer);
  }, [show, seconds]);
  if (!missing.length) return null;
  return (
    <div className={cx('grid transition-[grid-template-rows,opacity] duration-300', show ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0')} inert={!show}>
      <div className="min-h-0 overflow-hidden">
        <aside aria-label="補基本資料" className="mb-4 flex items-center gap-x-3 rounded-2xl bg-tint py-2 pl-4 pr-1 max-sm:gap-x-2 max-sm:pl-3 text-brand-ink">
          <UserRoundPen className="size-6 shrink-0 max-sm:hidden" aria-hidden />
          <p className="min-w-0 flex-1 text-[min(1em,4.4vw)] font-semibold leading-snug">基本資料還差 {missing.length} 項，填完有電池</p>
          <ButtonLink href={to.editProfile} size="sm" className="shrink-0 whitespace-nowrap px-3! text-[min(.875rem,4.2vw)]!">去填寫</ButtonLink>
          <IconButton label="今天不再提醒" icon={X} onClick={() => { saved.set(KEY, taiwanDay()); setOpen(false); }} />
        </aside>
      </div>
    </div>
  );
}
