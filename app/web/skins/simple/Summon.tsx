import { lazySummon } from '../kit/show';

export const { Summon, prepareSummon } = lazySummon(() => import('./summon/Show'));
