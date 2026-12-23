import { useQuery } from '@tanstack/react-query';
import type { MyProfile, ProfileSaved } from '../../../shared/members';
import { api } from '../../core/api';
import { queryClient, refreshSession, useMe } from '../../core/query';
import { toast } from '../../ui/feedback';

export const useProfile = () => {
  const me = useMe();
  return useQuery({ queryKey: ['profile', me?.id], queryFn: () => api.get<MyProfile>('/api/me/profile'), enabled: Boolean(me) });
};

/** 存檔後：顯示結果，並讓名字、頭像、電池一起更新。 */
export async function afterProfileSaved({ reward }: Pick<ProfileSaved, 'reward'>, message: string) {
  if (reward) toast.reward(`基本資料填完了，拿到 ${reward} 顆電池！`);
  else toast.ok(message);
  await Promise.all([refreshSession(), queryClient.invalidateQueries({ queryKey: ['profile'] }), queryClient.invalidateQueries({ queryKey: ['batteries'] })]);
}
