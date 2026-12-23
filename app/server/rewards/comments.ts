import type { Env } from '../core/env';
import type { Viewer } from '../core/viewer';

/** 聽完之後，把先前「先留言、還沒聽完」保留的心得獎勵補發。回傳這次發了多少單位。 */
export async function settleCommentRewards(_env: Env, _viewer: Viewer, _trackId?: string): Promise<number> { return 0; }
