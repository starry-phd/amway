"""辨識網址屬於哪個平台。只接受已知網域，避免服務被拿去抓任意網址。"""
from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

from . import drive_copy, wechat, wechat_capture

HOSTS = {
    'YouTube': ('youtube.com', 'youtu.be'),
    'Instagram': ('instagram.com',),
    'Facebook': ('facebook.com', 'fb.watch'),
    'TikTok': ('tiktok.com', 'tiktokv.com'),
    'Threads': ('threads.com', 'threads.net'),
    'X': ('x.com', 'twitter.com'),
    'Dcard': ('dcard.tw',),
    '小紅書': ('xiaohongshu.com', 'xhslink.com'),
    'Bilibili': ('bilibili.com', 'bilibili.tv', 'b23.tv'),
    'Twitch': ('twitch.tv',),
    'Vimeo': ('vimeo.com',),
    'Reddit': ('reddit.com', 'redd.it'),
    'Pinterest': ('pinterest.com', 'pinterest.tw', 'pin.it'),
    '乾淨世界': ('ganjingworld.com', 'ganjing.com', 'gjw.us'),
    'Odysee': ('odysee.com',),
}

# 這些平台只提供單一原始檔，不需要也不能指定畫質。
ORIGINAL_ONLY = {'WeChat', 'Dcard', '乾淨世界', 'Odysee'}


def _host(url: str) -> str | None:
    try:
        parsed = urlparse(url.strip())
        if parsed.scheme not in {'http', 'https'} or parsed.username or parsed.password:
            return None
        if parsed.port not in {None, 80, 443}:
            return None
        return (parsed.hostname or '').lower().rstrip('.')
    except ValueError:
        return None


def _matches(host: str, domains: tuple[str, ...]) -> bool:
    return any(host == domain or host.endswith(f'.{domain}') for domain in domains)


def platform_for(url: str) -> str | None:
    if wechat.share_id(url) or wechat_capture.parse(url) or drive_copy.parse(url):
        return 'WeChat'
    host = _host(url)
    if not host:
        return None
    return next((name for name, domains in HOSTS.items() if _matches(host, domains)), None)


def youtube_playlist_id(url: str) -> str | None:
    host = _host(url)
    if not host or not _matches(host, ('youtube.com',)):
        return None
    value = (parse_qs(urlparse(url.strip()).query).get('list') or [''])[0]
    return value if re.fullmatch(r'[A-Za-z0-9_-]{10,80}', value) else None
