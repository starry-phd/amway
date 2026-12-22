"""依解析結果預先填好 YouTube 的各個欄位。網頁表單與 API 使用同一份。"""
from __future__ import annotations

import re

from .wechat_fields import notes

_TAG = re.compile(r'[#＃]([^\s#＃,，。、；;！!？?<>]+)')


def _strip(text: str) -> str:
    # YouTube 的標題與說明不能有角括號。
    return re.sub(r'[<>]', '', text or '').strip()


def hashtags(*texts: str) -> list[str]:
    return list(dict.fromkeys(tag for text in texts for tag in _TAG.findall(text or '')))


def draft(info: dict, url: str) -> dict:
    """info 是 probe() 的結果。說明分成三段，方便使用者決定要不要附上技術資料。"""
    wechat = info['platform'] == 'WeChat'
    caption = _strip(info['caption'])
    # 社群貼文沒有標題，第一行（標籤之前）就是標題。
    source = caption if wechat else _strip(info['title'])
    title = next((part.strip() for part in re.split(r'\n|(?=#)', source) if part.strip()), '')
    fields = info.get('fields') or []
    basic = notes(fields, basic=True)
    technical = notes(fields, basic=False)
    return {
        'title': title[:100],
        'caption': caption,
        'notes': _strip(f'【原始資料】\n來源：微信視頻號\n原始連結：{url}\n{basic}') if wechat else '',
        'technical': _strip(f'【技術資料】\n{technical}') if technical else '',
        'tags': hashtags(info['title'], caption),
        'recording_date': (info.get('published_at') or '')[:10],
    }
