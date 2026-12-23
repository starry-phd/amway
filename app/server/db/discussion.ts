import type { Migration } from './migrate';

export const discussion: Migration[] = [
  { id: '030-notices', sql: [
    // D1 照讀到的列數收費：刪除留言要找指向它的通知和回覆，統計與刪除錄音要找分享紀錄，都不能掃完整張表
    'CREATE INDEX IF NOT EXISTS member_notifications_link ON member_notifications(link)',
    'CREATE INDEX IF NOT EXISTS comments_reply ON comments(replyToId,createdAt)',
    'CREATE INDEX IF NOT EXISTS share_events_track ON share_events(trackId)',
    // 舊版的回覆通知是打開頁面時臨時算的，沒有存下來；補成已讀的紀錄，換版後才找得到以前誰回覆過我。
    `INSERT OR IGNORE INTO member_notifications(id,userId,type,title,message,createdAt,readAt,sourceId,link)
      SELECT 'n-'||c.id,p.authorId,'comment_reply',c.authorName||' 回覆了你的心得',SUBSTR(c.content,1,80),c.createdAt,c.createdAt,'reply:'||c.id,'/track/'||c.trackId||'#c-'||c.id
      FROM comments c JOIN comments p ON p.id=c.replyToId WHERE COALESCE(p.authorId,'')<>'' AND c.authorId IS NOT p.authorId AND c.createdAt>0`,
    `UPDATE member_notifications SET title=REPLACE(title,'貼紙','電池'),message=REPLACE(REPLACE(message,'張貼紙','顆電池'),'貼紙','電池') WHERE title LIKE '%貼紙%' OR message LIKE '%貼紙%'`,
    `UPDATE member_notifications SET link='/battery' WHERE type='sticker_grant' AND link IS NULL`
  ] }
];
