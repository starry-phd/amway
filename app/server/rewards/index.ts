import { toBatteries } from '../../shared/battery';
import type { Env } from '../core/env';
import type { Viewer } from '../core/viewer';
import { settleCommentRewards } from './comments';
import { settleLuckyRewards } from './lucky';

/** 有人聽完一場錄音時呼叫；回傳這次總共拿到幾顆電池。重複呼叫不會重複發。 */
export async function settleRewards(env: Env, viewer: Viewer, trackId?: string): Promise<number> {
  const units = await Promise.all([settleCommentRewards(env, viewer, trackId), settleLuckyRewards(env, viewer, trackId)]);
  return toBatteries(units[0] + units[1]);
}
