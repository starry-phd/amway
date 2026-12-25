import type { Track } from '../../shared/types';

/** 鎖定畫面、控制中心、耳機與車機上的播放控制。 */
type Actions = { play(): void; pause(): void; seek(position: number): void; skip(seconds: number): void };
const session = 'mediaSession' in navigator ? navigator.mediaSession : null;

export function connectLockScreen({ play, pause, seek, skip }: Actions) {
  const handle = (action: MediaSessionAction, run: MediaSessionActionHandler) => { try { session?.setActionHandler(action, run); } catch { /* 這個瀏覽器沒有這顆按鈕 */ } };
  handle('play', play);
  handle('pause', pause);
  handle('seekto', ({ seekTime }) => { if (seekTime !== undefined) seek(seekTime); });
  handle('seekbackward', ({ seekOffset }) => skip(-(seekOffset || 10)));
  handle('seekforward', ({ seekOffset }) => skip(seekOffset || 10));
}

export function showOnLockScreen(track: Track | null) {
  if (!session || typeof MediaMetadata === 'undefined') return;
  session.metadata = track && new MediaMetadata({
    title: track.title, artist: `${track.speakers.join('、')}${track.speakerRank ? ` ${track.speakerRank}` : ''}`, album: track.series || '繁星回聲',
    artwork: [track.cover ? { src: new URL(track.cover, location.origin).href } : { src: `${location.origin}/icon-512.png`, sizes: '512x512', type: 'image/png' }]
  });
  if (!track) session.playbackState = 'none';
}

export function syncLockScreen(audio: HTMLAudioElement) {
  if (!session) return;
  session.playbackState = audio.paused ? 'paused' : 'playing';
  const { duration, currentTime, playbackRate } = audio;
  if (!Number.isFinite(duration) || duration <= 0) return;
  try { session.setPositionState?.({ duration, playbackRate, position: Math.min(duration, Math.max(0, currentTime)) }); } catch { /* 數字還沒準備好，下一次再更新 */ }
}
