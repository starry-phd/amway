import { Heart, ImageDown, Pencil, Reply, Sparkles, Trash2, type LucideIcon } from 'lucide-react';
import { Fragment, useState } from 'react';
import type { Comment } from '../../../shared/discussion';
import { relativeTime } from '../../../shared/time';
import type { Track } from '../../../shared/types';
import { useMe } from '../../core/query';
import { Avatar, Chip, ConfirmHere, cx, Tip } from '../../ui';
import { CardSheet } from '../share/card/CardSheet';
import { RankBadge } from '../speakers/RankBadge';
import { CommentBox, Reply as ReplyBox } from './Composer';
import { edit, like, remove } from './data';

const isLong = (text: string) => text.length > 240 || text.split('\n').length > 8;

/** 網址可以點，@名字 標出來。 */
function Rich({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s，。、！？；（）「」]+|[@＠][^\s@＠，。、！？：；,.!?:;]{1,20})/).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    return part.startsWith('http') ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-brand-ink underline underline-offset-4">{part}</a> : <b key={i} className="font-semibold text-brand-ink">{part}</b>;
  })}</>;
}

const Act = ({ icon: Icon, children, onClick, className }: { icon: LucideIcon; children: string; onClick: () => void; className?: string }) => (
  <button type="button" onClick={onClick} className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 transition active:scale-95', className)}><Icon className="size-5" aria-hidden />{children}</button>
);

/** 一則心得。能做的事全部直接排在下面，修改和刪除只有自己的（或管得到的人）才有；刪除在原地確認，不跳視窗。 */
export function CommentItem({ track, comment, names, replyingTo, lit }: { track: Track; comment: Comment; names: string[]; /** 回覆的不是這一串的第一則時，寫出是回覆誰。 */ replyingTo?: string; lit?: boolean }) {
  const me = useMe();
  const [mode, setMode] = useState<'read' | 'reply' | 'edit' | 'card' | 'remove'>('read');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const { author, content } = comment;
  const read = () => setMode('read');
  const collapsed = isLong(content) && !open && !lit;

  async function erase() {
    setBusy(true);
    if (!await remove(track.id, comment)) { setBusy(false); read(); }
  }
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
      </div>
      {mode === 'edit'
        ? <div className="mt-2"><CommentBox label="修改心得" value={draft} onChange={setDraft} names={names} submitLabel="儲存" onCancel={read} submit={async () => { await edit(track.id, comment.id, draft.trim()); read(); }} /></div>
        : <>
          <p className={cx('mt-2 whitespace-pre-line break-words', collapsed && 'line-clamp-6')}><Rich text={content} /></p>
          {(collapsed || open) && <button type="button" aria-expanded={open} className="min-h-11 font-semibold text-brand-ink" onClick={() => setOpen(!open)}>{open ? '收起' : '看完整內容'}</button>}
          <div className="-ml-3 flex flex-wrap text-sm font-semibold text-muted">
            <span className="flex gap-1"><button type="button" disabled={comment.mine} aria-pressed={comment.liked} aria-label={`喜歡這則心得，目前 ${comment.likes}`} onClick={() => void like(track.id, comment)}
              className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 tabular-nums transition enabled:active:scale-90', comment.liked && 'text-brand-ink')}><Heart className="size-5" fill={comment.liked ? 'currentColor' : 'none'} aria-hidden />{comment.likes || (comment.mine ? 0 : '喜歡')}</button>
            {track.access === 'play' && <Act icon={Reply} onClick={() => setMode(mode === 'reply' ? 'read' : 'reply')}>回覆</Act>}
            <Act icon={ImageDown} onClick={() => setMode('card')}>圖卡</Act></span>
            {(comment.mine || comment.canDelete) && <span className="flex gap-1">
              {comment.mine && <Act icon={Pencil} onClick={() => { setDraft(content); setMode('edit'); }}>修改</Act>}
              {comment.canDelete && <Act icon={Trash2} className="text-bad" onClick={() => setMode('remove')}>刪除</Act>}
            </span>}
          </div>
        </>}
      {mode === 'reply' && <div className="mt-1"><ReplyBox track={track} names={names} to={{ id: comment.id, name: author.name }} onDone={read} /></div>}
      {mode === 'remove' && <ConfirmHere danger yes="刪除" busy={busy} onYes={() => void erase()} onNo={read} className="mt-1">{!comment.mine ? `刪除${author.name}的心得？` : me ? '刪除這則心得？拿過的電池會收回' : '刪除這則心得？'}</ConfirmHere>}
      {mode === 'card' && <CardSheet track={track} quote={{ text: content, author, at: comment.createdAt }} onClose={read} />}
    </article>
  );
}
