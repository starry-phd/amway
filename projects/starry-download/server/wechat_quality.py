"""微信同一支影片常有好幾個版本。逐一量出實際解析度，挑畫質最高的。"""
from __future__ import annotations

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Callable
from urllib.request import Request, urlopen

HEADERS = {'Referer': 'https://channels.weixin.qq.com/', 'User-Agent': 'Mozilla/5.0'}
# 影片資訊（moov）放在檔案開頭，讀這麼多就夠量出解析度。
HEAD_BYTES = 4 * 1024 * 1024
CODECS = {'h264': 'H.264', 'hevc': 'H.265', 'av1': 'AV1'}


def _peek(url: str) -> tuple[int, bool]:
    """(檔案大小, 是不是可以直接播放的 MP4)。加密的版本開頭不會有 MP4 標記。"""
    request = Request(url, headers={**HEADERS, 'Range': 'bytes=0-63'})
    with urlopen(request, timeout=8) as response:
        total = (response.headers.get('Content-Range') or '').rpartition('/')[2] or response.headers.get('Content-Length') or ''
        return int(total) if total.isdigit() else 0, b'ftyp' in response.read(64)


def reachable(url: str) -> bool:
    try:
        return _peek(url)[0] > 0
    except (OSError, ValueError):
        return False


def _probe(source: str, *, remote: bool = True) -> dict | None:
    network = ['-rw_timeout', '8000000', '-headers', ''.join(f'{k}: {v}\r\n' for k, v in HEADERS.items())] if remote else []
    command = ['ffprobe', '-v', 'error', *network,
               '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height:format=duration,bit_rate', '-of', 'json', source]
    data = json.loads(subprocess.run(command, capture_output=True, timeout=20, check=True).stdout)
    stream, info = data['streams'][0], data.get('format') or {}
    return {'width': int(stream['width']), 'height': int(stream['height']), 'codec': stream.get('codec_name') or '',
            'bitrate': int(float(info.get('bit_rate') or 0)), 'duration': float(info.get('duration') or 0)}


def _probe_locked(url: str, size: int, unlock: Callable[[Path], object]) -> dict:
    """加密的版本不能直接量：先讀開頭一段，解開後再量。"""
    with TemporaryDirectory() as folder:
        head = Path(folder) / 'head.mp4'
        with urlopen(Request(url, headers={**HEADERS, 'Range': f'bytes=0-{HEAD_BYTES - 1}'}), timeout=15) as response:
            head.write_bytes(response.read(HEAD_BYTES))
        unlock(head)
        found = _probe(str(head), remote=False)
    # 只有開頭一段，流量要用完整大小換算。
    return {**found, 'bitrate': int(size * 8 / found['duration']) if found['duration'] else 0}


def measure(candidates: list[tuple[str, str]], unlock: Callable[[Path], object] | None = None) -> list[dict]:
    """candidates 是 (來源名稱, 網址)。回傳量得到的版本，畫質最高的排最前面。unlock 會就地解開加密的檔案。"""
    def peek(item):
        try:
            return (*item, *_peek(item[1]))
        except (OSError, ValueError):
            return (*item, 0, False)

    def probe(item):
        name, url, size, _playable = item
        try:
            return {'name': name, 'url': url, 'size': size, **(_probe_locked(url, size, unlock) if unlock else _probe(url))}
        except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError):
            return None

    if not candidates:
        return []
    with ThreadPoolExecutor(max_workers=6) as pool:
        # 大小完全相同就是同一個檔案，只量一次。
        unique = {size or url: (name, url, size, playable) for name, url, size, playable in reversed(list(pool.map(peek, candidates))) if playable or (unlock and size)}
        found = [item for item in pool.map(probe, reversed(list(unique.values()))) if item]
    # 先比解析度，再比流量；H.265 同流量下比 H.264 清楚，所以加權。
    return sorted(found, key=lambda item: (item['width'] * item['height'], item['bitrate'] * (1.5 if item['codec'] == 'hevc' else 1)), reverse=True)


def label(item: dict) -> str:
    parts = [f"{item['width']}×{item['height']}", CODECS.get(item['codec'], item['codec'])]
    if item['bitrate']:
        parts.append(f"{item['bitrate'] / 1000:.0f} kbps")
    if item['size']:
        parts.append(f"{item['size'] / 1024 / 1024:.1f} MB")
    return '・'.join(parts)
