import { z } from 'zod';
import { DELETE_WORD, isSpeakerRank, type BatchChange } from '../../shared/studio';
import { consent } from '../ai/models';
import { route, type Module } from '../core/api';
import { rateLimit } from '../core/guest';
import { logAdmin } from '../manage/log';
import { cancelUpload, completeUpload, emptyTrash, listCovers, ownUpload, saveCover, savePart, startUpload, uploadedParts } from '../studio/files';
import { batchChange, batchUpdate, createTrack, deleteTrack, editableTrack, newAudio, studioOptions, studioTracks, trackInput, updateTrack } from '../studio/tracks';

const CHANGE_NAMES: Record<keyof BatchChange, string> = { categories: '分類', requiredRank: '瀏覽權限', unlockCost: '解鎖電池', commentReward: '心得獎勵', guestVisible: '訪客首頁', isHidden: '隱藏', hiddenShare: '隱藏但可分享' };
const start = z.object({
  fileName: z.string().min(1).max(300), size: z.number().int().positive('這個檔案是空的'), head: z.base64().max(200),
  title: z.string().max(200), speakers: z.array(z.string().max(60)).max(5), speakerRank: z.string().refine(isSpeakerRank, '請選擇講師獎銜')
});
const ids = z.array(z.string().max(100)).min(1, '請先選擇錄音').max(500);

export const studio: Module = {
  name: 'studio',
  routes: [
    route('GET', '/api/studio/tracks', 'uploader', {}, async ({ env, viewer }) => ({ tracks: await studioTracks(env, viewer) })),
    route('GET', '/api/studio/options', 'uploader', {}, ({ env, viewer }) => studioOptions(env, viewer)),
    route('GET', '/api/studio/tracks/:id', 'uploader', {}, context => editableTrack(context, context.params.id)),
    route('POST', '/api/studio/tracks', 'uploader', { body: consent.extend({ usd: z.number().default(0), operationId: z.uuid(), input: trackInput, audio: newAudio }) }, ({ env, viewer, body }) =>
      createTrack(env, viewer, body.operationId, body.input, body.audio, body)),
    route('PUT', '/api/studio/tracks/:id', 'uploader', { body: consent.extend({ usd: z.number().default(0), input: trackInput, audio: newAudio.optional() }) }, ({ env, viewer, params, body }) =>
      updateTrack(env, viewer, params.id, body.input, body.audio, body)),
    route('PUT', '/api/studio/tracks', 'uploader', { body: z.object({ ids, change: batchChange }) }, async ({ env, viewer, body }) => {
      const names = await batchUpdate(env, viewer, body.ids, body.change);
      await logAdmin(env, viewer, '批次修改錄音', `${names.length} 場：${names.join('、')}`, Object.entries(body.change).map(([key, value]) => `${CHANGE_NAMES[key as keyof BatchChange]}：${[value].flat().map(item => item === true ? '是' : item === false ? '否' : item).join('、')}`).join('，'));
      return { changed: names.length };
    }),
    route('DELETE', '/api/studio/tracks/:id', 'uploader', { body: z.object({ confirm: z.literal(DELETE_WORD, `請輸入「${DELETE_WORD}」確認`) }) }, async ({ env, viewer, params }) => {
      await logAdmin(env, viewer, '刪除錄音', await deleteTrack(env, viewer, params.id));
    }),

    route('GET', '/api/covers', 'uploader', {}, async ({ env }) => ({ covers: await listCovers(env) })),
    route('POST', '/api/covers', 'uploader', {}, async ({ env, viewer, request }) => {
      await rateLimit(env, `cover:${viewer.id}`, 30, 3600, '上傳太多張圖片了，請稍後再試');
      return saveCover(env, await request.formData());
    }),

    route('POST', '/api/uploads', 'uploader', { body: start }, async ({ env, viewer, body }) => {
      await rateLimit(env, `upload:${viewer.id}`, 40, 3600, '上傳太多次了，請稍後再試');
      return startUpload(env, viewer, body);
    }),
    // 重新整理或換網路之後，問伺服器哪些段落已經收到，只補其他的
    route('GET', '/api/uploads/:id', 'uploader', {}, async ({ env, viewer, params: { id } }) => {
      const upload = await ownUpload(env, viewer, id);
      return { done: Boolean(upload.doneAt), parts: (await uploadedParts(env, id)).map(({ part }) => part) };
    }),
    route('PUT', '/api/uploads/:id/:part', 'uploader', {}, async ({ env, viewer, params, request }) => { await savePart(env, viewer, params.id, Number(params.part), request); }),
    route('POST', '/api/uploads/:id/complete', 'uploader', {}, async ({ env, viewer, params }) => { await completeUpload(env, viewer, params.id); }),
    route('DELETE', '/api/uploads/:id', 'uploader', {}, async ({ env, viewer, params }) => { await cancelUpload(env, await ownUpload(env, viewer, params.id)); })
  ],
  jobs: [{ name: 'studio-files', everyMinutes: 60, run: env => emptyTrash(env) }]
};
