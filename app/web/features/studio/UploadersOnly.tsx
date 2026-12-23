import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMe } from '../../core/query';
import { Empty } from '../../ui';
import { MembersOnly } from '../me/MembersOnly';

function Gate({ children }: { children: ReactNode }) {
  return useMe()?.canUpload ? children : <Empty icon={Lock} title="還沒有開放你上傳">想分享錄音的話，請管理員幫你開通。</Empty>;
}
export const UploadersOnly = ({ children }: { children: ReactNode }) => <MembersOnly reason="登入後才能管理錄音"><Gate>{children}</Gate></MembersOnly>;
