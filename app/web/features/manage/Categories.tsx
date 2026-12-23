import { GripVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Category } from '../../../shared/catalog';
import { api, url } from '../../core/api';
import { Button, Card, Empty, ErrorNote, Field, IconButton, Input, Sheet, Spinner, cx } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { StickyBar } from '../me/StickyBar';
import { refreshStudio, useCategories } from '../studio/data';

const move = <T,>(list: T[], from: number, to: number) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };

/** 首頁分類的順序與名稱。拖曳把手，或選到把手後按上下鍵都能排。 */
export function Categories() {
  const { data, error, refetch } = useCategories();
  const [order, setOrder] = useState<string[]>([]);
  const [dragging, setDragging] = useState('');
  const [editing, setEditing] = useState<{ from: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (data) setOrder(data.map(({ name }) => name)); }, [data]);

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await action(); await refreshStudio(); setEditing(null); toast.ok(message); } catch (failure) { toast.error(failure); } finally { setBusy(false); }
  };
  const drag = (name: string) => (event: PointerEvent) => {
    event.preventDefault();
    setDragging(name);
    // 排序時這一列會在畫面上換位置，所以在 window 上聽，不靠把手自己
    const onMove = ({ clientY }: globalThis.PointerEvent) => {
      const rows = [...list.current?.children || []].map(row => row.getBoundingClientRect());
      const to = rows.findIndex(({ top, bottom }) => clientY >= top && clientY < bottom);
      if (to >= 0) setOrder(current => { const from = current.indexOf(name); return from === to ? current : move(current, from, to); });
    };
    const stop = () => { setDragging(''); removeEventListener('pointermove', onMove); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  };
  const keys = (at: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const to = at + ({ ArrowUp: -1, ArrowDown: 1 }[event.key] || 0);
    if (to === at || to < 0 || to >= order.length) return;
    event.preventDefault();
    const handle = event.currentTarget;
    setOrder(move(order, at, to));
    requestAnimationFrame(() => handle.focus()); // 換位置後把手會失去焦點，接回來才能連續按
  };

  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;
  const counts = new Map(data.map(({ name, count }: Category) => [name, count]));
  const changed = order.length === data.length && order.some((name, i) => name !== data[i].name);
  const remove = async (name: string) => {
    const count = counts.get(name);
    if (await confirm({ title: `刪除「${name}」？`, body: count ? `有 ${count} 場錄音用這個分類，會一起拿掉；錄音本身不會刪除。` : '沒有錄音使用這個分類。', confirm: '刪除', danger: true })) await run(() => api.delete(url`/api/manage/categories/${name}`), '刪除了');
  };
  const save = () => editing && void run(() => editing.from ? api.put(url`/api/manage/categories/${editing.from}`, { name: editing.name }) : api.post('/api/manage/categories', { name: editing.name }), editing.from ? '所有錄音都改好了' : '新增好了');
  return (
    <div className="grid grid-cols-1 gap-3">
      <Card title="分類" actions={<Button size="sm" variant="soft" icon={Plus} className="min-h-11!" onClick={() => setEditing({ from: '', name: '' })}>新增</Button>}>
        {order.length ? <ul ref={list} className="grid grid-cols-1">{order.map((name, i) => (
          <li key={name} className={cx('flex min-h-14 items-center gap-1 border-b border-line last:border-0', dragging === name && 'rounded-2xl bg-tint')}>
            <IconButton label={`移動「${name}」：拖曳，或按上下鍵`} icon={GripVertical} className="-ml-2 cursor-grab touch-none" onPointerDown={drag(name)} onKeyDown={keys(i)} />
            <span className="min-w-0 flex-1 truncate font-semibold">{name}</span><span className="text-sm text-muted tabular-nums">{counts.get(name)} 場</span>
            <IconButton label={`改名：${name}`} icon={Pencil} onClick={() => setEditing({ from: name, name })} />
            <IconButton label={`刪除：${name}`} icon={Trash2} className="-mr-2" onClick={() => void remove(name)} />
          </li>
        ))}</ul> : <Empty title="還沒有分類" />}
      </Card>
      {changed && <StickyBar><span className="min-w-0 flex-1 truncate font-semibold">順序改過了</span><Button size="sm" variant="ghost" className="min-h-11!" onClick={() => setOrder(data.map(({ name }) => name))}>還原</Button><Button size="sm" className="min-h-11!" busy={busy} onClick={() => void run(() => api.put('/api/manage/categories', { order }), '順序存好了')}>儲存</Button></StickyBar>}
      <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.from ? '分類改名' : '新增分類'} footer={<><Button block variant="outline" onClick={() => setEditing(null)}>取消</Button><Button block busy={busy} disabled={!editing?.name.trim()} onClick={save}>儲存</Button></>}>
        <form onSubmit={event => { event.preventDefault(); save(); }}><Field label="分類名稱">{props => <Input {...props} maxLength={20} value={editing?.name || ''} onChange={event => setEditing({ from: editing?.from || '', name: event.target.value })} />}</Field></form>
      </Sheet>
    </div>
  );
}
