import { z } from 'zod';
import { isListed } from '../../shared/access';
import type { MemberScore, PeopleStats, RankingsPage } from '../../shared/members';
import { route, type Module } from '../core/api';
import { accessOf } from '../core/tracks';
import { METRICS, snapshot } from '../members/scores';

/** 訪客每一項只看得到前 20 名；登入會員看得到全部，才能找自己和夥伴的名次。 */
const GUEST_TOP = 20;
function topOnly(members: MemberScore[]) {
  const top = new Set(METRICS.flatMap(metric => members.filter(member => member[metric] > 0).sort((a, b) => b[metric] - a[metric]).slice(0, GUEST_TOP)));
  return members.filter(member => top.has(member));
}

export const rankings: Module = {
  name: 'rankings',
  routes: [
    route('GET', '/api/rankings', 'public', { query: z.object({ period: z.enum(['all', 'month', 'week']).default('all') }) }, async ({ env, viewer, query, background }): Promise<RankingsPage> => {
      const [{ data, at }, tracks] = await Promise.all([
        snapshot(env, background, query.period),
        env.DB.prepare('SELECT id,requiredRank,isPrivateVip,authorizedOnlyVisible,stickerUnlockCost,uploaderId FROM tracks').all()
      ]);
      const listed = new Set(tracks.results.filter((row: any) => isListed(accessOf(row), viewer)).map((row: any) => row.id));
      return { at, tracks: data.tracks.filter(({ id }) => listed.has(id)), members: viewer ? data.members : topOnly(data.members) };
    }),
    route('GET', '/api/rankings/people', 'member', {}, async ({ env, background }): Promise<PeopleStats> => (await snapshot(env, background, 'people')).data)
  ]
};
