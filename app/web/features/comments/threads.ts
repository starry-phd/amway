import type { Comment } from '../../../shared/discussion';

export type Sort = 'new' | 'top';
export type Thread = { root: Comment; replies: Comment[] };

/** 畫面只縮排一層：回覆的回覆也收在同一串裡，照時間先後排。 */
export function threads(comments: Comment[], sort: Sort): Thread[] {
  const byId = new Map(comments.map(comment => [comment.id, comment]));
  const rootOf = (comment: Comment) => {
    let top = comment;
    for (let parent = byId.get(top.replyToId || ''); parent && parent !== comment; parent = byId.get(top.replyToId || '')) top = parent;
    return top;
  };
  const groups = new Map<string, Thread>();
  for (const comment of [...comments].sort((a, b) => a.createdAt - b.createdAt)) {
    const root = rootOf(comment);
    if (!groups.has(root.id)) groups.set(root.id, { root, replies: [] });
    if (root !== comment) groups.get(root.id)!.replies.push(comment);
  }
  return [...groups.values()].sort((a, b) => (sort === 'top' ? b.root.likes - a.root.likes : 0) || b.root.createdAt - a.root.createdAt);
}
