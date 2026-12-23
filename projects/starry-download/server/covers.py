"""封面圖：取得平台提供的最大原圖，並準備符合 YouTube 規定的版本。"""
from __future__ import annotations

import logging
import subprocess
from pathlib import Path
from urllib.request import Request, urlopen

log = logging.getLogger('catcher.covers')

MAX_SOURCE = 20 * 1024 * 1024
# YouTube API 的封面上限是 2 MB，只收 JPEG 與 PNG。
MAX_YOUTUBE = 2 * 1024 * 1024
_SIGNATURES = ((b'\xff\xd8\xff', '.jpg'), (b'\x89PNG', '.png'), (b'GIF8', '.gif'))


def image_suffix(data: bytes) -> str | None:
    """以內容判斷格式；平台回報的 Content-Type 常常不準。"""
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return '.webp'
    if data[4:12] in (b'ftypavif', b'ftypheic'):
        return '.avif'
    return next((suffix for signature, suffix in _SIGNATURES if data.startswith(signature)), None)


def dimensions(path: Path) -> tuple[int, int]:
    result = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', str(path)],
                            capture_output=True, text=True, timeout=30, check=False)
    try:
        width, height = result.stdout.split()[0].split('x')[:2]
        return int(width), int(height)
    except (IndexError, ValueError):
        return 0, 0


def _get(url: str, headers: dict | None = None) -> bytes:
    with urlopen(Request(url, headers={'User-Agent': 'Mozilla/5.0', **(headers or {})}), timeout=20) as response:
        return response.read(MAX_SOURCE + 1)


def largest(urls: list[str], folder: Path, headers: dict | None = None) -> Path | None:
    """全部抓下來比較實際畫素，原檔保留、不重新壓縮；一樣大時取較前面的。"""
    best, best_pixels = None, 0
    for index, url in enumerate(urls):
        try:
            data = _get(url, headers)
        except Exception as exc:
            log.warning('cover source failed: %s', type(exc).__name__)
            continue
        suffix = image_suffix(data)
        if not suffix or len(data) > MAX_SOURCE:
            continue
        path = folder / f'cover_{index}{suffix}'
        path.write_bytes(data)
        width, height = dimensions(path)
        if width * height > best_pixels:
            if best:
                best.unlink()
            best, best_pixels = path, width * height
        else:
            path.unlink()
    return best


def for_youtube(source: Path, video: Path | None) -> Path | None:
    """合規的原圖直接用。橫式影片配直式封面時，封面保持原尺寸，兩側補上模糊背景，避免 YouTube 補黑邊。"""
    width, height = dimensions(source)
    video_width, video_height = dimensions(video) if video else (0, 0)
    pad = video_width > video_height and 0 < width / max(height, 1) < 1.6
    if not pad and source.suffix in {'.jpg', '.png'} and source.stat().st_size <= MAX_YOUTUBE:
        return source
    output = source.with_name('youtube.jpg')
    for quality, tallest in ((1, 2160), (2, 2160), (3, 1440), (4, 1080), (8, 720)):
        # 偶數邊長；不放大，只有檔案超過上限時才縮小。
        tall = min(height, tallest) // 2 * 2
        if pad:
            wide = round(tall * 16 / 9 / 2) * 2
            graph = (f'[0:v]split[a][b];[a]scale={wide}:{tall}:force_original_aspect_ratio=increase,crop={wide}:{tall},'
                     f'boxblur=20:2,eq=brightness=-0.08[back];[b]scale=-2:{tall}:flags=lanczos[front];[back][front]overlay=(W-w)/2:0')
        else:
            graph = f'[0:v]scale=-2:{tall}:flags=lanczos'
        command = ['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', str(source), '-filter_complex', graph,
                   '-frames:v', '1', '-pix_fmt', 'yuvj444p', '-q:v', str(quality), '-qmin', '1', str(output)]
        result = subprocess.run(command, capture_output=True, timeout=60, check=False)
        if result.returncode:
            log.error('cover conversion failed: %s', result.stderr[-300:])
            return None
        if output.stat().st_size <= MAX_YOUTUBE:
            return output
    return None
