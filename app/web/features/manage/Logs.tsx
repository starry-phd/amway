import { useInfiniteQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import type { AdminLogPage } from '../../../shared/manage';
import { relativeTime } from '../../../shared/time';
import { api, url } from '../../core/api';
import { Button, Empty, ErrorNote, Spinner } from '../../ui';
import { SearchBox } from '../shared/SearchBox';

/** 後台的操作紀錄：誰在什麼時候做了什麼。 */
export function Logs() {
  const [search, setSearch] = useState('');
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey: ['manage', 'logs', search], initialPageParam: 0, getNextPageParam: (page: AdminLogPage) => page.next || undefined,
    queryFn: ({ pageParam }) => api.get<AdminLogPage>(`${url`/api/manage/logs?search=${search}`}${pageParam ? `&before=${pageParam}` : ''}`)
  });
  const logs = data?.pages.flatMap(page => page.logs) || [];
  return (
    <div className="grid grid-cols-1 gap-3">
      <SearchBox value={search} onSearch={setSearch} label="搜尋最近一年的紀錄" />
      {error ? <ErrorNote error={error} onRetry={refetch} /> : !data ? <Spinner /> : !logs.length ? <Empty icon={ScrollText} title={search ? `沒有「${search}」的紀錄` : '還沒有操作紀錄'} /> : (
        <ul className="card divide-y divide-line px-4">{logs.map(({ id, actor, action, target, detail, at }) => (
          <li key={id} className="py-3"><p><b>{action}</b>{target && <span className="ml-2 break-words">{target}</span>}</p>{detail && <p className="break-words text-muted">{detail}</p>}<p className="text-sm text-muted">{actor}・{relativeTime(at)}</p></li>
        ))}</ul>
      )}
      {hasNextPage && <Button variant="soft" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>看更早的紀錄</Button>}
    </div>
  );
}
