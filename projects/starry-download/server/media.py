"""解析與下載：把各平台的差異收在這裡，對外只有 probe / playlist / fetch / trim。"""
from __future__ import annotations

import copy
import logging
import re
import subprocess
import time
import zipfile
from datetime import datetime
from pathlib import Path
from threading import Lock
from typing import Callable

from yt_dlp import YoutubeDL
from yt_dlp.utils import DownloadCancelled, DownloadError, YoutubeDLError

from . import covers, drive_copy, facebook_gallery, wechat, wechat_capture, youtube_draft
from .jobs import Job, JobCancelled, JobError, JobStore
from .platforms import ORIGINAL_ONLY, platform_for, youtube_playlist_id
from .titles import TAIPEI, clean_caption, clean_title, download_filename

log = logging.getLogger('catcher.media')

IMAGE_SUFFIXES = {'.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif'}
PARTIAL_SUFFIXES = {'.part', '.ytdl'}
TOO_LARGE = '檔案超過單次 512 MB 的上限，請改用較短的影片'
UNREADABLE = '無法讀取內容。內容可能設為私人、需要登入、受地區限制或網址無效'
FACEBOOK_UNREADABLE = '無法讀取 Facebook 公開照片／相簿。內容可能需要登入、已刪除，或 Facebook 暫時限制匿名讀取'
ATTEMPTS = 4
# 解析完馬上下載時沿用同一份結果：比較快，也少被平台擋一次。
_RESOLVED_SECONDS = 300
_resolved: dict[str, tuple[float, dict]] = {}


class _Gate:
    """YouTube 一次只查一支，並保持間隔。連續被擋時整台主機先休息，不再一直敲門。"""
    SPACING = 3

    def __init__(self):
        self.lock = Lock()
        self.reset()

    def reset(self) -> None:
        self.blocks = 0
        self.last = 0.0
        self.rest_until = 0.0

    def __enter__(self):
        self.lock.acquire()
        left = self.rest_until - time.time()
        if left > 0:
            self.lock.release()
            raise JobError('YouTube 暫時擋住了我們的連線，請過幾分鐘再試一次', 'BLOCKED', 'resting', round(left) + 1)
        time.sleep(max(0, min(self.SPACING, self.last + self.SPACING - time.time())))
        return self

    def __exit__(self, _type, error, _traceback):
        self.last = time.time()
        if error is None:
            self.blocks = 0
        elif isinstance(error, YoutubeDLError) and explain('YouTube', str(error)).code == 'BLOCKED':
            self.blocks += 1
            if self.blocks >= 3:
                self.rest_until = self.last + min(600, 60 * 2 ** (self.blocks - 3))
        self.lock.release()


youtube_gate = _Gate()


class _TooLarge(DownloadError):
    pass


# ---------- 解析 ----------

def _remember(url: str, info: dict) -> None:
    """記住單支影片的解析結果；多張內容（輪播）下載時需要重新展開，不記。"""
    now = time.time()
    for key in [key for key, (at, _) in _resolved.items() if now - at >= _RESOLVED_SECONDS]:
        _resolved.pop(key, None)
    if not info.get('entries'):
        _resolved[url] = (now, info)


def _recall(url: str) -> dict | None:
    at, info = _resolved.get(url, (0, None))
    # yt-dlp 處理時會改動內容，因此每次都給一份新的。
    return copy.deepcopy(info) if info and time.time() - at < _RESOLVED_SECONDS else None


def explain(platform: str, detail: str) -> JobError:
    """把 yt-dlp 的錯誤轉成使用者看得懂的原因。原始內容只寫進日誌。"""
    for code, pattern, message in (
        ('NO_FORMAT', r'requested format|no video formats', '這個內容沒有可以下載的影音檔'),
        ('BLOCKED', r"not a bot|HTTP Error (403|412|429)|Too Many Requests|RemoteDisconnected|Connection aborted|timed out",
         f'{platform} 暫時擋住了我們的連線，請過幾分鐘再試一次'),
        ('LOGIN', r'\bprivate\b|\blog ?in\b|\bsign in\b|\bcookies\b|members[- ]only|age[- ]restricted|confirm your age', '這個內容需要登入才能觀看，無法下載'),
        ('REGION', r'\bcountry\b|\bregion\b|\bgeo\b', '這個內容有地區限制，無法下載'),
        ('MISSING', r'HTTP Error 404|not found|unavailable|not available|removed|deleted|does not exist|no longer', '找不到這個內容，可能已刪除或網址不完整'),
    ):
        if re.search(pattern, detail, re.IGNORECASE):
            return JobError(message, code, _reason(detail) if code == 'BLOCKED' else '')
    return JobError(UNREADABLE, 'UNREADABLE')


def _reason(detail: str) -> str:
    status = re.search(r'HTTP Error (\d{3})', detail)
    if re.search('not a bot', detail, re.IGNORECASE):
        return 'bot_check'
    return f'http_{status.group(1)}' if status else 'network'


def _wechat_info(url: str) -> dict:
    if drive_copy.parse(url):
        return drive_copy.resolve(url)
    return wechat.resolve(url) if wechat.share_id(url) else wechat_capture.resolve(url)


def _youtube_info(options: dict, url: str) -> dict:
    with youtube_gate:
        return _extract(options, url, 'YouTube', download=False, attempts=2)


def _extract(options: dict, url: str, platform: str, *, download: bool, before_retry: Callable[[], None] = lambda: None, attempts: int = ATTEMPTS) -> dict:
    """平台有時會隨機拒絕雲端主機，因此被擋時會再試幾次。"""
    for attempt in range(1, attempts + 1):
        try:
            with YoutubeDL(options) as ydl:
                info = ydl.extract_info(url, download=download) or {}
                return info if download else YoutubeDL.sanitize_info(info, remove_private_keys=True)
        except (DownloadCancelled, _TooLarge):
            raise
        except YoutubeDLError as exc:
            detail = str(exc)
            log.warning('%s failed: platform=%s attempt=%s detail=%s', 'download' if download else 'probe', platform, attempt, detail)
            # Facebook 的媒體網址很快失效，下載失敗時一律用全新的解析結果再試一次。
            stale = platform == 'Facebook' and download and attempt == 1
            blocked = explain(platform, detail).code == 'BLOCKED'
            if 'CLOUD_SIZE_LIMIT' in detail or attempt == attempts or not (stale or blocked):
                raise
            before_retry()
            time.sleep(0.6 * attempt)
    raise AssertionError('unreachable')


def _entries(info: dict) -> list[dict]:
    return [entry for entry in (info.get('entries') or []) if isinstance(entry, dict)] or [info]


def _has_video(entry: dict) -> bool:
    return any(isinstance(fmt, dict) and fmt.get('url') and fmt.get('vcodec') != 'none' for fmt in entry.get('formats') or [])


def _https(url: str) -> str:
    """網站只載入加密圖片；少數平台仍回傳 http 網址，但同一張圖都有 https 版本。"""
    return url.replace('http://', 'https://', 1) if url.startswith('http://') else url


def _qualities(entries: list[dict]) -> list[dict]:
    """影片真正提供的畫質，由高到低。直式影片以短邊稱呼（1080×1920 是 1080p），下載時仍以高度篩選。"""
    options: dict[int, int] = {}
    for entry in entries:
        for fmt in entry.get('formats') or []:
            height = int(fmt.get('height') or 0)
            if fmt.get('vcodec') != 'none' and 100 < height <= 4320:
                label = min(height, int(fmt.get('width') or height))
                options[label] = max(options.get(label, 0), height)
    return [{'value': str(options[label]), 'label': f'{label}p'} for label in sorted(options, reverse=True)]


def _thumbnail(entry: dict) -> str | None:
    if str(entry.get('thumbnail') or '').startswith(('http://', 'https://')):
        return _https(entry['thumbnail'])
    options = [item for item in entry.get('thumbnails') or [] if isinstance(item, dict) and isinstance(item.get('url'), str)]
    best = max(options, key=lambda item: int(item.get('width') or 0) * int(item.get('height') or 0), default=None)
    return best and _https(best['url'])


def _published(info: dict) -> str | None:
    """原發布時間（台灣時間）。只知道日期的平台回傳 YYYY-MM-DD。"""
    try:
        moment = datetime.fromtimestamp(int(info.get('timestamp') or 0), TAIPEI)
    except (TypeError, ValueError, OverflowError, OSError):
        moment = None
    if moment and 2005 <= moment.year <= datetime.now(TAIPEI).year + 1:
        return moment.isoformat()
    day = str(info.get('upload_date') or '')
    return f'{day[:4]}-{day[4:6]}-{day[6:]}' if re.fullmatch(r'20\d{6}', day) else None


def _cover_urls(info: dict) -> list[str]:
    """封面候選，最可能是大圖的在前面。"""
    if info.get('_covers'):
        return info['_covers']
    entry = info if info.get('thumbnail') or info.get('thumbnails') else _entries(info)[0]
    # yt-dlp 由差到好排列縮圖。
    ranked = [item.get('url') for item in reversed(entry.get('thumbnails') or []) if isinstance(item, dict)]
    urls = [_https(url) for url in [entry.get('thumbnail'), *ranked] if isinstance(url, str) and url.startswith(('http://', 'https://'))]
    return list(dict.fromkeys(urls))[:6]


def _subtitles(info: dict) -> list[dict]:
    tracks: dict[str, dict] = {}
    for automatic, source in ((False, info.get('subtitles')), (True, info.get('automatic_captions'))):
        for code, formats in (source or {}).items():
            if code in tracks or code in {'live_chat', 'live_chat_replay'}:
                continue
            label = next((item.get('name') for item in formats or [] if item.get('name')), code)
            tracks[code] = {'code': code, 'label': label, 'automatic': automatic}
    return sorted(tracks.values(), key=lambda track: (track['automatic'], track['label'].casefold()))


def _facebook_photos(url: str) -> dict:
    gallery = facebook_gallery.probe(url)
    return {
        'title': clean_title(gallery['title'], 'Facebook'), 'caption': '', 'channel': 'Facebook', 'platform': 'Facebook',
        'thumbnail': gallery['thumbnail'], 'media': 'image', 'image_count': gallery['image_count'],
        'more_images': bool(gallery.get('image_count_truncated')),
        'duration': None, 'published_at': None, 'fields': [], 'qualities': [], 'subtitles': [], 'has_playlist': False,
    }


def _source_link(url: str, platform: str) -> str:
    """寫進影片說明的原始連結。電腦擷取的網址會過期又帶有授權，不能寫進去。"""
    if platform != 'WeChat':
        return url
    return url.split('?')[0] if wechat.share_id(url) else ''


def probe(url: str) -> dict:
    result = _probe(url)
    return {**result, 'youtube': None if result['media'] == 'image' else youtube_draft.draft(result, _source_link(url, result['platform']))}


def direct(url: str) -> dict:
    """微信影片的下載資料，讓 Worker 直接向微信讀，不必經過容器。"""
    if platform_for(url) != 'WeChat' or drive_copy.parse(url) or wechat.share_id(url):
        raise JobError('這個網址不能直接讀取')
    try:
        return wechat_capture.opening(_recall(url) or wechat_capture.resolve(url))
    except wechat.WeChatError as exc:
        raise JobError(str(exc)) from None
    except (OSError, ValueError) as exc:
        raise JobError(f'暫時讀不到這支影片（{type(exc).__name__}）') from None


def _probe(url: str) -> dict:
    platform = platform_for(url)
    if not platform:
        raise JobError('請貼上支援平台的公開影音或照片網址')

    if platform == 'Facebook' and facebook_gallery.looks_like_photo_or_album_url(url):
        try:
            return _facebook_photos(url)
        except facebook_gallery.FacebookGalleryError as exc:
            log.warning('facebook photo probe failed: %s', exc)
            raise JobError(FACEBOOK_UNREADABLE) from None

    maybe_photos = platform == 'Facebook' and facebook_gallery.may_contain_photos_url(url)
    try:
        if platform == 'WeChat':
            info = _wechat_info(url)
        else:
            options = {'quiet': True, 'no_warnings': True, 'noplaylist': True}
            if platform == 'Instagram':
                options.update(noplaylist=False, ignore_no_formats_error=True)
            info = _youtube_info(options, url) if platform == 'YouTube' else _extract(options, url, platform, download=False)
        _remember(url, info)
    except wechat.WeChatError as exc:
        raise JobError(str(exc)) from None
    except YoutubeDLError as exc:
        info, reason = None, explain(platform, str(exc))

    if maybe_photos and (info is None or not any(map(_has_video, _entries(info)))):
        try:
            return _facebook_photos(url)
        except facebook_gallery.FacebookGalleryError as exc:
            log.warning('facebook photo fallback failed: %s', exc)
    if info is None:
        raise reason

    entries = _entries(info)
    photos = []
    if platform == 'Instagram' and not any(map(_has_video, entries)):
        photos = [entry for entry in entries if _thumbnail(entry)]
    return {
        'title': clean_title(info.get('title'), platform) or ('Instagram 照片' if photos else '未命名影片'),
        'caption': clean_caption(info.get('title') if platform == 'WeChat' else info.get('description') or info.get('title')),
        'named': clean_title(info.get('_name')),
        'channel': info.get('channel') or info.get('uploader') or platform,
        'platform': platform,
        'thumbnail': _thumbnail(info) or _thumbnail(entries[0]),
        'media': 'image' if photos else 'video',
        'image_count': len(photos),
        'more_images': False,
        'published_at': _published(info) or _published(entries[0]),
        'fields': info.get('_fields') or [],
        'resolution': info.get('_resolution'),
        'duration': None if photos else info.get('duration'),
        'qualities': [] if photos or platform in ORIGINAL_ONLY else _qualities(entries),
        'subtitles': [] if photos else _subtitles(info),
        'has_playlist': bool(youtube_playlist_id(url)),
    }


def playlist(url: str) -> dict:
    playlist_id = youtube_playlist_id(url)
    if not playlist_id:
        raise JobError('這個網址沒有播放清單')
    options = {'quiet': True, 'no_warnings': True, 'extract_flat': True, 'skip_download': True, 'ignoreerrors': True}
    try:
        with YoutubeDL(options) as ydl:
            info = ydl.extract_info(f'https://www.youtube.com/playlist?list={playlist_id}', download=False) or {}
    except YoutubeDLError as exc:
        log.warning('playlist failed: %s', exc)
        raise JobError('無法讀取這份播放清單') from None
    entries = []
    for entry in info.get('entries') or []:
        if not entry or not entry.get('id'):
            continue
        entry_url = entry.get('webpage_url') or f"https://www.youtube.com/watch?v={entry['id']}"
        if platform_for(entry_url) == 'YouTube':
            entries.append({'url': entry_url, 'title': clean_title(entry.get('title')) or '未命名影片'})
    if not entries:
        raise JobError('這份播放清單沒有可下載的影片')
    return {'title': clean_title(info.get('title')) or 'YouTube 播放清單', 'entries': entries}


# ---------- 下載 ----------

def _format_options(kind: str, platform: str, quality: str, subtitle: str) -> dict:
    if kind == 'image':
        return {'skip_download': True, 'writethumbnail': True, 'ignore_no_formats_error': True, 'noplaylist': False}
    if kind == 'subtitle':
        return {
            'skip_download': True, 'writesubtitles': True, 'writeautomaticsub': True,
            'subtitleslangs': [subtitle], 'subtitlesformat': 'srt/best',
            'postprocessors': [{'key': 'FFmpegSubtitlesConvertor', 'format': 'srt'}],
        }
    if kind == 'audio' and platform != 'WeChat':
        return {'format': 'bestaudio/best', 'postprocessors': [
            {'key': 'FFmpegExtractAudio', 'preferredcodec': 'mp3', 'preferredquality': '192'},
        ]}
    if kind == 'preview' and platform != 'WeChat':
        return {'merge_output_format': 'mp4', 'format': (
            'bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/best[height<=360][ext=mp4]/'
            'bestvideo[height<=360]+bestaudio/best[height<=360]/worst/worstvideo+bestaudio'
        )}
    if platform in ORIGINAL_ONLY:
        return {'format': 'best'}
    limit = f'[height<={int(quality)}]' if quality.isdigit() else ''
    return {'format': f'bestvideo{limit}+bestaudio/best{limit}/bestvideo+bestaudio/best', 'merge_output_format': 'mp4'}


class Fetcher:
    def __init__(self, store: JobStore, max_bytes: int):
        self.store = store
        self.max_bytes = max_bytes

    def fetch(self, job: Job, url: str, kind: str, quality: str = 'best', subtitle: str = '', *, ceiling: float = 96) -> tuple[Path, str]:
        """下載一個檔案，回傳 (路徑, 檔名)。ceiling 是這個階段最多佔用的進度百分比。"""
        platform = platform_for(url)
        job.update(status='downloading', message=f"正在連線到{'微信' if platform == 'WeChat' else ' ' + platform}")
        try:
            if platform == 'Facebook' and kind == 'image':
                info = self._facebook_album(job, url)
            else:
                info = self._ytdlp(job, url, platform, kind, quality, subtitle, ceiling)
        except (DownloadCancelled, facebook_gallery.FacebookGalleryCancelled):
            raise JobCancelled from None
        except wechat.WeChatError as exc:
            raise JobError(str(exc)) from None
        except facebook_gallery.FacebookGalleryError as exc:
            log.warning('facebook album failed: %s', exc)
            raise JobError(TOO_LARGE if 'CLOUD_SIZE_LIMIT' in str(exc) else FACEBOOK_UNREADABLE) from None
        except YoutubeDLError as exc:
            self.store.check(job)
            if isinstance(exc, _TooLarge) or 'CLOUD_SIZE_LIMIT' in str(exc):
                raise JobError(TOO_LARGE) from None
            raise explain(platform, str(exc)) from None

        self.store.check(job)
        job.update(status='processing', progress=ceiling, message='正在整理檔案', speed=None, eta=None)
        if platform == 'WeChat':
            self._finish_wechat(job, info, kind)
        path = self._pack_images(job, platform) if kind == 'image' else self._pick(job, kind)
        return path, download_filename(platform, info.get('title'), kind, path.suffix)

    def _ytdlp(self, job, url, platform, kind, quality, subtitle, ceiling) -> dict:
        options = {
            'quiet': True, 'noprogress': True, 'no_warnings': True, 'noplaylist': True, 'continuedl': True, 'restrictfilenames': True,
            'outtmpl': str(job.dir / 'source_%(id).60s.%(ext)s'),
            'retries': 15, 'fragment_retries': 15, 'extractor_retries': 5, 'file_access_retries': 5, 'socket_timeout': 30,
            'http_chunk_size': 4 * 1024 * 1024, 'max_filesize': self.max_bytes or None,
            'retry_sleep_functions': {
                'http': lambda attempt: min(2 ** attempt, 20),
                'fragment': lambda attempt: min(2 ** attempt, 20),
                'extractor': lambda attempt: min(2 ** attempt, 10),
            },
            'progress_hooks': [self._progress(job, ceiling)],
            'postprocessor_hooks': [self._postprocess(job, ceiling)],
            **_format_options(kind, platform, quality, subtitle),
        }
        if platform == 'YouTube':
            options.update(concurrent_fragment_downloads=4, http_chunk_size=8 * 1024 * 1024, throttled_rate=512 * 1024)

        def restart() -> None:
            self.store.check(job)
            job.update(progress=0, downloaded=0, total=0, speed=None, eta=None, message='連線不穩，正在換一條連線重試')

        info = _recall(url) if kind != 'image' else None
        if info is None and platform == 'WeChat':
            info = _wechat_info(url)
        elif info is None and platform == 'YouTube':
            info = _youtube_info({'quiet': True, 'no_warnings': True, 'noplaylist': True}, url)
            _remember(url, info)
        if info is not None:
            try:
                with YoutubeDL(options) as ydl:
                    ydl.process_ie_result(copy.deepcopy(info), download=True)
                return info
            except (DownloadCancelled, _TooLarge):
                raise
            except YoutubeDLError as exc:
                if 'CLOUD_SIZE_LIMIT' in str(exc):
                    raise
                log.warning('resolved source failed, resolving again: platform=%s detail=%s', platform, exc)
                _resolved.pop(url, None)
                restart()
                if platform == 'WeChat':
                    info = _wechat_info(url)
                    with YoutubeDL(options) as ydl:
                        ydl.process_ie_result(copy.deepcopy(info), download=True)
                    return info
        return _extract(options, url, platform, download=True, before_retry=restart, attempts=2 if platform == 'YouTube' else ATTEMPTS)

    def _guard(self, job: Job) -> None:
        try:
            self.store.check(job)
        except JobCancelled:
            raise DownloadCancelled('使用者已停止') from None

    def _progress(self, job: Job, ceiling: float):
        streams: dict[str, int] = {}

        def hook(data: dict) -> None:
            self._guard(job)
            if data.get('status') != 'downloading':
                return
            done = int(data.get('downloaded_bytes') or 0)
            total = int(data.get('total_bytes') or data.get('total_bytes_estimate') or 0)
            name = str(data.get('filename') or 'source')
            streams[name] = done
            if self.max_bytes and max(sum(streams.values()), total) > self.max_bytes:
                raise _TooLarge('CLOUD_SIZE_LIMIT')
            count = max(len((data.get('info_dict') or {}).get('requested_formats') or []), len(streams), 1)
            ratio = (list(streams).index(name) + (done / total if total else 0)) / count
            job.update(status='downloading', message='下載中', downloaded=done, total=total,
                       progress=round(max(job.progress, min(ratio, 1) * ceiling), 1),
                       speed=data.get('speed'), eta=data.get('eta'))
        return hook

    def _postprocess(self, job: Job, ceiling: float):
        def hook(data: dict) -> None:
            self._guard(job)
            if data.get('status') in {'started', 'processing'}:
                job.update(status='processing', progress=ceiling, message='正在合併與轉檔', speed=None, eta=None)
        return hook

    def _facebook_album(self, job: Job, url: str) -> dict:
        def cancelled() -> bool:
            try:
                self.store.check(job)
                return False
            except JobCancelled:
                return True

        def progress(done: int, count: int) -> None:
            job.update(status='downloading', progress=min(90, 8 + count * 3), downloaded=done, message=f'已取得 {count} 張照片')

        return facebook_gallery.download(url, str(job.dir), cancelled=cancelled, progress=progress, max_bytes=self.max_bytes)

    def _finish_wechat(self, job: Job, info: dict, kind: str) -> None:
        source = self._pick(job, 'video')
        if info.get('_wechat_decode_key'):
            job.update(message='正在還原微信原畫影片')
            try:
                wechat.decrypt_file(source, info['_wechat_decode_key'], info.get('_wechat_encrypted_bytes'))
            except wechat.WeChatError as exc:
                raise JobError(str(exc)) from None
        if kind == 'audio':
            job.update(message='正在轉成 MP3')
            command = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', str(source), '-vn',
                       '-codec:a', 'libmp3lame', '-b:a', '192k', str(source.with_suffix('.mp3'))]
            if subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False).returncode:
                raise JobError('這支影片沒有可用的聲音，無法轉成 MP3')
            source.unlink(missing_ok=True)

    def _pick(self, job: Job, kind: str) -> Path:
        files = [path for path in job.dir.iterdir() if path.is_file() and path.suffix.lower() not in PARTIAL_SUFFIXES]
        wanted = {'audio': '.mp3', 'subtitle': '.srt'}.get(kind, '.mp4')
        files = [path for path in files if path.suffix.lower() == wanted] or files
        if not files:
            raise JobError('平台沒有提供可下載的檔案')
        return max(files, key=lambda path: path.stat().st_size)

    def _pack_images(self, job: Job, platform: str) -> Path:
        images = sorted(path for path in job.dir.rglob('*') if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES)
        if not images:
            raise JobError(f'找不到可下載的 {platform} 公開照片。內容可能需要登入、已刪除或暫時無法讀取')
        if self.max_bytes and sum(path.stat().st_size for path in images) > self.max_bytes:
            raise JobError(TOO_LARGE)
        if len(images) == 1:
            return images[0]
        archive_path = job.dir / 'photos.zip'
        with zipfile.ZipFile(archive_path, 'w', compression=zipfile.ZIP_STORED) as archive:
            for index, path in enumerate(images, start=1):
                archive.write(path, arcname=f'{index:0{len(str(len(images)))}d}-{path.name}')
                path.unlink()
        return archive_path

    # ---------- 封面 ----------

    def cover(self, job: Job, url: str, *, youtube: bool = False) -> tuple[Path, str]:
        platform = platform_for(url)
        job.update(status='downloading', message='正在取得封面原圖')
        info = _recall(url)
        if info is None:
            # 多張內容不會被記住，改用解析結果裡的封面。
            shown = probe(url)
            info = _recall(url) or shown
        path = covers.largest(_cover_urls(info), job.dir, info.get('_cover_headers'))
        self.store.check(job)
        if path and youtube:
            video = self.store.finished((url, 'video', 'best', ''))
            path = covers.for_youtube(path, video.path if video else None)
        if not path:
            raise JobError('這個內容沒有可用的封面圖')
        return path, download_filename(platform, info.get('title'), 'cover', path.suffix)

    # ---------- 裁切 ----------

    def trim(self, job: Job, url: str, quality: str, start: float, end: float) -> tuple[Path, str]:
        ready = self.store.finished((url, 'video', quality, ''))
        if ready:
            source, filename = ready.path, ready.filename
        else:
            source, filename = self.fetch(job, url, 'video', quality, ceiling=70)
        output = job.dir / 'trimmed.mp4'
        self._ffmpeg_trim(job, source, output, start, end - start, base=5 if ready else 70)
        if source.parent == job.dir:
            source.unlink(missing_ok=True)
        stem = filename.removesuffix(Path(filename).suffix).removesuffix('_download.starry.phd')
        return output, f'{stem}_片段{start:.0f}-{end:.0f}秒_download.starry.phd.mp4'

    def _ffmpeg_trim(self, job: Job, source: Path, output: Path, start: float, duration: float, *, base: float) -> None:
        job.update(status='processing', progress=base, message='正在裁切', speed=None, eta=None)
        command = [
            'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-nostats', '-stats_period', '0.5', '-progress', 'pipe:1',
            '-ss', f'{start:.3f}', '-i', str(source), '-t', f'{duration:.3f}', '-map', '0:v:0?', '-map', '0:a:0?',
            '-c:v', 'libx264', '-preset', 'superfast', '-crf', '21', '-c:a', 'aac', '-b:a', '160k',
            '-movflags', '+faststart', str(output),
        ]
        deadline = time.monotonic() + 600
        with open(job.dir / 'ffmpeg.log', 'w+b') as errors, subprocess.Popen(
            command, stdout=subprocess.PIPE, stderr=errors, text=True,
        ) as process:
            try:
                # -progress 每半秒輸出一次，因此逐行讀取就能及時回應取消與逾時。
                for line in process.stdout:
                    self.store.check(job)
                    if time.monotonic() > deadline:
                        raise JobError('裁切時間太長，請縮短範圍再試')
                    name, _, value = line.strip().partition('=')
                    if name == 'out_time_us' and value.lstrip('-').isdigit():
                        ratio = min(1, max(0, int(value) / 1e6 / duration))
                        job.update(progress=round(max(job.progress, base + ratio * (98 - base)), 1))
            except BaseException:
                process.kill()
                raise
        if process.returncode or not output.is_file() or not output.stat().st_size:
            log.error('trim failed: %s', (job.dir / 'ffmpeg.log').read_bytes()[-500:])
            raise JobError('裁切失敗，請換一段範圍或直接下載完整影片')
