"""依解析結果預先填好 YouTube 的各個欄位。網頁表單與 API 使用同一份。"""
from __future__ import annotations

import re

from .wechat_fields import notes

_TAG = re.compile(r'[#＃]([^\s#＃,，。、；;！!？?<>]+)')


def _strip(text: str) -> str:
    # YouTube 的標題與說明不能有角括號。
    return re.sub(r'[<>]', '', text or '').strip()


_TITLED = (
    re.compile(r'^\s*《([^《》\n]+)》\s*$', re.MULTILINE),
    re.compile(r'(?:^|[\s。！？!?～~…，,：:”」』）)])《([^《》\n]+)》\s*(?=[#＃]|$)', re.MULTILINE),
)
_TAIL = re.compile(r'(?:[#＃][^\s#＃,，。、；;！!？?]*[#＃]?[\s,，、。]*)+$')
_INLINE = re.compile(r'[#＃]([^\s#＃,，。、；;！!？?]+)[#＃]?[ \t]*')
_SENTENCE = re.compile(r'[^。！？!?～~…]+[。！？!?～~…]*[”」』）)]*')


def _post_title(caption: str) -> str:
    """貼文的標題：獨立一行或寫在最後的《…》，都沒有就用第一行。句子裡提到的《…》通常是節目或書名，很多支都一樣，不能當標題。"""
    named = next((found.group(1) for pattern in _TITLED if (found := pattern.search(caption))), '')
    return _INLINE.sub(r'\1', named).strip() or _headline(caption)


def _headline(caption: str) -> str:
    """第一行有內容的文字。行尾的標籤去掉，句子中間的（補充#蛋白質 ，要記住…）留下文字；太長時只留放得下的完整句子。"""
    lines = (_INLINE.sub(r'\1', _TAIL.sub('', line)).strip() for line in caption.split('\n'))
    title = ''
    for sentence in _SENTENCE.findall(next(filter(None, lines), '')):
        if title and len(title + sentence) > 60:
            break
        title += sentence
    return title.strip().rstrip('。，、；,;') or ' '.join(hashtags(caption))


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
