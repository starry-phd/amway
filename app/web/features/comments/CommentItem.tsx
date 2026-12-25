import { Ellipsis, Heart, ImageDown, Pencil, Reply, Sparkles, Trash2, type LucideIcon } from 'lucide-react';
import { Fragment, useState } from 'react';
import type { Comment } from '../../../shared/discussion';
import { relativeTime } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { useMe } from '../../core/query';
import { Avatar, Chip, cx, IconButton, Sheet, Tip } from '../../ui';
import { confirm } from '../../ui/feedback';
import { CardSheet } from '../share/card/CardSheet';
import { afterSheet } from '../shared/urlState';
import { RankBadge } from '../speakers/RankBadge';
import { CommentBox, Composer } from './Composer';
import { edit, like, remove } from './data';

const isLong = (text: string) => text.length > 240 || text.split('\n').length > 8;

/** 網址可以點，@名字 標出來。 */
function Rich({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s，。、！？；（）「」]+|[@＠][^\s@＠，。、！？：；,.!?:;]{1,20})/).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    return part.startsWith('http') ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-brand-ink underline underline-offset-4">{part}</a> : <b key={i} className="font-semibold text-brand-ink">{part}</b>;
  })}</>;
}

export function CommentItem({ track, comment, names, replyingTo, lit }: { track: Track; comment: Comment; names: string[]; /** 回覆的不是這一串的第一則時，寫出是回覆誰。 */ replyingTo?: string; lit?: boolean }) {
  const me = useMe();
  const [mode, setMode] = useState<'read' | 'reply' | 'edit' | 'card' | 'menu'>('read');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const { author, content } = comment;
  const read = () => setMode('read');
  const collapsed = isLong(content) && !open && !lit;

  async function askRemove() {
    const lost = me && comment.mine ? '這則心得拿過的電池會收回，之後重新留言也不會再給。\n' : '';
    if (await confirm({ title: comment.mine ? '刪除這則心得？' : `刪除${author.name}的心得？`, body: `${lost}刪除後無法復原，別人的回覆會留著。`, confirm: '刪除', danger: true })) void remove(track.id, comment);
  }
  const menu: [LucideIcon, string, () => void][] = [
    [ImageDown, '做成圖卡', () => setMode('card')],
    ...comment.mine ? [[Pencil, '修改', () => { setDraft(content); setMode('edit'); }] as [LucideIcon, string, () => void]] : [],
    ...comment.canDelete ? [[Trash2, '刪除', () => void askRemove()] as [LucideIcon, string, () => void]] : []
  ];
  return (
    <article id={comment.kind === 'ai' ? undefined /* 這個代碼屬於「問 AI」留言板裡的那一則 */ : `c-${comment.id}`} className={cx('scroll-mt-24 -mx-2 rounded-2xl p-2 transition-colors duration-700', lit && 'bg-tint')}>
      <div className="flex items-start gap-3">
        <Avatar person={author} size={44} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 leading-snug">
            <b className="break-words">{author.name}</b>
            {comment.kind === 'ai' ? <><Chip icon={Sparkles} className="min-h-6!">AI 回答</Chip><Tip about="AI 回答" className="ms-0!">由 AI 依演講內容回答，僅供參考，不是講師本人的回覆。</Tip></>
              : comment.kind === 'guest' ? <span className="text-sm text-muted">訪客</span>
              : author.rank && author.rank !== '無' && <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-ink"><RankBadge rank={author.rank} size={20} />{author.rank}</span>}
          </p>
          <p className="text-sm text-muted">{relativeTime(comment.createdAt)}{comment.editedAt && '・已修改'}{replyingTo && <>・回覆 {replyingTo}</>}</p>
        </div>
        <IconButton label={`更多：${author.name}的心得`} icon={Ellipsis} aria-haspopup="dialog" className="-mr-1 -mt-1" onClick={() => setMode('menu')} />
      </div>
      {mode === 'edit'
        ? <div className="mt-2"><CommentBox label="修改心得" value={draft} onChange={setDraft} names={names} submitLabel="儲存" autoFocus onCancel={read} submit={async () => { await edit(track.id, comment.id, draft.trim()); read(); }} /></div>
        : <>
          <p className={cx('mt-2 whitespace-pre-line break-words', collapsed && 'line-clamp-6')}><Rich text={content} /></p>
          {(collapsed || open) && <button type="button" aria-expanded={open} className="min-h-11 font-semibold text-brand-ink" onClick={() => setOpen(!open)}>{open ? '收起' : '看完整內容'}</button>}
          <div className="-ml-3 flex gap-1 text-sm font-semibold text-muted">
            <button type="button" disabled={comment.mine} aria-pressed={comment.liked} aria-label={`喜歡這則心得，目前 ${comment.likes}`} onClick={() => void like(track.id, comment)}
              className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 tabular-nums transition enabled:active:scale-90', comment.liked && 'text-brand-ink')}><Heart className="size-5" fill={comment.liked ? 'currentColor' : 'none'} aria-hidden />{comment.likes || (comment.mine ? 0 : '喜歡')}</button>
            {track.access === 'play' && <button type="button" onClick={() => setMode(mode === 'reply' ? 'read' : 'reply')} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3"><Reply className="size-5" aria-hidden />回覆</button>}
          </div>
        </>}
      {mode === 'reply' && <div className="mt-1"><Composer track={track} names={names} replyTo={{ id: comment.id, name: author.name }} onDone={read} /></div>}
      {mode === 'menu' && <Sheet open onClose={read} title={`${author.name}的心得`}>
        <ul className="-mx-2 -my-2 grid gap-1">
          {menu.map(([Icon, label, run]) => <li key={label}><button type="button" onClick={() => { read(); afterSheet(run); }} className={cx('flex min-h-14 w-full items-center gap-4 rounded-2xl px-3 text-left text-lg font-semibold hover:bg-tint', label === '刪除' && 'text-bad')}><Icon className="size-6 shrink-0" aria-hidden />{label}</button></li>)}
        </ul>
      </Sheet>}
      {mode === 'card' && <CardSheet track={track} quote={{ text: content, author, at: comment.createdAt }} onClose={read} />}
    </article>
  );
}
