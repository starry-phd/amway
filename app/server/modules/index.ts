import type { Module } from '../core/api';
import { session } from './session';
import { tracks } from './tracks';

/** 新功能在這裡登記；沒登記的 API 不存在。 */
export const modules: Module[] = [session, tracks];
