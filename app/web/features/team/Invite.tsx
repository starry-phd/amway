import { useQuery } from '@tanstack/react-query';
import { LogIn, Unlink, UserRoundPlus } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import { UPLINE_LABELS, type Invite as InviteData } from '../../../shared/members';
import { api, RequestError, url } from '../../core/api';
import { to } from '../../core/links';
import { askLogin } from '../../core/login';
import { refreshAll, useMe } from '../../core/query';
import { Avatar, Button, ButtonLink, Card, Empty, Page, Spinner } from '../../ui';
import { toast } from '../../ui/feedback';

/** 從邀請連結進來：看清楚是誰邀請，按下確認才會改自己的上手。 */
export default function Invite({ params }: { params: { code: string } }) {
  const me = useMe();
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const { code } = params;
  const { data, error } = useQuery({ queryKey: ['invite', code, me?.id], queryFn: () => api.get<InviteData>(url`/api/invites/${code}`) });
  const login = () => askLogin('登入後就能加入組織');
  const accept = async () => {
    setBusy(true);
    try {
      const { inviter } = await api.post<{ inviter: string }>(url`/api/invites/${code}`);
      await refreshAll();
      toast.ok(`你已經加入${inviter}的組織`);
      navigate(to.team, { replace: true });
    } catch (failure) { toast.error(failure); setBusy(false); }
  };
  return (
    <Page title="組織邀請" hideTitle>
      {data ? (
        <Card className="mx-auto max-w-md p-7! text-center">
          <Avatar person={{ name: data.inviter, avatar: data.avatar }} size={104} className="mx-auto" />
          <h2 className="mt-4 text-2xl font-bold">{data.inviter}</h2>
          <p className="font-medium text-brand-ink">{data.rank}</p>
          <p className="my-5 text-lg">邀請你加入組織。確認後，你的「{UPLINE_LABELS[data.kind]}」會設成{data.inviter}{data.current && data.current !== data.inviter && `，取代原本的${data.current}`}。</p>
          {me ? <Button block size="lg" icon={UserRoundPlus} busy={busy} onClick={accept}>加入組織</Button> : <Button block size="lg" icon={LogIn} onClick={login}>登入後加入</Button>}
        </Card>
      ) : error instanceof RequestError && error.status === 401 ? <Empty icon={LogIn} title="登入後就能看到是誰邀請你" action={<Button icon={LogIn} onClick={login}>登入會員</Button>} />
        : error ? <Empty icon={Unlink} title="這個邀請不能使用" action={<ButtonLink href="/" variant="soft">回首頁</ButtonLink>}>{(error as Error).message}</Empty> : <Spinner />}
    </Page>
  );
}
