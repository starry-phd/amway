"""使用者自己電腦上的 res-downloader 攔到的視頻號資料：微信 App 才拿得到的原始版本網址與解密金鑰。

連結格式：影片網址#key=解密金鑰&name=創作者填的標題&title=說明&cover=封面網址（可以有好幾個，取最大的）&formats=xWT111,xWT112&time=發布時間（Unix 秒）&author=作者
time 與 author 由 TikHub（worker/tikhub.js）提供，手動貼上的資料沒有。
# 後面的內容只在本站使用，不會送給微信。
"""
from __future__ import annotations

import base64
import logging
import re
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit

from . import wechat, wechat_quality
from .wechat_fields import SAVED, describe

log = logging.getLogger('catcher.capture')
# 單一檔案上限；原始版本超過時改用放得下的最高畫質。
MAX_BYTES = 512 * 1024 * 1024
# 給 Worker 的開頭：要包含加密的 128 KB，而且是 256 KB 的倍數，Google 雲端硬碟才收。
OPENING_BYTES = 256 * 1024
# 微信明確不給的版本，再試也沒有用。其他的錯誤（忙線、逾時）都要再試。
REFUSED = ('HTTP 400', 'HTTP 403', 'HTTP 404', 'HTTP 410')


def parse(url: str) -> dict | None:
    if not isinstance(url, str):
        return None
    base, _, extra = url.strip().partition('#')
    media = wechat._trusted_media_url(base, allow_wxapp=True)
    if not media or not urlsplit(media).query:
        return None
    given = parse_qs(extra)
    values = {name: items[0].strip() for name, items in given.items()}
    covers = list(dict.fromkeys(filter(None, map(wechat._original_image, given.get('cover', [])[:4]))))
    key = values.get('key', '')
    return {
        'url': media, 'key': key if re.fullmatch(r'\d{1,20}', key) and int(key) else '',
        'name': values.get('name', '')[:100], 'title': values.get('title', '')[:2000], 'cover': covers[0] if covers else None, 'covers': covers,
        'formats': [name for name in values.get('formats', '').split(',') if re.fullmatch(r'[A-Za-z0-9]{1,16}', name)][:8],
        'time': int(values['time']) if re.fullmatch(r'\d{9,11}', values.get('time', '')) else None, 'author': values.get('author', '')[:100],
    }


def _signed_formats(url: str) -> list[str]:
    """新的網址帶有簽過名的 basedata，裡面列出微信開放哪些畫質；不在清單上的一律被拒絕，包括去掉參數的原始版本。"""
    query = parse_qs(urlsplit(url).query)
    if not query.get('sign'):
        return []
    value = query.get('basedata', [''])[0]
    try:
        data = base64.urlsafe_b64decode(value + '=' * (-len(value) % 4))
    except ValueError:
        return []
    return list(dict.fromkeys(name.decode() for name in re.findall(rb'xWT\d{1,5}', data)))[:8]


def _candidates(item: dict) -> list[tuple[str, str]]:
    """去掉轉檔參數的是原始版本，其餘是微信列出的各種畫質。"""
    signed = _signed_formats(item['url'])
    formats = dict.fromkeys([*item['formats'], *signed])
    named = [*([] if signed else [('原始', wechat._ultra_hd_url(item['url']))]), *((name, wechat._spec_url(item['url'], name)) for name in formats), ('預設', item['url'])]
    unique: dict[str, str] = {}
    for name, url in named:
        unique.setdefault(url, name)
    return [(name, url) for url, name in unique.items()]


def resolve(url: str) -> dict:
    item = parse(url)
    if not item:
        raise wechat.WeChatError('這份視頻號資料不完整，請回 res-downloader 重新按一次「复制数据」')

    def unlock(path):
        try:
            wechat.decrypt_file(path, item['key'])
        except wechat.WeChatError:
            raise ValueError('wrong key') from None

    missed: dict[str, str] = {}
    versions = wechat_quality.measure(_candidates(item), unlock, missed)
    fitting = [version for version in versions if version['size'] <= MAX_BYTES] or versions
    if not fitting and item['time']:
        why = wechat_quality.refusal(item['url'])
        if why.startswith('HTTP'):
            raise wechat.WeChatError(f'這支影片的下載網址已經過期，或微信不提供這支影片（{why}）')
        if why:
            raise wechat.WeChatError(f'暫時連不上微信的影片，請稍後再試（{why}）')
        # 微信準備好了，剛才只是太慢：再量一次。
        missed.clear()
        versions = wechat_quality.measure(_candidates(item), unlock, missed)
        fitting = [version for version in versions if version['size'] <= MAX_BYTES] or versions
        if not fitting:
            raise wechat.WeChatError(f"這支影片解不開，請重新抓取一次（{'、'.join(f'{name} {why}' for name, why in missed.items()) or '量不到畫質'}）")
    if not fitting:
        if not wechat_quality.reachable(item['url']):
            raise wechat.WeChatError('這份視頻號資料已經過期，請在電腦版微信重新打開影片，再到 res-downloader 按一次「复制数据」')
        raise wechat.WeChatError('這份資料解不開。請確認按的是「复制数据」，不是「复制链接」')
    # 微信開放的畫質只要有一個是因為連線問題或微信忙線讀不到，就可能漏掉最高的：寧可晚點再試，也不要悄悄拿較低的。
    if item['time'] and any(why not in REFUSED for name, why in missed.items() if name != '預設'):
        raise wechat.WeChatError('暫時讀不到最高畫質，請稍後再試')
    best = fitting[0]
    if missed:  # 查得到微信為什麼不給較高的版本；不含網址，裡面有授權
        log.info('took %s %d bytes; missed %s', best['name'], best['size'], ', '.join(f'{name} {why}' for name, why in missed.items()))
    title = item['title'] or '微信視頻號影片'
    return {
        'id': f'capture{time.time_ns()}', 'title': title, 'channel': item['author'] or '微信視頻號', 'timestamp': item['time'], 'thumbnail': item['cover'],
        '_name': item['name'], '_covers': item['covers'],
        '_fields': describe({
            **({'authorInfo': {'nickname': item['author']}} if item['author'] else {}),
            'feedInfo': {**({'createtime': item['time']} if item['time'] else {}), **({'shortTitle': item['name']} if item['name'] else {}), 'description': title, 'coverUrl': item['cover']},
        }) + [
            {'key': f'versions.{index}', 'label': '採用的畫質' if version is best else f'其他畫質 {index}',
             'value': f"{wechat_quality.label(version)}（{version['name']}）", 'youtube': SAVED, 'basic': False}
            for index, version in enumerate([best, *(other for other in versions if other is not best)])
        ] + wechat_quality.notes(best) + ([{'key': 'versions.missed', 'label': '量不到的畫質', 'value': '、'.join(f'{name}（{why}）' for name, why in missed.items()), 'youtube': SAVED, 'basic': False}] if missed else []),
        '_resolution': wechat_quality.label(best), 'duration': round(best['duration']) or None,
        'ext': 'mp4', 'url': best['url'], 'http_headers': dict(wechat_quality.HEADERS), 'extractor': 'wechat', 'webpage_url': item['url'],
        '_wechat_decode_key': item['key'], '_wechat_encrypted_bytes': None, '_size': best['size'],
    }


def opening(info: dict) -> dict:
    """讓 Worker 自己向微信讀這支影片（見 worker/direct.js）：選好的版本、大小，以及解開的開頭。微信只加密開頭這一段，後面可以直接讀。

    回傳的網址帶有授權，只給 Worker 內部使用。
    """
    size = info.get('_size') or 0
    if not size:
        raise wechat.WeChatError('量不到這支影片的大小')
    with TemporaryDirectory() as folder:
        path = Path(folder) / 'head'
        path.write_bytes(wechat_quality._read(info['url'], 0, min(size, OPENING_BYTES) - 1))
        wechat.decrypt_file(path, info['_wechat_decode_key'])
        head = path.read_bytes()
    if len(head) != min(size, OPENING_BYTES) or b'ftyp' not in head[:64]:
        raise wechat.WeChatError('這支影片的開頭解不開')
    return {'url': info['url'], 'headers': info['http_headers'], 'size': size, 'head': base64.b64encode(head).decode()}
