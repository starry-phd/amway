import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { REPORTS, toCsv, type Cell, type Report, type ReportName } from '../../../shared/manage';
import { api, url } from '../../core/api';
import { Button, Empty, ErrorNote, Spinner, Tabs, cx } from '../../ui';
import { toast } from '../../ui/feedback';
import { saveCsv } from './data';

const load = (name: ReportName, before: string) => api.get<Report>(before ? url`/api/manage/reports/${name}?before=${before}` : url`/api/manage/reports/${name}`);
const compare = (a: Cell, b: Cell) => typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'zh-Hant', { numeric: true });

function Table({ name }: { name: ReportName }) {
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['manage', 'report', name], initialPageParam: '', queryFn: ({ pageParam }) => load(name, pageParam), getNextPageParam: page => page.next || undefined, staleTime: 5 * 60_000
  });
  const [sort, setSort] = useState<{ column: number; down: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => {
    const all = data?.pages.flatMap(page => page.rows) || [];
    return sort ? [...all].sort((a, b) => compare(a[sort.column], b[sort.column]) * (sort.down ? -1 : 1)) : all;
  }, [data, sort]);
  if (error) return <ErrorNote error={error} onRetry={refetch} />;
  if (!data) return <Spinner />;
  const [{ columns, next }] = data.pages;
  // 分頁的表只載入了一部分，排序會讓人誤以為是全部的名次
  const sortable = next === undefined;
  const exportAll = async () => {
    setBusy(true);
    try {
      const all = data.pages.flatMap(page => page.rows);
      for (let before = data.pages.at(-1)!.next; before;) { const page = await load(name, before); all.push(...page.rows); before = page.next; }
      await saveCsv(toCsv({ columns, rows: sortable ? rows : all }), REPORTS[name]);
    } catch (failure) { toast.error(failure); } finally { setBusy(false); }
  };
  if (!rows.length) return <Empty title="還沒有資料" />;
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex min-h-11 items-center"><p className="flex-1 font-semibold text-muted">{sortable ? `共 ${rows.length} 筆` : `最近 ${rows.length} 筆`}</p><Button size="sm" variant="soft" icon={Download} className="min-h-11!" busy={busy} onClick={() => void exportAll()}>匯出 CSV</Button></div>
      <div className="card relative max-h-[70dvh] overflow-auto overscroll-contain" tabIndex={0} role="region" aria-label={`${REPORTS[name]}報表`}>
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead><tr>{columns.map((label, i) => {
            const active = sort?.column === i;
            const Icon = sort?.down ? ArrowDown : ArrowUp;
            return (
              <th key={label} scope="col" aria-sort={active ? sort.down ? 'descending' : 'ascending' : undefined} className={cx('sticky top-0 border-b border-line bg-sunken p-0', i ? 'z-10' : 'left-0 z-20')}>
                {sortable ? <button type="button" className="flex min-h-12 w-full items-center gap-1 whitespace-nowrap px-3 font-semibold hover:text-brand-ink" onClick={() => setSort({ column: i, down: active ? !sort.down : typeof rows[0][i] === 'number' })}>{label}{active && <Icon className="size-4 text-brand-ink" aria-hidden />}</button>
                  : <span className="flex min-h-12 items-center whitespace-nowrap px-3 font-semibold">{label}</span>}
              </th>);
          })}</tr></thead>
          <tbody>{rows.map((row, r) => <tr key={r}>{row.map((cell, i) => (
            <td key={i} className={cx('border-b border-line px-3 py-2.5 align-top', typeof cell === 'number' ? 'text-right tabular-nums' : String(cell).length > 14 ? 'min-w-56 max-w-md whitespace-pre-wrap break-words' : 'whitespace-nowrap', !i && 'sticky left-0 z-10 bg-surface font-semibold max-sm:min-w-32 max-sm:max-w-40 max-sm:whitespace-normal')}>{cell}</td>
          ))}</tr>)}</tbody>
        </table>
      </div>
      {hasNextPage && <Button variant="soft" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>看更早的</Button>}
    </div>
  );
}

export function Reports() {
  const [name, setName] = useState<ReportName>('tracks');
  return (
    <div className="grid grid-cols-1 gap-3">
      <Tabs label="報表" value={name} onChange={setName} options={Object.entries(REPORTS).map(([value, label]) => ({ value: value as ReportName, label }))} />
      <Table key={name} name={name} />
    </div>
  );
}
