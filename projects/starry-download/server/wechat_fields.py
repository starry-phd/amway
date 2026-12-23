"""把微信回傳的所有欄位攤平成清單，標上中文名稱與對應的 YouTube 欄位。"""
from __future__ import annotations

import re
from datetime import datetime
from urllib.parse import urlparse

from .titles import TAIPEI

LIMIT = 400
# 登入憑證、解密金鑰、下載簽章與臨時存取碼：外流會讓別人冒用，一律不讀出。
_SECRET = re.compile(r'token|cookie|session|ticket|secret|passw|signature|nonce|decodekey|decryptkey|encfilekey|authkey|aeskey|exportid', re.IGNORECASE)

NOTES = '說明備註'
# 會變動的互動數字與分類不適合寫進影片說明，只存檔供查詢與匯出。
SAVED = '只存檔，不上傳'
# 欄位: (中文名稱, 放進 YouTube 的哪裡, 是否為一般人看得懂的資料)。順序就是備註的順序。
_KNOWN = {
    'authorInfo.nickname': ('原作者', NOTES, True),
    'feedInfo.createtime': ('原發布時間', '拍攝日期、說明備註', True),
    # 微信的 fav 是拇指（讚），like 是愛心；以官方頁面的圖示為準。
    'feedInfo.favCountFmt': ('讚', SAVED, True),
    'feedInfo.likeCountFmt': ('愛心', SAVED, True),
    'feedInfo.forwardCountFmt': ('轉發', SAVED, True),
    'feedInfo.commentCountFmt': ('留言', SAVED, True),
    'feedInfo.mediaType': ('內容類型', SAVED, True),
    'feedInfo.isHardAd': ('廣告', SAVED, True),
    'feedInfo.shortTitle': ('原始標題', '標題', False),
    'feedInfo.description': ('原始說明', '標題、說明、標籤', False),
    'feedInfo.coverUrl': ('封面', '封面', False),
    'feedInfo.videoUrl': ('影片', '影片檔', False),
    'feedInfo.h264VideoInfo.videoUrl': ('影片（H.264）', '影片檔', False),
    'feedInfo.h265VideoInfo.videoUrl': ('影片（H.265）', '影片檔', False),
    'feedInfo.picInfo': ('圖片清單', NOTES, False),
    'authorInfo.headImgUrl': ('作者頭像', NOTES, False),
    'authorInfo.authIconUrl': ('認證標章', NOTES, False),
    'feedInfo.scalingInfo.version': ('畫面縮放版本', NOTES, False),
    'feedInfo.scalingInfo.isSplitScreen': ('分割畫面', NOTES, False),
    'feedInfo.scalingInfo.isDisableFollow': ('停用跟隨縮放', NOTES, False),
    'feedInfo.scalingInfo.upPercentPosition': ('上緣位置（%）', NOTES, False),
    'feedInfo.scalingInfo.downPercentPosition': ('下緣位置（%）', NOTES, False),
    'feedInfo.scalingInfo.aspectRatioExceeds169': ('比例超過 16:9', NOTES, False),
    'errMsg.type': ('回應狀態碼', NOTES, False),
    'sceneInfo.commentScene': ('留言場景碼', NOTES, False),
    'sceneInfo.expiredTime': ('預覽到期時間', NOTES, False),
    'sceneInfo.requestScene': ('請求場景碼', NOTES, False),
    'sceneInfo.entryScene': ('進入場景碼', NOTES, False),
    'sceneInfo.entryCardType': ('進入卡片類型碼', NOTES, False),
}
_ORDER = {key: index for index, key in enumerate(_KNOWN)}
_MEDIA_TYPES = {'2': '圖片', '4': '影片', '9': '直播'}


def _clean(value):
    if isinstance(value, bool):
        return '是' if value else '否'
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = str(value).strip()
    if re.match(r'(https?:)?//', text):
        # 網址後面的參數是會過期的下載簽章，只留網址本體。
        parsed = urlparse(text)
        return f'{parsed.scheme or "https"}://{parsed.netloc}{parsed.path}'
    return text[:5000]


def flatten(detail) -> list[dict]:
    """[{key: 'feedInfo.likeCount', value: '12'}, …]；沒有內容的欄位 value 是空字串。"""
    rows: list[dict] = []

    def walk(path: str, value) -> None:
        if len(rows) >= LIMIT or _SECRET.search(path.rsplit('.', 1)[-1]):
            return
        if isinstance(value, dict) and value:
            for name, child in value.items():
                walk(f'{path}.{name}' if path else str(name), child)
        elif isinstance(value, list) and value:
            for index, child in enumerate(value, start=1):
                walk(f'{path}.{index}', child)
        else:
            rows.append({'key': path, 'value': '' if value in (None, {}, []) else _clean(value)})

    if isinstance(detail, dict):
        walk('', detail)
    return rows


def _readable(key: str, value: str) -> str:
    if key == 'feedInfo.mediaType':
        return _MEDIA_TYPES.get(value, value)
    if re.search(r'time$', key, re.IGNORECASE) and re.fullmatch(r'1\d{9}', value):
        return datetime.fromtimestamp(int(value), TAIPEI).strftime('%Y-%m-%d %H:%M:%S')
    return value


def describe(detail) -> list[dict]:
    """所有欄位：{key, label, value, youtube, basic}。微信日後新增的欄位沒有中文名稱，就用原本的名稱。"""
    rows = []
    for row in flatten(detail):
        label, target, basic = _KNOWN.get(row['key'], (row['key'], NOTES, False))
        rows.append({'key': row['key'], 'label': label, 'value': _readable(row['key'], row['value']), 'youtube': target, 'basic': basic})
    return sorted(rows, key=lambda row: _ORDER.get(row['key'], len(_ORDER)))


def notes(rows: list[dict], *, basic: bool) -> str:
    """沒有專屬 YouTube 欄位的資料，一行一項；沒有內容的欄位不列。"""
    return '\n'.join(f"{row['label']}：{row['value']}" for row in rows if NOTES in row['youtube'] and row['basic'] is basic and row['value'])
