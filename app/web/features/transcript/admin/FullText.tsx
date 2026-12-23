import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import type { Segment, TranscriptFull, TranscriptRow } from '../../../../shared/transcripts';
import { clock } from '../../../../shared/time';
import { api, url } from '../../../core/api';
import { useTracks } from '../../../core/query';
import { play } from '../../../player/engine';
import { Button, ErrorNote, Sheet, Spinner, Tabs } from '../../../ui';

const stamp = (seconds: number, mark: string) => new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23).replace('.', mark);
const FORMATS: [string, (segments: Segment[]) => string][] = [
  ['txt', segments => segments.map(segment => segment.text).join('\n')],
  ['srt', segments => segments.map(({ start, end, text }, i) => `${i + 1}\n${stamp(start, ',')} --> ${stamp(end, ',')}\n${text}\n`).join('\n')],
  ['vtt', segments => `WEBVTT\n\n${segments.map(({ start, end, text }) => `${stamp(start, '.')} --> ${stamp(end, '.')}\n${text}\n`).join('\n')}`]
];
function download(name: string, text: string) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** 整份逐字稿：和原始辨識對照、點句子試聽、下載。 */
export function FullText({ row, onClose }: { row: TranscriptRow | null; onClose: () => void }) {
  const id = row?.trackId || '';
  const track = useTracks().data?.find(item => item.id === id);
  const [view, setView] = useState<'segments' | 'original'>('segments');
  const { data, error, refetch } = useQuery({ queryKey: ['transcript', 'full', id], enabled: Boolean(id), queryFn: () => api.get<TranscriptFull>(url`/api/manage/transcripts/${id}`) });
  return (
    <Sheet open={Boolean(row)} onClose={onClose} title={row?.title || ''} wide footer={data && <div className="flex flex-1 flex-wrap justify-center gap-2">{FORMATS.map(([type, make]) => <Button key={type} size="sm" variant="outline" icon={Download} onClick={() => download(`${row!.title}.${type}`, make(data[view]))}>{type.toUpperCase()}</Button>)}</div>}>
      {error ? <ErrorNote error={error} onRetry={refetch} /> : !data ? <Spinner /> : <>
        <Tabs value={view} onChange={setView} label="版本" options={[{ value: 'segments', label: '目前的內容' }, { value: 'original', label: '原始辨識' }]} />
        <ul className="mt-3">{data[view].map(segment => (
          <li key={segment.id} className="[contain-intrinsic-size:auto_3rem] [content-visibility:auto]"><button type="button" disabled={!track} onClick={() => track && void play(track, segment.start)} className="grid min-h-11 w-full grid-cols-[3.8rem_1fr] items-baseline gap-2 rounded-xl px-1 py-2 text-left hover:bg-tint/60">
            <span className="text-right text-sm text-muted tabular-nums">{clock(segment.start)}</span><span className="min-w-0 break-words">{segment.text}</span></button></li>
        ))}</ul>
      </>}
    </Sheet>
  );
}
