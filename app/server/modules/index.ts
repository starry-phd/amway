import type { Module } from '../core/api';
import { session } from './session';
import { hglobal } from './hglobal';
import { tracks } from './tracks';
import { access } from './access';
import { catalog } from './catalog';
import { discussion } from './discussion';
import { share } from './share';
import { listening } from './listening';
import { transcripts } from './transcripts';
import { ai } from './ai';
import { members } from './members';
import { team } from './team';
import { battery } from './battery';
import { rankings } from './rankings';
import { studio } from './studio';
import { manage } from './manage';
import { changelog } from './changelog';

/** 新功能在這裡登記；沒登記的 API 不存在。 */
export const modules: Module[] = [session, hglobal, tracks, access, catalog, discussion, share, listening, transcripts, ai, members, team, battery, rankings, studio, manage, changelog];
