export type Env = {
  DB: any;
  STARRY_ID_DB: any;
  R2_BUCKET: any;
  BACKUP_BUCKET?: any;
  KV?: any;
  AI?: any;
  ASSETS: { fetch(request: Request): Promise<Response> };
  TRANSCRIPT_WORKFLOW?: any;
  AUDIO_SEGMENTER?: any;
  OPENAI_API_KEY?: string;
  STARRY_ID_GOOGLE_CLIENT_ID?: string;
  /** LINE、Apple 登入的金鑰（Cloudflare 的 Secret）。沒放齊的，那種登入方式不會出現。 */
  LINE_CHANNEL_ID?: string;
  LINE_CHANNEL_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  STARRY_ID_ALLOWED_APPS?: string;
  STARRY_ID_SELF_ENROLL_APPS?: string;
};

export type Background = { waitUntil(promise: Promise<unknown>): void };

export const ID_HOST = 'id.starry.phd';
export const SITE = 'https://echo.starry.phd';
export const APP_ID = 'echostars';
/** 這些是公開識別碼，不是秘密。第一個給網頁登入按鈕用，其餘是還在流通的舊版登入。 */
export const GOOGLE_CLIENT_IDS = [
  '661055525630-ndcq5gtr16h7rqqprlqqkkvineea87lc.apps.googleusercontent.com',
  '661055525630-633btocuq7hs6pu7v5gkg3n2fouupubp.apps.googleusercontent.com',
  '400699489182-lb412nhvj4s6t1qr5ovkg40hc646dq79.apps.googleusercontent.com'
];
