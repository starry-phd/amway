import { z } from 'zod';
import type { PlayTicket } from '../../shared/types';
import { route, type Module } from '../core/api';
import { rateLimit } from '../core/guest';
import { audioTicket, saveTicket } from '../core/media';
import { listTracks, openPlayable, trackDetail } from '../core/tracks';

export const tracks: Module = {
  name: 'tracks',
  routes: [
    route('GET', '/api/tracks', 'public', {}, async context => ({ tracks: await listTracks(context.env, context.viewer, await context.reader()) })),
    route('GET', '/api/tracks/:id', 'public', {}, context => trackDetail(context, context.params.id)),
    /** 開始播放：檢查權限，通過才給有期限的播放網址。同一個人半小時內重按只算一次播放。 */
    route('POST', '/api/tracks/:id/play', 'public', { body: z.object({}) }, async (context): Promise<PlayTicket> => {
      const { env, params } = context;
      const { row } = await openPlayable(context, params.id);
      const listener = await context.actor();
      const now = Date.now();
      const fresh = await env.DB.prepare(`INSERT INTO rate_limits(key,resetAt,used) VALUES(?1,?2,1) ON CONFLICT(key) DO UPDATE SET resetAt=excluded.resetAt,used=used+1
        WHERE resetAt<=?3 RETURNING 1 AS ok`).bind(`play:${params.id}:${listener}`, now + 1800_000, now).first();
      if (fresh) await env.DB.prepare('UPDATE tracks SET playCount=COALESCE(playCount,0)+1 WHERE id=?').bind(params.id).run();
      return audioTicket(env, row);
    }),
    /** 離線存檔：會員才能存，每天有上限，防止整批抓走。 */
    route('POST', '/api/tracks/:id/save', 'member', { body: z.object({}) }, async (context): Promise<PlayTicket> => {
      const { row } = await openPlayable(context, context.params.id);
      await rateLimit(context.env, `save:${context.viewer!.id}`, 30, 86400, '今天已經存了 30 場，明天再繼續存');
      return saveTicket(context.env, row);
    })
  ]
};
