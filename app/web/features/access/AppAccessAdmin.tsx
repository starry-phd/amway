import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../core/api';
import { queryClient } from '../../core/query';
import { Card, ErrorNote, Input, Spinner, Switch, Tabs } from '../../ui';
import { toast } from '../../ui/feedback';

type Access = { apps: { id: string; label: string }[]; members: { id: string; name: string; apps: string[] }[] };
const key = ['app-access'];

/** 後台的「其他 App」區塊：決定每位會員可以使用哪些繁星 App。 */
export default function AppAccessAdmin() {
  const { data, error, refetch } = useQuery({ queryKey: key, queryFn: () => api.get<Access>('/api/app-access') });
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;

  const app = data.apps.find(item => item.id === selected) || data.apps[0];
  const shown = data.members.filter(member => member.name.toLowerCase().includes(search.trim().toLowerCase()));
  const toggle = async (member: string, allowed: boolean) => {
    const before = data;
    queryClient.setQueryData<Access>(key, { ...data, members: data.members.map(row => row.id === member ? { ...row, apps: allowed ? [...row.apps, app.id] : row.apps.filter(id => id !== app.id) } : row) });
    try { await api.put('/api/app-access', { member, app: app.id, allowed }); } catch (failed) { queryClient.setQueryData(key, before); toast.error(failed); }
  };
  return (
    <div className="grid grid-cols-1 gap-4">
      <Tabs label="選擇 App" value={app.id} onChange={setSelected} options={data.apps.map(({ id, label }) => ({ value: id, label }))} />
      <Card title={`可以使用${app.label}的會員`} actions={<span className="text-muted tabular-nums">{data.members.filter(member => member.apps.includes(app.id)).length}／{data.members.length} 位</span>}>
        <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="搜尋名字" aria-label="搜尋會員" />
        <div className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          {shown.map(member => <Switch key={member.id} label={member.name} checked={member.apps.includes(app.id)} onChange={allowed => void toggle(member.id, allowed)} />)}
        </div>
      </Card>
    </div>
  );
}
