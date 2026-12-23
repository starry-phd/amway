"""擁有者的 Google 雲端硬碟裡已經有的影片：直接讀那個檔案，不必再抓一次。

連結由 Worker（worker/copies.js）組成，只在內部使用：
https://www.googleapis.com/drive/v3/files/檔案編號?alt=media#token=授權&title=標題&cover=封面的檔案編號
授權只放進標頭，不會寫進日誌、錯誤訊息或回應。
"""
from __future__ import annotations

import re
import time
from urllib.parse import parse_qs

FILES = 'https://www.googleapis.com/drive/v3/files/'
_ID = re.compile(r'[\w-]{1,200}', re.ASCII)


def parse(url: str) -> dict | None:
    if not isinstance(url, str) or not url.startswith(FILES):
        return None
    base, _, extra = url.partition('#')
    file_id, _, query = base.removeprefix(FILES).partition('?')
    values = {name: items[0] for name, items in parse_qs(extra).items()}
    token = values.get('token', '')
    if query != 'alt=media' or not _ID.fullmatch(file_id) or not re.fullmatch(r'[\x21-\x7e]{1,4096}', token):
        return None
    cover = values.get('cover', '')
    return {'url': base, 'headers': {'Authorization': f'Bearer {token}'}, 'title': values.get('title', '')[:300], 'cover': f'{FILES}{cover}?alt=media' if _ID.fullmatch(cover) else None}


def resolve(url: str) -> dict:
    item = parse(url)
    return {
        'id': f'drive{time.time_ns()}', 'title': item['title'] or '微信視頻號影片', 'channel': '微信視頻號', 'ext': 'mp4', 'extractor': 'drive', 'webpage_url': item['url'],
        'url': item['url'], 'http_headers': item['headers'], '_covers': [item['cover']] if item['cover'] else [], '_cover_headers': item['headers'],
    }
