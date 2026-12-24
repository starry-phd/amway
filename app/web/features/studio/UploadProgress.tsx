import { ChevronRight, CircleAlert, CircleCheck, CloudUpload } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import { to } from '../../core/links';
import { cx } from '../../ui';
import { megabytes, percentOf, upload, type UploadState } from './uploadState';

export function UploadBar({ state, className }: { state: UploadState; className?: string }) {
  const percent = percentOf(state);
  return <span role="progressbar" aria-label="上傳進度" aria-valuenow={percent} className={cx('block overflow-hidden rounded-full bg-line', className)}><span className={cx('block h-full rounded-full transition-[width] duration-300', state.status === 'done' ? 'bg-good' : state.status === 'error' ? 'bg-bad' : 'bg-brand')} style={{ width: `${percent}%` }} /></span>;
}

/** 一行文字加一條進度。上傳中、傳完要說的話，表單裡和別頁不一樣。 */
function Line({ state, sending, done, error }: { state: UploadState; sending: string; done: string; error: string }) {
  const Icon = state.status === 'done' ? CircleCheck : state.status === 'error' ? CircleAlert : CloudUpload;
  const text = { sending, done, error }[state.status as 'sending' | 'done' | 'error'];
  return (
    <span className="grid min-w-0 flex-1 grid-cols-1 gap-1.5">
      <span className={cx('flex items-center gap-2 font-semibold', state.status === 'done' ? 'text-good' : state.status === 'error' ? 'text-bad' : 'text-ink')}>
        <Icon className="size-5 shrink-0 max-[24rem]:hidden" aria-hidden /><span className="min-w-0 flex-1 truncate">{text}</span>
        {state.status === 'sending' && <><span className="hidden text-sm font-normal tabular-nums text-muted sm:inline">{megabytes(state.sent)}／{megabytes(state.size)} MB</span><b className="tabular-nums text-brand-ink">{percentOf(state)}%</b></>}
      </span>
      <UploadBar state={state} className="h-2" />
    </span>
  );
}

const showing = (state: UploadState) => state.status === 'sending' || state.status === 'done' || state.status === 'error';

/** 表單下方「上架」按鈕旁邊的進度：往下填資料時，上面那張錄音檔卡片已經捲出畫面了。 */
export function FormUpload({ form, saving, children }: { form: string; saving: boolean; children: string }) {
  const state = upload.use(value => value);
  if (state.form !== form || !showing(state)) return <span className="min-w-0 flex-1 truncate font-semibold">{children}</span>;
  return <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center text-left" aria-label="看錄音檔的上傳狀況" onClick={() => document.getElementById('form-audio')?.scrollIntoView({ behavior: 'smooth' })}><Line state={state} sending={saving ? '傳完自動儲存' : '上傳中'} done={saving ? '正在儲存' : '錄音傳好了'} error="上傳中斷" /></button>;
}

/** 上傳到一半去看別頁：進度停在畫面最上面，點一下回到表單。沒有在上傳就不會出現，也不佔位置。 */
export function UploadElsewhere() {
  const state = upload.use(value => value);
  const [path] = useLocation();
  if (!showing(state)) return null;
  const back = state.form === 'new' ? to.newTrack : to.editTrack(state.form);
  if (path === back || path === to.studio) return null; // 音檔管理頁自己有一張上傳卡片
  return (
    <div className="pointer-events-none sticky top-[calc(env(safe-area-inset-top)+.5rem)] z-20 px-3 pt-2 sm:px-6">
      <Link href={back} className="pointer-events-auto mx-auto flex max-w-md animate-rise items-center gap-2 rounded-2xl border border-line [background:linear-gradient(var(--surface),var(--surface)),var(--page)] px-4 py-2.5 shadow-float">
        <Line state={state} sending="錄音上傳中" done="錄音傳好了，回去儲存" error="上傳中斷，點這裡繼續" /><ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
      </Link>
    </div>
  );
}
