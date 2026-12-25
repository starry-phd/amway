"""微信同一支影片常有好幾個版本。逐一量出實際解析度，挑畫質最高的。"""
from __future__ import annotations

import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Callable
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from .wechat_fields import NOTES

HEADERS = {'Referer': 'https://channels.weixin.qq.com/', 'User-Agent': 'Mozilla/5.0'}
# 微信轉檔過的版本把影片資訊（moov）放在檔案開頭，讀這麼多就夠量出解析度。
HEAD_BYTES = 4 * 1024 * 1024
# 作者上傳的原始檔常把影片資訊放在最後面，要另外讀。
TAIL_BYTES = 32 * 1024 * 1024
SAME_AREA = 0.97  # 畫面大小差不到 3% 算一樣大
CODECS = {'h264': 'H.264', 'hevc': 'H.265', 'av1': 'AV1'}


def _peek(url: str) -> tuple[int, bool]:
    """(檔案大小, 是不是可以直接播放的 MP4)。加密的版本開頭不會有 MP4 標記。"""
    request = Request(url, headers={**HEADERS, 'Range': 'bytes=0-63'})
    with urlopen(request, timeout=8) as response:
        total = (response.headers.get('Content-Range') or '').rpartition('/')[2] or response.headers.get('Content-Length') or ''
        return int(total) if total.isdigit() else 0, b'ftyp' in response.read(64)


def refusal(url: str) -> str:
    """微信為什麼不給這個檔案：'' 是給得出來，否則是 HTTP 代碼與微信自己的錯誤代碼。不含網址，裡面有授權。很久沒人看的影片微信準備得慢，所以多等一下。"""
    def codes(headers) -> str:
        return ''.join(f' {name}={value}' for name, value in headers.items() if re.search(r'err|ret', name, re.I) and re.fullmatch(r'[\w.-]{1,40}', value))
    try:
        with urlopen(Request(url, headers={**HEADERS, 'Range': 'bytes=0-63'}), timeout=40) as response:
            size = (response.headers.get('Content-Range') or '').rpartition('/')[2] or response.headers.get('Content-Length') or ''
            return '' if size.isdigit() and int(size) and response.read(1) else f'HTTP {response.status} 沒有內容{codes(response.headers)}'
    except HTTPError as error:
        return f'HTTP {error.code}{codes(error.headers)}'
    except (OSError, ValueError) as error:
        return type(error).__name__


def reachable(url: str) -> bool:
    return not refusal(url)


def _probe(source: str, *, remote: bool = True) -> dict | None:
    network = ['-rw_timeout', '8000000', '-headers', ''.join(f'{k}: {v}\r\n' for k, v in HEADERS.items())] if remote else []
    command = ['ffprobe', '-v', 'error', *network,
               '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height:format=duration,bit_rate', '-of', 'json', source]
    data = json.loads(subprocess.run(command, capture_output=True, timeout=20, check=True).stdout)
    stream, info = data['streams'][0], data.get('format') or {}
    return {'width': int(stream['width']), 'height': int(stream['height']), 'codec': stream.get('codec_name') or '',
            'bitrate': int(float(info.get('bit_rate') or 0)), 'duration': float(info.get('duration') or 0)}


def _tail_start(head: bytes, size: int) -> int | None:
    """影片資訊不在開頭時，回傳它可能開始的位置（影像資料 mdat 的後面）。"""
    at = 0
    while at + 16 <= len(head):
        length, kind = int.from_bytes(head[at:at + 4], 'big'), head[at + 4:at + 8]
        if length == 1:  # 超過 4 GB 的寫法
            length = int.from_bytes(head[at + 8:at + 16], 'big')
        if kind == b'moov' or length < 8:
            return None
        at += length
    return at if at < size and size - at <= TAIL_BYTES else None


def _read(url: str, first: int, last: int) -> bytes:
    with urlopen(Request(url, headers={**HEADERS, 'Range': f'bytes={first}-{last}'}), timeout=15) as response:
        return response.read(last - first + 1)


def _probe_locked(url: str, size: int, unlock: Callable[[Path], object]) -> dict:
    """加密的版本不能直接量：先讀開頭一段，解開後再量。只有開頭加密，後面可以直接讀。"""
    with TemporaryDirectory() as folder:
        head = Path(folder) / 'head.mp4'
        head.write_bytes(_read(url, 0, min(size, HEAD_BYTES) - 1))
        unlock(head)
        tail = _tail_start(head.read_bytes(), size)
        if tail is not None:
            with head.open('r+b') as file:  # 中間沒讀的部分留空，不佔磁碟空間
                file.seek(tail)
                file.write(_read(url, tail, size - 1))
        found = _probe(str(head), remote=False)
    # 只有開頭一段，流量要用完整大小換算。
    return {**found, 'bitrate': int(size * 8 / found['duration']) if found['duration'] else 0}


def _twice(read: Callable[[], object]):
    """連線不穩時再試一次；微信明確拒絕（HTTP 錯誤）就不必試。"""
    try:
        return read()
    except HTTPError:
        raise
    except (OSError, ValueError, subprocess.SubprocessError):
        return read()


def _why(error: Exception) -> str:
    """給使用者看的簡短原因；不含網址，裡面有授權。"""
    return f'HTTP {error.code}' if isinstance(error, HTTPError) else type(error).__name__


def measure(candidates: list[tuple[str, str]], unlock: Callable[[Path], object] | None = None, missed: dict[str, str] | None = None) -> list[dict]:
    """candidates 是 (來源名稱, 網址)。回傳量得到的版本，畫質最高的排最前面。unlock 會就地解開加密的檔案；missed 會記下量不到的版本與原因。"""
    missed = {} if missed is None else missed

    def peek(item):
        try:
            size, playable = _twice(lambda: _peek(item[1]))
            if not size and not playable:
                missed[item[0]] = 'NoSize'
            return (*item, size, playable)
        except (OSError, ValueError) as error:
            missed[item[0]] = _why(error)
            return (*item, 0, False)

    def probe(item):
        name, url, size, _playable = item
        try:
            return {'name': name, 'url': url, 'size': size, **_twice(lambda: _probe_locked(url, size, unlock) if unlock else _probe(url))}
        except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError) as error:
            missed[name] = _why(error)
            return None

    if not candidates:
        return []
    with ThreadPoolExecutor(max_workers=6) as pool:
        # 大小完全相同就是同一個檔案，只量一次。
        unique = {size or url: (name, url, size, playable) for name, url, size, playable in reversed(list(pool.map(peek, candidates))) if playable or (unlock and size)}
        found = [item for item in pool.map(probe, reversed(list(unique.values()))) if item]
    # 先比解析度，再比流量；H.265 同流量下比 H.264 清楚，所以加權。
    # 轉檔時寬高會湊成 8 的倍數（作者原檔 932×1088，轉檔後 936×1088），差這麼一點算一樣大，否則會選到較差的轉檔。
    most = max((item['width'] * item['height'] for item in found), default=0)

    def quality(item):
        area = item['width'] * item['height']
        return most if area >= most * SAME_AREA else area, item['bitrate'] * (1.5 if item['codec'] == 'hevc' else 1)
    return sorted(found, key=quality, reverse=True)


def notes(item: dict) -> list[dict]:
    """寫進影片說明【原始資料】的畫質與位元率，量的是實際下載的檔案。"""
    size = f"{item['width']}×{item['height']}"
    codec = CODECS.get(item['codec'], item['codec'])
    rows = [('quality', '畫質', f'{size}（{codec}）' if codec else size)]
    if item.get('bitrate'):
        rows.append(('bitrate', '位元率', f"{item['bitrate'] / 1000:,.0f} kbps"))
    return [{'key': key, 'label': name, 'value': value, 'youtube': NOTES, 'basic': True} for key, name, value in rows]


def label(item: dict) -> str:
    parts = [f"{item['width']}×{item['height']}", CODECS.get(item['codec'], item['codec'])]
    if item['bitrate']:
        parts.append(f"{item['bitrate'] / 1000:.0f} kbps")
    if item['size']:
        parts.append(f"{item['size'] / 1024 / 1024:.1f} MB")
    return '・'.join(parts)
