import { useState } from 'react';
import { MAX_CATEGORIES, MAX_COMMENT_REWARD, MAX_UNLOCK, REQUIRED_RANKS, type BatchChange } from '../../../shared/studio';
import { api } from '../../core/api';
import { Button, Chip, Field, Input, Select, Sheet } from '../../ui';
import { toast } from '../../ui/feedback';
import { rankLabel, refreshStudio, useCategories } from './data';

const VISIBILITY: Record<string, BatchChange> = { show: { isHidden: false }, hide: { isHidden: true, hiddenShare: false }, share: { isHidden: true, hiddenShare: true } };

/** 一次修改多場錄音：每一欄預設「不變」，只有選過的才會改。 */
export function BatchSheet({ ids, onClose, onSaved }: { ids: string[]; onClose: () => void; onSaved: () => void }) {
  const categories = useCategories();
  const [picked, setPicked] = useState<string[]>([]);
  const [form, setForm] = useState({ rank: '', unlock: '', reward: '', guest: '', visibility: '' });
  const [busy, setBusy] = useState(false);
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (event: { target: { value: string } }) => setForm(all => ({ ...all, [key]: event.target.value })) });
  const change: BatchChange = {
    ...(picked.length && { categories: picked }), ...(form.rank && { requiredRank: form.rank }), ...(form.unlock !== '' && { unlockCost: Number(form.unlock) }), ...(form.reward !== '' && { commentReward: Number(form.reward) }),
    ...(form.guest && { guestVisible: form.guest === 'yes' }), ...VISIBILITY[form.visibility]
  };
  const save = async () => {
    setBusy(true);
    try {
      const { changed } = await api.put<{ changed: number }>('/api/studio/tracks', { ids, change });
      void refreshStudio();
      toast.ok(`改好 ${changed} 場`);
      onSaved();
    } catch (error) { toast.error(error); setBusy(false); }
  };
  const toggle = (name: string) => setPicked(list => list.includes(name) ? list.filter(item => item !== name) : list.length < MAX_CATEGORIES ? [...list, name] : list);
  return (
    <Sheet open onClose={onClose} title={`修改 ${ids.length} 場錄音`} footer={<><Button block variant="outline" onClick={onClose}>取消</Button><Button block busy={busy} disabled={!Object.keys(change).length} onClick={() => void save()}>儲存</Button></>}>
      <div className="grid grid-cols-1 gap-5">
        <div className="grid gap-2" role="group" aria-label="分類"><span className="font-semibold">分類<span className="ml-2 text-sm font-normal text-muted">{picked.length ? '會取代原本的分類' : '不變'}</span></span>
          <div className="flex flex-wrap gap-2">{categories.data?.map(({ name }) => <Chip key={name} active={picked.includes(name)} className="min-h-11" onClick={() => toggle(name)}>{name}</Chip>)}</div></div>
        <Field label="瀏覽權限">{props => <Select {...props} {...field('rank')}><option value="">不變</option>{REQUIRED_RANKS.map(name => <option key={name} value={name}>{rankLabel(name)}</option>)}</Select>}</Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="解鎖要用（顆）">{props => <Input {...props} {...field('unlock')} type="number" inputMode="numeric" min={0} max={MAX_UNLOCK} placeholder="不變" />}</Field>
          <Field label="寫心得送（顆）">{props => <Input {...props} {...field('reward')} type="number" inputMode="numeric" min={0} max={MAX_COMMENT_REWARD} placeholder="不變" />}</Field>
        </div>
        <Field label="隱藏">{props => <Select {...props} {...field('visibility')}><option value="">不變</option><option value="show">不隱藏</option><option value="hide">隱藏</option><option value="share">隱藏但可以分享</option></Select>}</Field>
        <Field label="訪客的首頁">{props => <Select {...props} {...field('guest')}><option value="">不變</option><option value="yes">顯示</option><option value="no">不顯示</option></Select>}</Field>
      </div>
    </Sheet>
  );
}
