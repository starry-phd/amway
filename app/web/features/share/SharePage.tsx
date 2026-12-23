import { CalendarX2, KeyRound, Link2Off, WifiOff, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { navigate } from 'wouter/use-browser-location';
import { api, RequestError, url } from '../../core/api';
import { to } from '../../core/links';
import { Button, ButtonLink, Empty, Page, Spinner } from '../../ui';
import { acceptGrant, PasswordForm, type Opened } from './PasswordForm';

const PROBLEMS: Record<string, [icon: LucideIcon, title: string]> = { SHARE_GONE: [Link2Off, '這個連結打不開'], SHARE_EXPIRED: [CalendarX2, '這個連結過期了'] };

/** 從分享網址進來：核對後換到錄音的詳細頁。私密錄音的密碼就接在網址的問號後面。 */
export default function SharePage({ params }: { params: { slug: string } }) {
  const [problem, setProblem] = useState<RequestError | null>(null);
  async function open(password = '') {
    const opened = await api.post<Opened>(url`/api/share/${params.slug}/open`, password ? { password } : {});
    await acceptGrant(opened);
    // 換掉網址，密碼不會留在瀏覽紀錄或下一次的截圖裡
    navigate(to.track(opened.trackId), { replace: true });
  }
  const start = () => { setProblem(null); open(location.search.match(/^\?(\d{4,12})(?=[&=]|$)/)?.[1]).catch(setProblem); };
  useEffect(start, [params.slug]);

  const [Icon, title] = PROBLEMS[problem?.code || ''] || [WifiOff, '暫時打不開'];
  return (
    <Page title="分享的錄音" hideTitle>
      {!problem ? <Spinner label="正在打開錄音" />
        : problem.code.startsWith('PASSWORD') || problem.status === 429 ? (
          <div className="card mx-auto mt-6 grid max-w-md justify-items-center gap-5 px-6 py-10 text-center">
            <span className="grid size-16 place-items-center rounded-full bg-tint text-brand-ink"><KeyRound className="size-8" aria-hidden /></span>
            <div><h1 className="text-2xl font-bold">有人分享一場錄音給你</h1><p className="mt-1 text-muted">這是私密錄音，請輸入對方給你的密碼。</p></div>
            <PasswordForm open={open} problem={problem.code === 'PASSWORD_REQUIRED' ? '' : problem.message} />
          </div>)
        : <Empty icon={Icon} title={title} action={problem.code in PROBLEMS ? <ButtonLink href={to.home}>去首頁聽其他錄音</ButtonLink> : <Button onClick={start}>再試一次</Button>}>{problem.message}</Empty>}
    </Page>
  );
}
