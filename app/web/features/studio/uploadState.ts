import { createStore } from '../../core/store';

/** 上傳的進度。跟上傳程式分開放，因為每一頁最上面都要能顯示它。 */
export type UploadState = {
  /** 哪一張表單在用：new 或錄音代碼。 */
  form: string;
  status: 'idle' | 'reading' | 'ready' | 'sending' | 'waiting' | 'done' | 'error';
  name: string;
  size: number;
  sent: number;
  duration: number;
  error: string;
};
export const IDLE: UploadState = { form: '', status: 'idle', name: '', size: 0, sent: 0, duration: 0, error: '' };
export const upload = createStore<UploadState>(IDLE);
export const percentOf = ({ sent, size }: UploadState) => size ? Math.min(100, Math.floor(sent / size * 100)) : 0;
export const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 10_485_760 ? 1 : 0);
