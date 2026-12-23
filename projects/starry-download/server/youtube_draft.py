"""依解析結果預先填好 YouTube 的各個欄位。網頁表單與 API 使用同一份。"""
from __future__ import annotations

import re

from .wechat_fields import notes

_TAG = re.compile(r'[#＃]([^\s#＃,，。、；;！!？?<>]+)')


def _strip(text: str) -> str:
    # YouTube 的標題與說明不能有角括號。
    return re.sub(r'[<>]', '', text or '').strip()


def _post_title(caption: str) -> str:
    """貼文的標題：優先取獨立一行的《…》，其次是文中第一個《…》，都沒有才用第一行（標籤之前）。"""
    named = re.search(r'^\s*《([^《》\n]+)》\s*$', caption, re.MULTILINE) or re.search(r'《([^《》\n]+)》', caption)
    return named.group(1).strip() if named and named.group(1).strip() else _first_line(caption)


def _first_line(text: str) -> str:
    return next((part.strip() for part in re.split(r'\n|(?=#)', text) if part.strip()), '')


def hashtags(*texts: str) -> list[str]:
    return list(dict.fromkeys(tag for text in texts for tag in _TAG.findall(text or '')))


def draft(info: dict, url: str) -> dict:
    """info 是 probe() 的結果。說明分成三段，方便使用者決定要不要附上技術資料。"""
    wechat = info['platform'] == 'WeChat'
    caption = _strip(info['caption'])
    guessed = _post_title(caption) if wechat else _first_line(_strip(info['title']))
    # 創作者自己填的標題最準，讀不到才從說明判斷。
    title = _strip(info.get('named') or '') or guessed
    fields = info.get('fields') or []
    basic = notes(fields, basic=True)
    technical = notes(fields, basic=False)
    link = f'原始連結：{url}\n' if url else ''
    return {
        'title': title[:100],
        # 以前上傳的影片用的是判斷出來的標題，比對是否傳過時需要。
        **({'guessed_title': guessed[:100]} if guessed != title else {}),
        'caption': caption,
        'notes': _strip(f'【原始資料】\n來源：微信視頻號\n{link}{basic}') if wechat else '',
        'technical': _strip(f'【技術資料】\n{technical}') if technical else '',
        'tags': hashtags(info['title'], caption),
        'recording_date': (info.get('published_at') or '')[:10],
    }
