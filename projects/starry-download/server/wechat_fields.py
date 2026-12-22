"""把微信回傳的所有欄位攤平成清單，供顯示、儲存與填入 YouTube 說明。"""
from __future__ import annotations

import re
from urllib.parse import urlparse

LIMIT = 400
# 登入憑證、解密金鑰與下載簽章：外流會讓別人冒用，一律不讀出。
_SECRET = re.compile(r'token|cookie|session|ticket|secret|passw|signature|nonce|decodekey|decryptkey|encfilekey|authkey|aeskey', re.IGNORECASE)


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
