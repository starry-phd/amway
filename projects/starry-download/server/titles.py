"""標題與檔名：統一轉成台灣繁體，並產生好辨識的下載檔名。"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

import opencc

TAIPEI = timezone(timedelta(hours=8))
_CONVERTER = opencc.OpenCC('s2twp')
_ILLEGAL = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
_CJK = re.compile(r'[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]')
_FACEBOOK_COUNTS = re.compile(
    r'^\s*(?:(?:\d+(?:[.,]\d+)?\s*[KMB]?\s+(?:views?|reactions?))\s*(?:[·•]\s*)?)+\|\s*',
    re.IGNORECASE,
)
_LABELS = {'WeChat': '微信'}
_KINDS = {'audio': '音檔', 'image': '照片', 'subtitle': '字幕', 'trim': '片段', 'cover': '封面'}


def clean_caption(value: str | None) -> str:
    """完整貼文內容，保留換行。"""
    text = str(value or '').strip()
    return _CONVERTER.convert(text) if text else ''


def clean_title(value: str | None, platform: str | None = None) -> str:
    text = ' '.join(str(value or '').split())
    text = _CONVERTER.convert(text) if text else ''
    return _FACEBOOK_COUNTS.sub('', text).strip() if platform == 'Facebook' else text


def _short(title: str) -> str:
    """檔名最多 30 字，其中中文最多 20 字，避免各系統路徑過長。"""
    kept: list[str] = []
    cjk = 0
    for char in ' '.join(_ILLEGAL.sub('', title).split()).strip(' .'):
        cjk += bool(_CJK.fullmatch(char))
        if len(kept) >= 30 or cjk > 20:
            break
        kept.append(char)
    return ''.join(kept).rstrip(' .')


def download_filename(platform: str, title: str | None, kind: str, suffix: str, now: datetime | None = None) -> str:
    day = (now or datetime.now(TAIPEI)).astimezone(TAIPEI).strftime('%Y%m%d')
    source = _LABELS.get(platform, platform)
    name = _short(clean_title(title, platform)) or _KINDS.get(kind, '影片')
    extra = f'_{_KINDS[kind]}' if kind in {'subtitle', 'trim', 'cover'} and name != _KINDS[kind] else ''
    return f'{day}_{source}_{name}{extra}_download.starry.phd{suffix}'
