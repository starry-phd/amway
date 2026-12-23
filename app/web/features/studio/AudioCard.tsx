import { CloudUpload, FileAudio, Pause, Play, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { AUDIO_EXTENSIONS, AUDIO_TYPES, fileExtension, HEAD_BYTES, MAX_AUDIO_BYTES, sniffAudio } from '../../../shared/studio';
import { minutesLabel } from '../../../shared/time';
import { Button, Card, IconButton, cx } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { cancel, upload } from './upload';

const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10_485_760 ? 1 : 0);

/** 送出前先在手機上檢查，不用等傳了半天才知道檔案不對。 */
async function check(file: File): Promise<string> {
  if (!(AUDIO_EXTENSIONS as readonly string[]).includes(fileExtension(file.name))) return `這不是錄音檔。可以上傳 ${AUDIO_EXTENSIONS.join('、')}。`;
  if (file.size > MAX_AUDIO_BYTES) return `檔案有 ${megabytes(file.size)} MB，最大只能 ${megabytes(MAX_AUDIO_BYTES)} MB。`;
  return sniffAudio(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer())) ? '' : '這個檔案的內容不是錄音，可能沒有錄完整或副檔名寫錯了。';
}

/** 儲存前可以先聽一下，確認沒有選錯檔。 */
function Preview({ file }: { file: File }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [source, setSource] = useState('');
  const [playing, setPlaying] = useState(false);
  useEffect(() => { const address = URL.createObjectURL(new Blob([file], { type: AUDIO_TYPES[fileExtension(file.name)] })); setSource(address); return () => URL.revokeObjectURL(address); }, [file]);
  return <>
    <audio ref={audio} src={source || undefined} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
    <IconButton label={playing ? '停止試聽' : '試聽'} icon={playing ? Pause : Play} className="bg-tint" onClick={() => playing ? audio.current?.pause() : void audio.current?.play().catch(() => toast.error('這支手機不能試聽這種格式，上傳不受影響'))} />
  </>;
}

/** 錄音檔：選檔、進度、斷線續傳。current 是編輯時原本的錄音。 */
export function AudioCard({ form, current, file, onFile, onResume, error }: { form: string; current: number | null; file: File | null; onFile: (file: File) => void; onResume: () => void; error?: string }) {
  const state = upload.use(value => value);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const mine = state.form === form && state.status !== 'idle';
  const elsewhere = !mine && state.status === 'sending';
  const choose = async (picked?: File) => {
    if (input.current) input.current.value = '';
    if (!picked) return;
    const problem = await check(picked);
    if (problem) return toast.error(problem);
    if (elsewhere && !await confirm({ title: '停止另一個上傳？', body: `「${state.name}」還沒傳完。一次只能傳一個檔案，改傳這個的話，它要重新上傳。`, confirm: '改傳這個', danger: true })) return;
    onFile(picked);
  };
  const stop = async () => {
    if (state.status !== 'sending' || await confirm({ title: '取消上傳？', body: '已經傳好的部分會丟掉。', confirm: '取消上傳', cancel: '繼續傳', danger: true })) void cancel();
  };
  const drop = (event: DragEvent) => { event.preventDefault(); setOver(false); void choose(event.dataTransfer.files[0]); };
  const percent = state.size ? Math.min(100, Math.floor(state.sent / state.size * 100)) : 0;
  const status = { idle: '', ready: '填好標題和講師就會開始上傳', sending: `正在上傳 ${megabytes(state.sent)}／${megabytes(state.size)} MB`, waiting: '上次傳到一半，重新選同一個檔案就會接著傳', done: '上傳完成', error: state.error }[state.status];
  return (
    <Card title="錄音檔">
      <input ref={input} type="file" hidden accept={`audio/*,${AUDIO_EXTENSIONS.map(name => `.${name}`).join(',')}`} onChange={event => void choose(event.target.files?.[0])} />
      <div onDragOver={event => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop} className={cx('rounded-2xl transition', over && 'ring-4 ring-brand')}>
        {mine ? (
          <div className="grid grid-cols-1 gap-3 rounded-2xl bg-sunken p-4">
            <div className="flex items-center gap-3">
              {file ? <Preview file={file} /> : <FileAudio className="size-8 shrink-0 text-brand-ink" aria-hidden />}
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{state.name}</p><p className="text-sm text-muted">{[`${megabytes(state.size)} MB`, state.duration ? minutesLabel(state.duration) : ''].filter(Boolean).join('・')}</p></div>
              <IconButton label="拿掉這個檔案" icon={X} onClick={() => void stop()} />
            </div>
            {state.status !== 'waiting' && state.status !== 'ready' && (
              <div role="progressbar" aria-label="上傳進度" aria-valuenow={percent} className="h-3 overflow-hidden rounded-full bg-line"><span className={cx('block h-full rounded-full transition-[width] duration-300', state.status === 'done' ? 'bg-good' : 'bg-brand')} style={{ width: `${percent}%` }} /></div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <p role="status" className={cx('min-w-0 flex-1 font-medium tabular-nums', state.status === 'error' ? 'text-bad' : state.status === 'done' ? 'text-good' : 'text-muted')}>{status}</p>
              {state.status === 'sending' && <b className="text-xl tabular-nums text-brand-ink">{percent}%</b>}
              {state.status === 'error' && <Button size="sm" icon={RotateCcw} className="min-h-11!" onClick={onResume}>繼續上傳</Button>}
              {state.status === 'waiting' && <Button size="sm" icon={FileAudio} className="min-h-11!" onClick={() => input.current?.click()}>選檔案</Button>}
            </div>
          </div>
        ) : current !== null ? (
          <div className="flex items-center gap-3 rounded-2xl bg-sunken p-4"><FileAudio className="size-8 shrink-0 text-brand-ink" aria-hidden /><p className="min-w-0 flex-1 font-semibold">{current ? minutesLabel(current) : '已經有錄音檔'}</p><Button size="sm" variant="outline" className="min-h-11!" onClick={() => input.current?.click()}>換檔案</Button></div>
        ) : (
          <button type="button" onClick={() => input.current?.click()} className={cx('grid w-full justify-items-center gap-1 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition hover:border-brand', error ? 'border-bad' : 'border-line')}>
            <CloudUpload className="mb-1 size-10 text-brand-ink" aria-hidden />
            <span className="text-lg font-bold">選擇錄音檔</span>
            <span className="text-muted">自動帶入標題、講師和封面</span>
          </button>
        )}
      </div>
      {error && !mine && <p className="mt-2 text-sm text-bad">{error}</p>}
    </Card>
  );
}
