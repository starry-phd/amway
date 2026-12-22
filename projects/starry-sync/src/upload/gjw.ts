import * as tus from 'tus-js-client';

export { uploadGjwPoster } from './gjwPoster';

export function uploadGjwVideo(options: {
  file: File;
  contentId: string;
  channelId: string;
  language: string;
  getUploadToken: () => Promise<string>;
  onProgress: (pct: number) => void;
}) {
  return new Promise<string>((resolve, reject) => {
    const upload = new tus.Upload(options.file, {
      endpoint: 'https://vodapi.cloudokyo.cloud/api/v1/tus/upload',
      chunkSize: 10 * 1024 * 1024,
      retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
      removeFingerprintOnSuccess: true,
      metadata: {
        content_id: options.contentId,
        content_type: 'Video',
        channel_id: options.channelId,
        filetype: options.file.type || 'video/mp4',
        filename: options.file.name.replace(/[^\x20-\x7E]/g, '_'),
        language: options.language,
        profile_name: 'fullbitrate',
        analyze_flag: 'true',
        auto_caption_flag: 'true',
        caption_priority: 'low',
        preview_start: '00:00:00',
        preview_end: '00:00:20',
        priority: 'low',
      },
      onBeforeRequest: async req => {
        req.setHeader('Authorization', `Bearer ${await options.getUploadToken()}`);
      },
      onProgress: (done, total) => options.onProgress((done / total) * 100),
      onError: reject,
      onSuccess: () => {
        if (!upload.url) return reject(new Error('Gan Jing World 沒有回傳上傳網址'));
        resolve(upload.url);
      },
    });
    upload.findPreviousUploads().then(previous => {
      if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    }).catch(() => upload.start());
  });
}
