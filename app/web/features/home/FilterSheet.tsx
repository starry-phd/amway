import { useMemo, useState, type ReactNode } from 'react';
import type { Track } from '../../../shared/types';
import { Button, Chip, Field, Select, Sheet } from '../../ui';
import { BATTERY, facets, HEARD, keywordChoices, LENGTHS, matches, type Filters } from './filters';

const KEYWORDS_SHOWN = 24;
const CLEARED: Partial<Filters> = { speaker: '', badge: '', rank: '', series: '', battery: '', length: '', heard: '', playable: '', fav: '', kw: [] };

const CHIP = 'min-h-11 px-4! text-base!';
const Group = ({ title, children }: { title: string; children: ReactNode }) => <section role="group" aria-label={title}><h3 className="mb-2 font-semibold">{title}</h3><div className="flex flex-wrap gap-2">{children}</div></section>;

/** 進階篩選。關掉視窗（按鈕、返回、點旁邊）都會套用，不會白選。 */
export function FilterSheet({ tracks, filters, member, onClose }: { tracks: Track[]; filters: Filters; member: boolean; onClose: (filters: Filters) => void }) {
  const [draft, setDraft] = useState(filters);
  const [allKeywords, setAllKeywords] = useState(false);
  const options = useMemo(() => facets(tracks), [tracks]);
  const keywords = useMemo(() => keywordChoices(tracks, draft), [tracks, draft]);
  const count = tracks.filter(track => matches(track, draft)).length;
  const set = (change: Partial<Filters>) => setDraft({ ...draft, ...change });
  const toggle = (key: 'playable' | 'fav', label: string) => <Chip active={Boolean(draft[key])} className={CHIP} onClick={() => set({ [key]: draft[key] ? '' : '1' })}>{label}</Chip>;
  const choice = (key: 'battery' | 'length' | 'heard', list: { value: string; label: string }[]) => list.map(({ value, label }) =>
    <Chip key={value} active={draft[key] === value} className={CHIP} onClick={() => set({ [key]: draft[key] === value ? '' : value })}>{label}</Chip>);
  const select = (key: 'speaker' | 'badge' | 'rank' | 'series', label: string, all: string, list: { value: string; label: string }[]) => (
    <Field label={label}>{field => <Select {...field} value={draft[key]} onChange={event => set({ [key]: event.target.value })}>
      <option value="">{all}</option>{list.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </Select>}</Field>
  );
  return (
    <Sheet open onClose={() => onClose(draft)} title="篩選錄音" wide footer={<>
      <Button block variant="outline" onClick={() => set(CLEARED)}>清除條件</Button>
      <Button block onClick={() => onClose(draft)}>{count ? `看 ${count} 場` : '沒有符合的'}</Button>
    </>}>
      <div className="grid grid-cols-1 gap-6">
        <Group title="只看">{member && toggle('playable', '現在能聽的')}{member && toggle('fav', '我的收藏')}{choice('heard', HEARD)}</Group>
        {member && <Group title="電池">{choice('battery', BATTERY)}</Group>}
        <Group title="長度">{choice('length', LENGTHS)}</Group>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {select('speaker', '演講人', '所有演講人', options.speakers)}
          {select('badge', '講師獎銜', '所有獎銜', options.badges)}
          {select('series', '系列', '所有系列', options.series)}
          {select('rank', '收聽資格', '所有資格', options.ranks)}
        </div>
        {keywords.length > 0 && <Group title="關鍵字（可以選好幾個）">
          {keywords.slice(0, allKeywords ? undefined : KEYWORDS_SHOWN).map(([name, total]) => <Chip key={name} active={draft.kw.includes(name)} className={`${CHIP} max-w-full`} onClick={() => set({ kw: draft.kw.includes(name) ? draft.kw.filter(item => item !== name) : [...draft.kw, name] })}><span className="truncate">{name}</span><span className="opacity-75">{total}</span></Chip>)}
          {!allKeywords && keywords.length > KEYWORDS_SHOWN && <Chip className={`${CHIP} bg-transparent! underline underline-offset-4`} onClick={() => setAllKeywords(true)}>看全部 {keywords.length} 個</Chip>}
        </Group>}
      </div>
    </Sheet>
  );
}
