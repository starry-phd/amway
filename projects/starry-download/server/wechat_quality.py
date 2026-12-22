"""微信同一支影片常有好幾個版本。逐一量出實際解析度，挑畫質最高的。"""
from __future__ import annotations

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen

HEADERS = {'Referer': 'https://channels.weixin.qq.com/', 'User-Agent': 'Mozilla/5.0'}
CODECS = {'h264': 'H.264', 'hevc': 'H.265', 'av1': 'AV1'}


def _peek(url: str) -> tuple[int, bool]:
    """(檔案大小, 是不是可以直接播放的 MP4)。加密的版本開頭不會有 MP4 標記。"""
    request = Request(url, headers={**HEADERS, 'Range': 'bytes=0-63'})
    with urlopen(request, timeout=8) as response:
        total = (response.headers.get('Content-Range') or '').rpartition('/')[2] or response.headers.get('Content-Length') or ''
        return int(total) if total.isdigit() else 0, b'ftyp' in response.read(64)


def _probe(url: str) -> dict | None:
    command = ['ffprobe', '-v', 'error', '-rw_timeout', '8000000', '-headers', ''.join(f'{k}: {v}\r\n' for k, v in HEADERS.items()),
               '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height:format=duration,bit_rate', '-of', 'json', url]
    data = json.loads(subprocess.run(command, capture_output=True, timeout=20, check=True).stdout)
    stream, info = data['streams'][0], data.get('format') or {}
    return {'width': int(stream['width']), 'height': int(stream['height']), 'codec': stream.get('codec_name') or '',
            'bitrate': int(float(info.get('bit_rate') or 0)), 'duration': float(info.get('duration') or 0)}


def inspect(candidates: list[tuple[str, str]]) -> list[dict]:
    def look(item):
        name, url = item
        try:
            request = Request(url, headers={**HEADERS, 'Range': 'bytes=0-63'})
            with urlopen(request, timeout=8) as response:
                return {'name': name, 'status': response.status, 'range': response.headers.get('Content-Range'),
                        'type': response.headers.get('Content-Type'), 'mp4': b'ftyp' in response.read(64), 'params': sorted(parse_qs(urlparse(url).query))}
        except HTTPError as exc:
            return {'name': name, 'status': exc.code, 'error': exc.headers.get('X-ErrNo') or exc.headers.get('Retcode') or ''}
        except (OSError, ValueError) as exc:
            return {'name': name, 'error': type(exc).__name__}
    with ThreadPoolExecutor(max_workers=8) as pool:
        return list(pool.map(look, candidates))


def measure(candidates: list[tuple[str, str]]) -> list[dict]:
    """candidates 是 (來源名稱, 網址)。回傳量得到的版本，畫質最高的排最前面。"""
    def peek(item):
        try:
            return (*item, *_peek(item[1]))
        except (OSError, ValueError):
            return (*item, 0, False)

    def probe(item):
        name, url, size, _playable = item
        try:
            return {'name': name, 'url': url, 'size': size, **_probe(url)}
        except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError):
            return None

    if not candidates:
        return []
    with ThreadPoolExecutor(max_workers=6) as pool:
        # 大小完全相同就是同一個檔案，只量一次。
        unique = {size or url: (name, url, size, playable) for name, url, size, playable in reversed(list(pool.map(peek, candidates))) if playable}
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
