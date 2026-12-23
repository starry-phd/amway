import { LogIn } from 'lucide-react';
import type { ReactNode } from 'react';
import { askLogin } from '../../core/login';
import { useSession } from '../../core/query';
import { Button, Empty, Spinner } from '../../ui';

/** 會員專屬的頁面：還沒登入就請他登入，登入後原地顯示內容。 */
export function MembersOnly({ reason, children }: { reason: string; children: ReactNode }) {
  const session = useSession();
  if (session.isPending) return <Spinner />;
  return session.data?.me ? children : <Empty icon={LogIn} title={reason} action={<Button icon={LogIn} onClick={() => askLogin(reason)}>登入會員</Button>} />;
}
